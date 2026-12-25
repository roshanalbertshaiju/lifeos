import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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

interface FocusTimerContextValue {
  state: PersistedFocusState;
  elapsedSec: number;
  displaySec: number;
  startFocus: (opts?: {
    taskId?: string | null;
    projectId?: string | null;
    label?: string;
    mode?: FocusMode;
    pomodoroMins?: number;
  }) => void;
  togglePause: () => void;
  setMode: (mode: FocusMode) => void;
  completeAndLog: () => Promise<void>;
  discard: () => void;
  isLogging: boolean;
}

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

const FocusTimerContext = createContext<FocusTimerContextValue | null>(null);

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

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    if (!state.running) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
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
    }) => {
      const mode = opts?.mode ?? state.mode;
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
    },
    [state.mode],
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

  const completeAndLog = useCallback(async () => {
    const mins = Math.max(1, Math.round(elapsedSec / 60));
    setIsLogging(true);
    try {
      await api.createFocusSession({
        taskId: state.taskId,
        projectId: state.projectId,
        durationMins: mins,
        mode: state.mode,
        note: state.label,
      });
      setState(DEFAULT_STATE);
      await queryClient.invalidateQueries({ queryKey: ['today'] });
    } finally {
      setIsLogging(false);
    }
  }, [elapsedSec, queryClient, state.label, state.mode, state.projectId, state.taskId]);

  const discard = useCallback(() => {
    setState(DEFAULT_STATE);
  }, []);

  return (
    <FocusTimerContext.Provider
      value={{
        state,
        elapsedSec,
        displaySec,
        startFocus,
        togglePause,
        setMode,
        completeAndLog,
        discard,
        isLogging,
      }}
    >
      {children}
    </FocusTimerContext.Provider>
  );
}

export function useFocusTimer() {
  const ctx = useContext(FocusTimerContext);
  if (!ctx) throw new Error('useFocusTimer must be used inside FocusTimerProvider');
  return ctx;
}
