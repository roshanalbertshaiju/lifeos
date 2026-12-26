import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { FocusMode } from '@daily-os/shared';
import { api } from '@/lib/api';

interface PersistedFocusState {
  active: boolean;
  running: boolean;
  mode: FocusMode;
  targetSec: number;
  startedAtEpoch: number | null;
  accumulatedSec: number;
  taskId: string | null;
  projectId: string | null;
  label: string;
}

export interface FocusTimerActions {
  startFocus: (opts?: {
    taskId?: string | null;
    projectId?: string | null;
    label?: string;
    mode?: FocusMode;
    pomodoroMins?: number;
    openZen?: boolean;
  }) => void;
  togglePause: () => void;
  setMode: (mode: FocusMode) => void;
  setZenOpen: (open: boolean) => void;
  completeAndLog: (opts?: { markTaskDone?: boolean }) => Promise<void>;
  discard: () => void;
}

interface FocusTimerStateValue {
  state: PersistedFocusState;
  elapsedSec: number;
  displaySec: number;
  isLogging: boolean;
  zenOpen: boolean;
}

type FocusTimerContextValue = FocusTimerStateValue & FocusTimerActions;

const STORAGE_KEY = 'daily-os-focus-timer-v1';

const DEFAULT_STATE: PersistedFocusState = {
  active: false,
  running: false,
  mode: 'pomodoro',
  targetSec: 25 * 60,
  startedAtEpoch: null,
  accumulatedSec: 0,
  taskId: null,
  projectId: null,
  label: 'Deep Work',
};

const FocusTimerActionsContext = createContext<FocusTimerActions | null>(null);
const FocusTimerStateContext = createContext<FocusTimerStateValue | null>(null);

function loadState(): PersistedFocusState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    return { ...DEFAULT_STATE, ...(JSON.parse(raw) as Partial<PersistedFocusState>) };
  } catch {
    return DEFAULT_STATE;
  }
}

export function FocusTimerProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<PersistedFocusState>(loadState);
  const [now, setNow] = useState(() => Date.now());
  const [isLogging, setIsLogging] = useState(false);
  const [zenOpen, setZenOpen] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    if (!state.running) return;
    // Tick once per second (aligned with MM:SS display) instead of twice per second
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [state.running]);

  const elapsedSec =
    state.accumulatedSec +
    (state.running && state.startedAtEpoch
      ? Math.max(0, Math.floor((now - state.startedAtEpoch) / 1000))
      : 0);

  const displaySec =
    state.mode === 'pomodoro' ? Math.max(0, state.targetSec - elapsedSec) : elapsedSec;

  const startFocus = useCallback(
    (opts?: {
      taskId?: string | null;
      projectId?: string | null;
      label?: string;
      mode?: FocusMode;
      pomodoroMins?: number;
      openZen?: boolean;
    }) => {
      const mode = opts?.mode ?? stateRef.current.mode;
      const targetSec = (opts?.pomodoroMins ?? 25) * 60;
      const epoch = Date.now();
      setNow(epoch);
      setState({
        active: true,
        running: true,
        mode,
        targetSec,
        startedAtEpoch: epoch,
        accumulatedSec: 0,
        taskId: opts?.taskId ?? null,
        projectId: opts?.projectId ?? null,
        label: opts?.label?.trim() || 'Deep Work',
      });
      if (opts?.openZen) {
        setZenOpen(true);
      }
    },
    [],
  );

  const togglePause = useCallback(() => {
    const epoch = Date.now();
    setNow(epoch);
    setState((prev) => {
      if (!prev.active) {
        return { ...prev, active: true, running: true, startedAtEpoch: epoch };
      }
      if (prev.running && prev.startedAtEpoch) {
        const delta = Math.max(0, Math.floor((epoch - prev.startedAtEpoch) / 1000));
        return {
          ...prev,
          running: false,
          startedAtEpoch: null,
          accumulatedSec: prev.accumulatedSec + delta,
        };
      }
      return { ...prev, running: true, startedAtEpoch: epoch };
    });
  }, []);

  const setMode = useCallback((mode: FocusMode) => {
    setState((prev) => ({ ...prev, mode }));
  }, []);

  const loggingRef = useRef(false);

  const completeAndLog = useCallback(
    async (opts?: { markTaskDone?: boolean }) => {
      if (loggingRef.current) return;
      loggingRef.current = true;
      const cur = stateRef.current;
      const totalElapsed =
        cur.accumulatedSec +
        (cur.running && cur.startedAtEpoch
          ? Math.max(0, Math.floor((Date.now() - cur.startedAtEpoch) / 1000))
          : 0);
      const mins = Math.min(600, Math.max(1, Math.round(totalElapsed / 60)));
      setIsLogging(true);
      try {
        await api.createFocusSession({
          taskId: cur.taskId,
          projectId: cur.projectId,
          durationMins: mins,
          mode: cur.mode,
          note: cur.label,
        });
        // Clear timer immediately after session creation succeeds so partial task-update failure never double-logs
        setState(DEFAULT_STATE);
        setZenOpen(false);
        if (opts?.markTaskDone && cur.taskId) {
          await api.updateTask(cur.taskId, { status: 'done' }).catch(() => undefined);
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['today'] }),
          queryClient.invalidateQueries({ queryKey: ['tasks'] }),
          queryClient.invalidateQueries({ queryKey: ['calendar'] }),
        ]);
      } finally {
        loggingRef.current = false;
        setIsLogging(false);
      }
    },
    [queryClient],
  );

  const discard = useCallback(() => {
    setState(DEFAULT_STATE);
    setZenOpen(false);
  }, []);

  // Stable actions object — consumers using useFocusTimerActions() NEVER re-render on timer ticks
  const actions = useMemo<FocusTimerActions>(
    () => ({ startFocus, togglePause, setMode, setZenOpen, completeAndLog, discard }),
    [startFocus, togglePause, setMode, completeAndLog, discard],
  );

  const stateValue = useMemo<FocusTimerStateValue>(
    () => ({ state, elapsedSec, displaySec, isLogging, zenOpen }),
    [state, elapsedSec, displaySec, isLogging, zenOpen],
  );

  return (
    <FocusTimerActionsContext.Provider value={actions}>
      <FocusTimerStateContext.Provider value={stateValue}>
        {children}
      </FocusTimerStateContext.Provider>
    </FocusTimerActionsContext.Provider>
  );
}

/** Stable actions-only hook — does NOT re-render every second while timer is running. */
export function useFocusTimerActions(): FocusTimerActions {
  const ctx = useContext(FocusTimerActionsContext);
  if (!ctx) throw new Error('useFocusTimerActions must be used inside FocusTimerProvider');
  return ctx;
}

/** Subscribes to live timer state + actions. Use only in compact timer UI leaves. */
export function useFocusTimer(): FocusTimerContextValue {
  const actions = useContext(FocusTimerActionsContext);
  const state = useContext(FocusTimerStateContext);
  if (!actions || !state) {
    throw new Error('useFocusTimer must be used inside FocusTimerProvider');
  }
  return { ...state, ...actions };
}
