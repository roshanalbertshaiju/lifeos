import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import type { CoachLiveRitualMode } from '@daily-os/shared';
import { getIsoWeekKey, getLogicalDate, getMonthKey } from '@daily-os/shared/domain';
import { api, type TodayPayloadDto } from '@/lib/api';
import {
  getAccessToken,
  getSupabaseBrowserClient,
  loadCachedRuntimeConfig,
  saveCachedRuntimeConfig,
  signOutSupabase,
  syncCachedSession,
} from '@/lib/supabase';
import { clearOfflineQueue, useOfflineSync } from '@/lib/offlineQueue';
import { del } from 'idb-keyval';
import { AppShell, type NavTab } from '@/components/AppShell';
import { GlobalFocusPill } from '@/components/GlobalFocusPill';
import { FocusZenOverlay } from '@/features/today/FocusZenOverlay';
import { TodayView } from '@/features/today/TodayView';

// Lazy-load non-default views & modals so initial load downloads only TodayView
const loadAuthScreen = () => import('@/features/auth/AuthScreen').then((m) => ({ default: m.AuthScreen }));
const loadTasksView = () => import('@/features/tasks/TasksProjectsView').then((m) => ({ default: m.TasksProjectsView }));
const loadWorkoutView = () => import('@/features/workouts/WorkoutView').then((m) => ({ default: m.WorkoutView }));
const loadLibraryView = () => import('@/features/library/LibraryVaultView').then((m) => ({ default: m.LibraryVaultView }));
const loadInsightsView = () => import('@/features/insights/InsightsView').then((m) => ({ default: m.InsightsView }));
const loadCoachView = () => import('@/features/coach/CoachView').then((m) => ({ default: m.CoachView }));
const loadSettingsView = () => import('@/features/settings/SettingsView').then((m) => ({ default: m.SettingsView }));
const loadCommandPalette = () => import('@/features/command/CommandPalette').then((m) => ({ default: m.CommandPalette }));
const loadShutdownModal = () => import('@/features/shutdown/ShutdownModal').then((m) => ({ default: m.ShutdownModal }));
const loadWeeklyResetModal = () => import('@/features/weekly/WeeklyResetModal').then((m) => ({ default: m.WeeklyResetModal }));

const AuthScreen = lazy(loadAuthScreen);
const TasksProjectsView = lazy(loadTasksView);
const WorkoutView = lazy(loadWorkoutView);
const LibraryVaultView = lazy(loadLibraryView);
const InsightsView = lazy(loadInsightsView);
const CoachView = lazy(loadCoachView);
const SettingsView = lazy(loadSettingsView);
const CommandPalette = lazy(loadCommandPalette);
const ShutdownModal = lazy(loadShutdownModal);
const WeeklyResetModal = lazy(loadWeeklyResetModal);

function ViewFallback() {
  return (
    <div className="p-4 sm:p-6 lg:p-7 max-w-7xl mx-auto space-y-4">
      <div className="h-14 rounded-2xl well animate-pulse" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 h-72 rounded-2xl well animate-pulse" />
        <div className="lg:col-span-4 h-72 rounded-2xl well animate-pulse" />
      </div>
    </div>
  );
}

const initialHealthConfig = loadCachedRuntimeConfig();

