import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { getLogicalDate } from '@daily-os/shared';
import { api } from '@/lib/api';
import { getAccessToken, getSupabaseBrowserClient, signOutSupabase } from '@/lib/supabase';
import { useOfflineSync } from '@/lib/offlineQueue';
import { AppShell, type NavTab } from '@/components/AppShell';
import { GlobalFocusPill } from '@/components/GlobalFocusPill';
import { AuthScreen } from '@/features/auth/AuthScreen';
import { TodayView } from '@/features/today/TodayView';
import { TasksProjectsView } from '@/features/tasks/TasksProjectsView';
import { WorkoutView } from '@/features/workouts/WorkoutView';
import { LibraryVaultView } from '@/features/library/LibraryVaultView';
import { InsightsView } from '@/features/insights/InsightsView';
import { ShutdownModal } from '@/features/shutdown/ShutdownModal';
import { CommandPalette } from '@/features/command/CommandPalette';
import { SettingsView } from '@/features/settings/SettingsView';

export function App() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [currentDate, setCurrentDate] = useState(() => getLogicalDate(new Date(), 4));
  const [commandOpen, setCommandOpen] = useState(false);
  const [shutdownOpen, setShutdownOpen] = useState(false);

  const supabase = getSupabaseBrowserClient();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session ?? null);
      setAuthReady(true);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
      void queryClient.invalidateQueries();
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase, queryClient]);

  const handleSynced = useCallback(() => {
    void queryClient.invalidateQueries();
  }, [queryClient]);

  const { isOnline, pendingCount, isSyncing } = useOfflineSync(getAccessToken, handleSynced);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: api.getHealth,
    staleTime: 60_000,
  });

  const requiresAuth =
    Boolean(supabase) &&
    healthQuery.data?.authMode === 'supabase';

  const todayQuery = useQuery({
    queryKey: ['today', currentDate],
    queryFn: () => api.getToday(currentDate),
    enabled: authReady && (!requiresAuth || Boolean(session)),
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!authReady || (Boolean(supabase) && healthQuery.isLoading)) {
    return (
      <div className="black-metal-canvas min-h-screen flex items-center justify-center">
        <div className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
          Initializing Daily OS...
        </div>
      </div>
    );
  }

  if (requiresAuth && !session) {
    return <AuthScreen />;
  }

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenCommand={() => setCommandOpen(true)}
        authMode={healthQuery.data?.authMode}
        driver={healthQuery.data?.driver}
        userEmail={session?.user.email ?? null}
        onSignOut={session ? () => void signOutSupabase() : undefined}
        isOnline={isOnline}
        pendingSyncCount={pendingCount}
        isSyncing={isSyncing}
      >
        {activeTab === 'today' && (
          <TodayView
            date={currentDate}
            onChangeDate={setCurrentDate}
            onOpenShutdown={() => setShutdownOpen(true)}
          />
        )}
        {activeTab === 'tasks' && <TasksProjectsView currentDate={currentDate} />}
        {activeTab === 'workout' && <WorkoutView currentDate={currentDate} />}
        {activeTab === 'library' && (
          <LibraryVaultView
            currentDate={currentDate}
            onJumpToDate={(date) => {
              setCurrentDate(date);
              setActiveTab('today');
            }}
          />
        )}
        {activeTab === 'insights' && <InsightsView />}
        {activeTab === 'settings' && <SettingsView />}
      </AppShell>

      <GlobalFocusPill visible={activeTab !== 'today'} />

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        currentDate={currentDate}
        onNavigate={setActiveTab}
        onOpenShutdown={() => setShutdownOpen(true)}
      />

      <ShutdownModal
        open={shutdownOpen}
        onClose={() => setShutdownOpen(false)}
        todayData={todayQuery.data}
      />
    </>
  );
}
