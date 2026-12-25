import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getLogicalDate } from '@daily-os/shared';
import { api } from '@/lib/api';
import { getAccessToken } from '@/lib/supabase';
import { useOfflineSync } from '@/lib/offlineQueue';
import { AppShell, type NavTab } from '@/components/AppShell';
import { GlobalFocusPill } from '@/components/GlobalFocusPill';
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

  const handleSynced = useCallback(() => {
    void queryClient.invalidateQueries();
  }, [queryClient]);

  const { isOnline, pendingCount, isSyncing } = useOfflineSync(getAccessToken, handleSynced);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: api.getHealth,
    staleTime: 60_000,
  });

  const todayQuery = useQuery({
    queryKey: ['today', currentDate],
    queryFn: () => api.getToday(currentDate),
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

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenCommand={() => setCommandOpen(true)}
        authMode={healthQuery.data?.authMode}
        driver={healthQuery.data?.driver}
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