export function App() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [currentDate, setCurrentDate] = useState(() => getLogicalDate(new Date(), 4));
  const [pendingDossier, setPendingDossier] = useState<{
    date: string;
    openGraceEdit?: boolean;
  } | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [weeklyResetOpen, setWeeklyResetOpen] = useState(false);
  const [openCoachLive, setOpenCoachLive] = useState(false);
  const [coachLiveRitual, setCoachLiveRitual] = useState<CoachLiveRitualMode>('freeform');
  const [pendingCoachPrompt, setPendingCoachPrompt] = useState<string | null>(null);

  const openCoachWithPrompt = useCallback((prompt: string) => {
    setPendingCoachPrompt(prompt);
    setOpenCoachLive(false);
    setActiveTab('coach');
  }, []);

  const launchVoiceRitual = useCallback((mode: CoachLiveRitualMode) => {
    setCoachLiveRitual(mode);
    setOpenCoachLive(true);
    setActiveTab('coach');
  }, []);

  // Keep Today strictly synced to the current logical date (respecting dayResetHour)
  useEffect(() => {
    const syncLogicalToday = () => {
      const cached = queryClient.getQueryData<TodayPayloadDto>(['today', currentDate]);
      const resetHr = cached?.settings.dayResetHour ?? 4;
      const next = getLogicalDate(new Date(), resetHr);
      if (next !== currentDate) {
        setCurrentDate(next);
      }
    };
    const id = window.setInterval(syncLogicalToday, 60_000);
    window.addEventListener('focus', syncLogicalToday);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', syncLogicalToday);
    };
  }, [currentDate, queryClient]);

  const openDayDossier = useCallback((date: string, openGraceEdit = false) => {
    setPendingDossier({ date, openGraceEdit });
    setActiveTab('insights');
  }, []);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: async () => {
      const data = await api.getHealth();
      saveCachedRuntimeConfig(data);
      return data;
    },
    initialData: initialHealthConfig,
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60_000,
  });

  const supabase = getSupabaseBrowserClient();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(() => !supabase && Boolean(initialHealthConfig));
  const lastUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      if (!healthQuery.isLoading) setAuthReady(true);
      return;
    }
    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        const nextSession = data.session ?? null;
        syncCachedSession(nextSession);
        lastUserIdRef.current = nextSession?.user.id ?? null;
        setSession(nextSession);
        setAuthReady(true);
      })
      .catch(() => {
        if (!active) return;
        syncCachedSession(null);
        lastUserIdRef.current = null;
        setSession(null);
        setAuthReady(true);
      });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      syncCachedSession(nextSession);
      setSession(nextSession);
      setAuthReady(true);
      const nextUserId = nextSession?.user.id ?? null;
      if (event === 'SIGNED_OUT') {
        lastUserIdRef.current = null;
        queryClient.clear();
        void del('daily-os-query-cache-v1').catch(() => undefined);
        void clearOfflineQueue().catch(() => undefined);
        try {
          localStorage.removeItem('daily-os-focus-timer-v1');
        } catch {
          // ignore storage errors
        }
      } else if (event === 'SIGNED_IN' && nextUserId !== lastUserIdRef.current) {
        lastUserIdRef.current = nextUserId;
        void queryClient.invalidateQueries();
      } else {
        lastUserIdRef.current = nextUserId;
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase, healthQuery.isLoading, queryClient]);

  const handleSynced = useCallback(() => {
    void queryClient.invalidateQueries();
  }, [queryClient]);

  const { isOnline, pendingCount, isSyncing, flushNow } = useOfflineSync(
    getAccessToken,
    handleSynced,
  );

  // Flush any 401-paused offline writes once when an authenticated session activates
  const flushedForUserRef = useRef<string | null>(null);
  useEffect(() => {
    const uid = session?.user.id ?? null;
    if (!uid) {
      flushedForUserRef.current = null;
      return;
    }
    if (isOnline && flushedForUserRef.current !== uid) {
      flushedForUserRef.current = uid;
      void flushNow().catch(() => undefined);
    }
  }, [session?.user.id, isOnline, flushNow]);

  const requiresAuth = healthQuery.data?.authMode === 'supabase';
  const canQuery = authReady && !healthQuery.isLoading && (!requiresAuth || Boolean(session));

  // Preload both the JS chunk and TanStack Query cache when hovering/focusing a tab
  const handlePrefetchTab = useCallback(
    (tab: NavTab) => {
      if (!canQuery) return;
      if (tab === 'today') {
        void queryClient.prefetchQuery({
          queryKey: ['today', currentDate],
          queryFn: () => api.getToday(currentDate),
        });
      } else if (tab === 'tasks') {
        void loadTasksView();
        void queryClient.prefetchQuery({ queryKey: ['tasks'], queryFn: api.getTasks });
        void queryClient.prefetchQuery({ queryKey: ['projects'], queryFn: api.getProjects });
        const wk = getIsoWeekKey(currentDate);
        const mk = getMonthKey(currentDate);
        void queryClient.prefetchQuery({
          queryKey: ['targets', wk, mk],
          queryFn: () => api.getTargets(wk, mk),
        });
      } else if (tab === 'workout') {
        void loadWorkoutView();
        void queryClient.prefetchQuery({
          queryKey: ['workouts-overview'],
          queryFn: api.getWorkoutsOverview,
        });
        void queryClient.prefetchQuery({ queryKey: ['settings'], queryFn: api.getSettings });
      } else if (tab === 'library') {
        void loadLibraryView();
        void queryClient.prefetchQuery({
          queryKey: ['library'],
          queryFn: () => api.getLibrary(),
        });
        void queryClient.prefetchQuery({
          queryKey: ['vault'],
          queryFn: () => api.getVault(),
        });
      } else if (tab === 'insights') {
        void loadInsightsView();
        void queryClient.prefetchQuery({
          queryKey: ['insights', '30d', ''],
          queryFn: () => api.getInsights('30d'),
        });
        void queryClient.prefetchQuery({
          queryKey: ['calendar', getMonthKey(currentDate)],
          queryFn: () => api.getCalendar(getMonthKey(currentDate)),
        });
      } else if (tab === 'coach') {
        void loadCoachView();
        void queryClient.prefetchQuery({
          queryKey: ['coach-status', currentDate],
          queryFn: () => api.getCoachStatus(currentDate, true),
        });
      } else if (tab === 'settings') {
        void loadSettingsView();
        void queryClient.prefetchQuery({ queryKey: ['settings'], queryFn: api.getSettings });
      }
    },
    [canQuery, currentDate, queryClient],
  );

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

  if ((!healthQuery.data && healthQuery.isLoading) || !authReady) {
    return (
      <div className="black-metal-canvas min-h-screen flex items-center justify-center">
        <div className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
          Initializing Daily OS...
        </div>
      </div>
    );
  }

  if (!healthQuery.data && healthQuery.isError) {
    return (
      <div className="black-metal-canvas min-h-screen flex items-center justify-center p-4">
        <div
          className="w-full max-w-sm p-6 rounded-2xl well space-y-3 text-center"
          style={{ borderColor: 'var(--os-border-strong)' }}
        >
          <h1 className="os-display text-lg" style={{ color: 'var(--os-ink)' }}>
            Unable to reach Daily OS API
          </h1>
          <p className="os-mono text-xs" style={{ color: 'var(--os-ink-muted)' }}>
            {healthQuery.error instanceof Error
              ? healthQuery.error.message
              : 'Check your network or API server connection.'}
          </p>
          <button
            type="button"
            onClick={() => void healthQuery.refetch()}
            className="os-snap chrome-btn px-4 py-2 rounded-[10px] text-xs font-semibold cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (requiresAuth && !session) {
    return (
      <Suspense
        fallback={
          <div className="black-metal-canvas min-h-screen flex items-center justify-center">
            <div className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
              Loading sign-in...
            </div>
          </div>
        }
      >
        <AuthScreen />
      </Suspense>
    );
  }

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPrefetchTab={handlePrefetchTab}
        onOpenCommand={() => setCommandOpen(true)}
        authMode={healthQuery.data?.authMode}
        driver={healthQuery.data?.driver}
        userEmail={session?.user.email ?? null}
        onSignOut={session ? () => void signOutSupabase().catch(() => undefined) : undefined}
        isOnline={isOnline}
        pendingSyncCount={pendingCount}
        isSyncing={isSyncing}
      >
        {activeTab === 'today' && (
          <TodayView
            date={currentDate}
            onOpenShutdown={() => setShutdownOpen(true)}
            onReviewYesterday={(yesterdayDate) => openDayDossier(yesterdayDate, true)}
            onOpenCoachPrompt={openCoachWithPrompt}
            onStartVoiceRitual={(mode) => launchVoiceRitual(mode)}
            onOpenWeeklyReset={() => setWeeklyResetOpen(true)}
          />
        )}
        {activeTab !== 'today' && (
          <Suspense fallback={<ViewFallback />}>
            {activeTab === 'tasks' && <TasksProjectsView currentDate={currentDate} />}
            {activeTab === 'workout' && <WorkoutView currentDate={currentDate} />}
            {activeTab === 'library' && (
              <LibraryVaultView
                currentDate={currentDate}
                onJumpToDate={(date) => openDayDossier(date, false)}
              />
            )}
            {activeTab === 'insights' && (
              <InsightsView
                initialDossier={pendingDossier}
                onClearInitialDossier={() => setPendingDossier(null)}
                onOpenWeeklyReset={() => setWeeklyResetOpen(true)}
              />
            )}
            {activeTab === 'coach' && (
              <CoachView
                currentDate={currentDate}
                initialOpenLive={openCoachLive}
                initialLiveRitual={coachLiveRitual}
                initialPrompt={pendingCoachPrompt}
                onClearInitialLive={() => setOpenCoachLive(false)}
                onClearInitialPrompt={() => setPendingCoachPrompt(null)}
              />
            )}
            {activeTab === 'settings' && <SettingsView />}
          </Suspense>
        )}
      </AppShell>

      <GlobalFocusPill visible={activeTab !== 'today'} />
      <FocusZenOverlay />

      {commandOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={commandOpen}
            onClose={() => setCommandOpen(false)}
            currentDate={currentDate}
            onNavigate={setActiveTab}
            onOpenShutdown={() => setShutdownOpen(true)}
            onStartLiveTalk={() => {
              setCoachLiveRitual('freeform');
              setOpenCoachLive(true);
              setActiveTab('coach');
            }}
          />
        </Suspense>
      )}

      {shutdownOpen && (
        <Suspense fallback={null}>
          <ShutdownModal
            open={shutdownOpen}
            date={currentDate}
            onClose={() => setShutdownOpen(false)}
            onStartVoiceShutdown={() => launchVoiceRitual('evening_shutdown')}
          />
        </Suspense>
      )}

      {weeklyResetOpen && (
        <Suspense fallback={null}>
          <WeeklyResetModal
            open={weeklyResetOpen}
            date={currentDate}
            onClose={() => setWeeklyResetOpen(false)}
            onStartVoiceReset={() => launchVoiceRitual('weekly_reset')}
          />
        </Suspense>
      )}
    </>
  );
}
