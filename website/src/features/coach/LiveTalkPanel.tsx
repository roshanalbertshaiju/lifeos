import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AudioLines,
  CheckCircle2,
  CornerDownLeft,
  Headphones,
  Leaf,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
  COACH_LIVE_VOICES,
  COACH_TASK_TOOL_NAMES,
  type CoachLiveRitualMode,
  type CoachLiveVoice,
  type CoachTaskToolName,
} from '@daily-os/shared';
import { api, type CoachContextSummaryDto } from '@/lib/api';
import {
  GeminiLiveVoiceSession,
  type LiveCaptionState,
  type LiveSessionState,
  type LiveToolCallRequest,
  type LiveTranscriptTurn,
} from '@/lib/geminiLive';
import { ObsidianTile } from '@/components/ObsidianTile';
import {
  TaskConfirmModal,
  type MutatingTaskTool,
  type PendingTaskConfirmation,
} from './TaskConfirmModal';

const VOICE_STORAGE_KEY = 'daily_os_live_voice';

const VOICE_DESCRIPTIONS: Record<CoachLiveVoice, string> = {
  Kore: 'Calm · Clear',
  Puck: 'Upbeat · Crisp',
  Charon: 'Deep · Grounded',
  Fenrir: 'Direct · Steady',
  Aoede: 'Warm · Natural',
  Zephyr: 'Light · Airy',
};

const BAR_WEIGHTS = [0.38, 0.62, 0.84, 0.96, 1.0, 0.96, 0.84, 0.62, 0.38];

function loadSavedVoice(allowed: readonly CoachLiveVoice[]): CoachLiveVoice {
  try {
    const raw = window.localStorage.getItem(VOICE_STORAGE_KEY) as CoachLiveVoice | null;
    if (raw && allowed.includes(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return allowed[0] ?? 'Kore';
}

function formatDuration(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface LiveTalkPanelProps {
  currentDate: string;
  liveModel: string;
  availableVoices: readonly CoachLiveVoice[];
  chatHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  ritualMode?: CoachLiveRitualMode;
  autoStart?: boolean;
  onContextSynced?: (summary: CoachContextSummaryDto) => void;
  onTranscriptCommit: (turns: LiveTranscriptTurn[]) => void;
  onClose: () => void;
}

const RITUAL_KICKOFFS: Record<Exclude<CoachLiveRitualMode, 'freeform'>, string> = {
  morning_brief: 'Start my 60-second morning brief now.',
  evening_shutdown: 'Start my 60-second evening shutdown ritual now.',
  weekly_reset: 'Start my 2-minute weekly reset ritual now.',
};

const TASK_TOOL_SET = new Set<string>(COACH_TASK_TOOL_NAMES);
const MUTATING_TASK_TOOLS = new Set<string>([
  'create_task',
  'update_task',
  'delete_task',
  'create_habit',
  'log_habit',
  'delete_habit',
  'create_target',
  'seal_day_shutdown',
]);

interface LiveActionEvent {
  id: string;
  ok: boolean;
  summary: string;
}

export function LiveTalkPanel({
  currentDate,
  liveModel,
  availableVoices,
  chatHistory,
  ritualMode = 'freeform',
  autoStart = true,
  onContextSynced,
  onTranscriptCommit,
  onClose,
}: LiveTalkPanelProps) {
  const queryClient = useQueryClient();
  const voices = availableVoices.length > 0 ? availableVoices : COACH_LIVE_VOICES;
  const [voice, setVoice] = useState<CoachLiveVoice>(() => loadSavedVoice(voices));
  const [state, setState] = useState<LiveSessionState>('idle');
  const [connectStage, setConnectStage] = useState<string>('Connecting to Gemini Live…');
  const [muted, setMuted] = useState(false);
  const [ecoMicGate, setEcoMicGate] = useState(true);
  const [micStreaming, setMicStreaming] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingTaskConfirmation | null>(null);
  const [levels, setLevels] = useState({ input: 0, output: 0 });
  const [captions, setCaptions] = useState<LiveCaptionState>({ user: '', assistant: '' });
  const [turns, setTurns] = useState<LiveTranscriptTurn[]>([]);
  const [actionLog, setActionLog] = useState<LiveActionEvent[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [nudgeText, setNudgeText] = useState('');

  const sessionRef = useRef<GeminiLiveVoiceSession | null>(null);
  const tokenAbortRef = useRef<AbortController | null>(null);
  const turnsRef = useRef<LiveTranscriptTurn[]>([]);
  const committedIdsRef = useRef<Set<string>>(new Set());
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  const attemptIdRef = useRef(0);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const ecoMicGateRef = useRef(ecoMicGate);
  ecoMicGateRef.current = ecoMicGate;
  const chatHistoryRef = useRef(chatHistory);
  chatHistoryRef.current = chatHistory;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onContextSyncedRef = useRef(onContextSynced);
  onContextSyncedRef.current = onContextSynced;
  const onTranscriptCommitRef = useRef(onTranscriptCommit);
  onTranscriptCommitRef.current = onTranscriptCommit;
  const confirmResolverRef = useRef<
    ((decision: { confirmed: boolean; args?: Record<string, unknown> }) => void) | null
  >(null);
  const mutedBeforeConfirmRef = useRef(false);

  const isActive = state === 'listening' || state === 'speaking' || state === 'muted';
  const isConnecting = state === 'connecting';

  const commitNewTurns = useCallback(() => {
    const uncommitted = turnsRef.current.filter((t) => !committedIdsRef.current.has(t.id));
    if (uncommitted.length === 0) return;
    for (const t of uncommitted) committedIdsRef.current.add(t.id);
    onTranscriptCommitRef.current(uncommitted);
  }, []);

  const invalidateTaskCaches = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['today'] });
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    void queryClient.invalidateQueries({ queryKey: ['targets'] });
    void queryClient.invalidateQueries({ queryKey: ['weekly-reset'] });
    void queryClient.invalidateQueries({ queryKey: ['calendar'] });
    void queryClient.invalidateQueries({ queryKey: ['insights'] });
  }, [queryClient]);

  const requestUserConfirmation = useCallback(
    (tool: MutatingTaskTool, callId: string, args: Record<string, unknown>) => {
      // Resolve any stale confirmation first
      if (confirmResolverRef.current) {
        confirmResolverRef.current({ confirmed: false });
        confirmResolverRef.current = null;
      }

      // Pause mic while confirmation modal is open so room noise doesn't interrupt
      const currentMuted = sessionRef.current?.isMuted() ?? false;
      mutedBeforeConfirmRef.current = currentMuted;
      if (!currentMuted) {
        sessionRef.current?.setMuted(true);
      }

      return new Promise<{ confirmed: boolean; args?: Record<string, unknown> }>((resolve) => {
        confirmResolverRef.current = (decision) => {
          confirmResolverRef.current = null;
          if (mountedRef.current) {
            setPendingConfirm(null);
            if (!mutedBeforeConfirmRef.current) {
              sessionRef.current?.setMuted(false);
            }
          }
          resolve(decision);
        };
        if (mountedRef.current) {
          setPendingConfirm({ id: callId, tool, args });
        } else {
          confirmResolverRef.current({ confirmed: false });
        }
      });
    },
    [],
  );

  const handleConfirmModalApprove = useCallback((editedArgs: Record<string, unknown>) => {
    confirmResolverRef.current?.({ confirmed: true, args: editedArgs });
  }, []);

  const handleConfirmModalReject = useCallback(() => {
    confirmResolverRef.current?.({ confirmed: false });
  }, []);

  const handleLiveToolCall = useCallback(
    async (call: LiveToolCallRequest): Promise<Record<string, unknown>> => {
      if (call.name === 'end_call') {
        if (mountedRef.current) {
          setNotice('Ending call…');
          setActionLog((prev) => [
            ...prev.slice(-7),
            { id: call.id, ok: true, summary: 'Ending voice call' },
          ]);
        }
        sessionRef.current?.scheduleHangupAfterTurn();
        return {
          ok: true,
          status: 'ending_call',
          instruction: 'Say a very brief friendly goodbye (2 to 4 words) and stop.',
        };
      }

      if (!TASK_TOOL_SET.has(call.name)) {
        return { ok: false, error: `Unsupported tool "${call.name}"` };
      }

      let effectiveArgs = call.args;
      if (MUTATING_TASK_TOOLS.has(call.name)) {
        const decision = await requestUserConfirmation(
          call.name as MutatingTaskTool,
          call.id,
          call.args,
        );
        if (!decision.confirmed) {
          if (mountedRef.current) {
            setActionLog((prev) => [
              ...prev.slice(-7),
              { id: call.id, ok: false, summary: 'Cancelled task change' },
            ]);
          }
          return {
            ok: false,
            cancelledByUser: true,
            message: 'User rejected this task change in the confirmation window. Ask what they meant.',
          };
        }
        effectiveArgs = decision.args ?? call.args;
      }

      const res = await api.executeCoachTool({
        name: call.name as CoachTaskToolName,
        args: effectiveArgs,
        date: currentDate,
      });

      if (res.mutatedTasks) {
        invalidateTaskCaches();
      }

      if (mountedRef.current && (res.mutatedTasks || !res.ok)) {
        setActionLog((prev) => [
          ...prev.slice(-7),
          { id: call.id, ok: res.ok, summary: res.summary },
        ]);
      }

      return res.result;
    },
    [currentDate, invalidateTaskCaches, requestUserConfirmation],
  );

  const startSession = useCallback(
    async (selectedVoice: CoachLiveVoice) => {
      const attemptId = ++attemptIdRef.current;
      tokenAbortRef.current?.abort();
      const abortController = new AbortController();
      tokenAbortRef.current = abortController;

      sessionRef.current?.disconnect();
      sessionRef.current = null;

      setErrorMsg(null);
      setNotice(null);
      setMuted(false);
      setCaptions({ user: '', assistant: '' });
      setElapsedSec(0);
      setConnectStage('Connecting mic & live channel…');
      setState('connecting');

      const session = new GeminiLiveVoiceSession({
        onStateChange: (next) => {
          if (!mountedRef.current || attemptIdRef.current !== attemptId) return;
          setState(next);
          if (next === 'muted') setMuted(true);
          else if (next === 'listening') setMuted(false);
        },
        onLevels: (nextLevels) => {
          if (!mountedRef.current || attemptIdRef.current !== attemptId) return;
          setLevels(nextLevels);
        },
        onLiveCaption: (nextCaption) => {
          if (!mountedRef.current || attemptIdRef.current !== attemptId) return;
          setCaptions(nextCaption);
        },
        onTranscriptTurn: (turn) => {
          if (!mountedRef.current) return;
          turnsRef.current = [...turnsRef.current, turn];
          setTurns(turnsRef.current);
        },
        onToolCall: handleLiveToolCall,
        onStreamingChange: (streaming) => {
          if (mountedRef.current && attemptIdRef.current === attemptId) {
            setMicStreaming(streaming);
          }
        },
        onAutoHangup: () => {
          commitNewTurns();
          if (mountedRef.current) onCloseRef.current();
        },
        onNotice: (msg) => {
          if (mountedRef.current && attemptIdRef.current === attemptId) setNotice(msg);
        },
        onError: (msg) => {
          if (mountedRef.current && attemptIdRef.current === attemptId) setErrorMsg(msg);
        },
        onClose: () => {
          commitNewTurns();
        },
      });
      sessionRef.current = session;
      session.setEcoMicGate(ecoMicGateRef.current);

      const permHintTimer = window.setTimeout(() => {
        if (mountedRef.current && attemptIdRef.current === attemptId) {
          setConnectStage('Waiting for microphone permission or live token…');
        }
      }, 2_500);

      try {
        // Overlap mic/worklet initialization with backend ephemeral token creation
        const [, tokenRes] = await Promise.all([
          session.prepareAudio(),
          api.createCoachLiveToken(
            {
              date: currentDate,
              voice: selectedVoice,
              ritualMode,
              history: chatHistoryRef.current.slice(-4),
            },
            abortController.signal,
          ),
        ]);
        window.clearTimeout(permHintTimer);
        if (!mountedRef.current || attemptIdRef.current !== attemptId) {
          session.disconnect();
          return;
        }
        tokenAbortRef.current = null;
        onContextSyncedRef.current?.(tokenRes.contextSummary);
        setConnectStage('Opening live voice stream…');

        await session.connect({
          token: tokenRes.token,
          model: tokenRes.model,
          apiVersion: tokenRes.apiVersion,
        });
        if (!mountedRef.current || attemptIdRef.current !== attemptId) {
          session.disconnect();
          return;
        }
        if (ritualMode !== 'freeform') {
          session.sendText(RITUAL_KICKOFFS[ritualMode]);
        }
      } catch (err) {
        window.clearTimeout(permHintTimer);
        session.disconnect();
        if (sessionRef.current === session) sessionRef.current = null;
        if (abortController.signal.aborted) return;
        if (!mountedRef.current || attemptIdRef.current !== attemptId) return;
        const msg =
          err instanceof Error ? err.message : 'Unable to start Gemini Live voice session.';
        setErrorMsg(msg);
        setState('error');
      }
    },
    [commitNewTurns, currentDate, handleLiveToolCall, ritualMode],
  );

  const startSessionRef = useRef(startSession);
  startSessionRef.current = startSession;

  // StrictMode-safe auto-start & guaranteed mic/WebSocket cleanup on unmount ONLY
  useEffect(() => {
    mountedRef.current = true;
    const startTimer = autoStart
      ? window.setTimeout(() => {
          if (mountedRef.current) {
            void startSessionRef.current(voiceRef.current);
          }
        }, 0)
      : null;

    return () => {
      if (startTimer !== null) window.clearTimeout(startTimer);
      mountedRef.current = false;
      attemptIdRef.current += 1;
      confirmResolverRef.current?.({ confirmed: false });
      confirmResolverRef.current = null;
      tokenAbortRef.current?.abort();
      tokenAbortRef.current = null;
      sessionRef.current?.disconnect();
      sessionRef.current = null;
      commitNewTurns();
    };
  }, [autoStart, commitNewTurns]);

  // Elapsed timer while connected
  useEffect(() => {
    if (!isActive) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isActive]);

  // Keep live transcript scrolled
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, captions.user, captions.assistant]);

  // Keyboard shortcut: M to toggle mute when not focused in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isActive) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const next = !muted;
        setMuted(next);
        sessionRef.current?.setMuted(next);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, muted]);

  const handleToggleMute = () => {
    if (!sessionRef.current || !isActive) return;
    const next = !muted;
    setMuted(next);
    sessionRef.current.setMuted(next);
  };

  const handleInterrupt = () => {
    sessionRef.current?.interruptPlayback();
  };

  const handleToggleEcoMic = () => {
    const next = !ecoMicGate;
    setEcoMicGate(next);
    sessionRef.current?.setEcoMicGate(next);
  };

  const handleEndAndClose = () => {
    attemptIdRef.current += 1;
    confirmResolverRef.current?.({ confirmed: false });
    confirmResolverRef.current = null;
    tokenAbortRef.current?.abort();
    tokenAbortRef.current = null;
    sessionRef.current?.disconnect();
    sessionRef.current = null;
    commitNewTurns();
    onClose();
  };

  const handleVoiceChange = (nextVoice: CoachLiveVoice) => {
    setVoice(nextVoice);
    try {
      window.localStorage.setItem(VOICE_STORAGE_KEY, nextVoice);
    } catch {
      // ignore
    }
    if (isActive || isConnecting) {
      void startSession(nextVoice);
    }
  };

  const handleSendNudge = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nudgeText.trim();
    if (!clean || !isActive || !sessionRef.current) return;
    sessionRef.current.sendText(clean);
    setNudgeText('');
  };

  const activeLevel = useMemo(() => {
    if (state === 'speaking') return Math.max(0.18, levels.output);
    if (state === 'listening') return Math.max(0.06, levels.input);
    return 0;
  }, [levels.input, levels.output, state]);

  const statusLabel = useMemo(() => {
    if (pendingConfirm) return 'Waiting for task confirmation…';
    switch (state) {
      case 'connecting':
        return connectStage;
      case 'listening':
        return ecoMicGate && !micStreaming
          ? 'Eco Standby — speak to stream'
          : 'Listening — speak naturally';
      case 'speaking':
        return 'Coach Speaking — interrupt anytime';
      case 'muted':
        return 'Microphone Muted';
      case 'error':
        return 'Connection Interrupted';
      case 'closed':
        return 'Session Ended';
      default:
        return 'Ready for Live Talk';
    }
  }, [connectStage, ecoMicGate, micStreaming, pendingConfirm, state]);

  return (
    <ObsidianTile variant="raised" className="p-4 sm:p-5 space-y-4 live-shine-edge">
      {/* Top Status Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pb-3"
        style={{ borderBottom: '1px solid var(--os-border-subtle)' }}
      >
        <div className="flex items-center gap-2.5">
          <span
            className={`w-2 h-2 rounded-full ${isActive ? 'animate-pulse' : ''}`}
            style={{
              background:
                state === 'speaking'
                  ? 'var(--os-signal-bright)'
                  : isActive
                    ? 'var(--os-signal)'
                    : 'var(--os-ink-dim)',
              boxShadow: isActive ? '0 0 10px rgba(255,255,255,0.45)' : 'none',
            }}
          />
          <span className="os-display text-sm" style={{ color: 'var(--os-ink)' }}>
            Live AI Talk
          </span>
          <span className="os-mono text-[11px] px-2 py-0.5 well" style={{ color: 'var(--os-ink-muted)' }}>
            {liveModel}
          </span>
          {isActive && (
            <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-secondary)' }}>
              {formatDuration(elapsedSec)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
            <span className="os-mono uppercase tracking-[0.06em] hidden sm:inline">Voice</span>
            <select
              value={voice}
              onChange={(e) => handleVoiceChange(e.target.value as CoachLiveVoice)}
              aria-label="Select Coach voice"
              className="os-mono text-[11px] px-2 py-1 well well-interactive cursor-pointer focus:outline-none"
              style={{ color: 'var(--os-ink)' }}
            >
              {voices.map((v) => (
                <option key={v} value={v} style={{ background: '#0E0E11', color: '#F2F2F5' }}>
                  {v} ({VOICE_DESCRIPTIONS[v] ?? 'Preset'})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleEndAndClose}
            className="os-snap p-1.5 well well-interactive cursor-pointer"
            style={{ color: 'var(--os-ink-muted)' }}
            aria-label="Close Live Talk"
            title="End & return to text chat"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Reactive Acoustic Visualizer Core */}
      <div className="flex flex-col items-center justify-center py-4 sm:py-5 gap-4">
        <div className="relative flex items-center justify-center w-36 h-36">
          {/* Outer Reactive Halo */}
          <div
            className="absolute inset-0 rounded-full transition-transform duration-100 ease-out pointer-events-none"
            style={{
              border: '1px solid var(--os-border-strong)',
              opacity: isActive ? 0.25 + activeLevel * 0.55 : 0.12,
              transform: `scale(${1 + activeLevel * 0.26})`,
              boxShadow:
                state === 'speaking'
                  ? `0 0 ${18 + activeLevel * 28}px rgba(255, 255, 255, 0.16)`
                  : isActive
                    ? `0 0 ${10 + activeLevel * 18}px rgba(255, 255, 255, 0.08)`
                    : 'none',
            }}
          />
          {/* Middle Ring */}
          <div
            className="absolute inset-3 rounded-full transition-transform duration-100 ease-out pointer-events-none"
            style={{
              border: '1px solid var(--os-border)',
              opacity: isActive ? 0.4 + activeLevel * 0.5 : 0.2,
              transform: `scale(${1 + activeLevel * 0.14})`,
            }}
          />
          {/* Matte Obsidian Core */}
          <div
            className="relative w-24 h-24 rounded-full flex items-center justify-center"
            style={{
              background: 'var(--os-well-bg)',
              border: '1px solid var(--os-border-strong)',
              boxShadow: 'var(--os-well-shadow)',
            }}
          >
            {isConnecting ? (
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--os-ink)' }} />
            ) : state === 'muted' ? (
              <MicOff className="w-6 h-6" style={{ color: 'var(--os-ink-dim)' }} />
            ) : !isActive ? (
              <AudioLines className="w-6 h-6" style={{ color: 'var(--os-ink-muted)' }} />
            ) : (
              <div className="flex items-center justify-center gap-[3.5px] h-10" aria-hidden="true">
                {BAR_WEIGHTS.map((weight, idx) => {
                  const pct = Math.min(1, Math.max(0.14, 0.14 + activeLevel * weight * 0.92));
                  return (
                    <span
                      key={idx}
                      className="w-[3px] rounded-full transition-all duration-75"
                      style={{
                        height: `${Math.round(pct * 36)}px`,
                        background:
                          state === 'speaking' ? 'var(--os-signal-bright)' : 'var(--os-signal)',
                        opacity: state === 'speaking' ? 0.95 : 0.65 + activeLevel * 0.35,
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="text-center space-y-1">
          <div className="os-mono text-xs flex items-center justify-center gap-1.5" style={{ color: 'var(--os-ink)' }}>
            {state === 'speaking' && <Volume2 className="w-3.5 h-3.5" />}
            <span>{statusLabel}</span>
          </div>
          <div className="flex items-center justify-center gap-1.5 text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
            <Headphones className="w-3 h-3" />
            <span>Headphones recommended · Press M to mute</span>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {isActive ? (
            <>
              <button
                type="button"
                onClick={handleToggleMute}
                className="os-snap px-4 py-2 text-xs well well-interactive cursor-pointer flex items-center gap-2"
                style={{
                  color: muted ? 'var(--os-ink)' : 'var(--os-ink-secondary)',
                  borderColor: muted ? 'var(--os-border-strong)' : undefined,
                }}
              >
                {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleEcoMic}
                className="os-snap px-3 py-2 text-xs well well-interactive cursor-pointer flex items-center gap-1.5"
                style={{
                  color: ecoMicGate ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                  borderColor: ecoMicGate ? 'var(--os-border-strong)' : undefined,
                }}
                title="Eco Mic only streams audio while you are speaking, saving 50–75% Live tokens"
              >
                <Leaf className="w-3.5 h-3.5" />
                <span>{ecoMicGate ? 'Eco Mic' : 'Always On'}</span>
              </button>

              {state === 'speaking' && (
                <button
                  type="button"
                  onClick={handleInterrupt}
                  className="os-snap px-3.5 py-2 text-xs well well-interactive cursor-pointer flex items-center gap-1.5"
                  style={{ color: 'var(--os-ink-secondary)' }}
                  title="Stop Coach audio immediately"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Interrupt</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleEndAndClose}
                className="os-snap chrome-btn px-4 py-2 text-xs font-semibold cursor-pointer flex items-center gap-2"
                style={{ borderRadius: 'var(--os-radius-sm)' }}
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>End Call</span>
              </button>
            </>
          ) : isConnecting ? (
            <button
              type="button"
              onClick={handleEndAndClose}
              className="os-snap px-4 py-2 text-xs well well-interactive cursor-pointer flex items-center gap-2"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startSession(voice)}
              className="os-snap chrome-btn px-5 py-2 text-xs font-semibold cursor-pointer flex items-center gap-2"
              style={{ borderRadius: 'var(--os-radius-sm)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{state === 'idle' ? 'Start Live Talk' : 'Reconnect'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Notices & Errors */}
      {notice && (
        <div className="px-3.5 py-2 well text-[11px] os-mono" style={{ color: 'var(--os-ink-secondary)' }}>
          {notice}
        </div>
      )}

      {/* Live Task Action Feed */}
      {actionLog.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {actionLog.map((act) => (
            <span
              key={act.id}
              className="os-mono text-[11px] px-2.5 py-1 well flex items-center gap-1.5"
              style={{
                color: act.ok ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                borderColor: act.ok ? 'var(--os-border-strong)' : undefined,
              }}
            >
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>{act.summary}</span>
            </span>
          ))}
        </div>
      )}

      {errorMsg && (
        <div
          className="px-3.5 py-2.5 well text-xs flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }}
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void startSession(voice)}
            className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer"
            style={{ color: 'var(--os-ink)' }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Live Captions + Rolling Spoken Transcript */}
      {(turns.length > 0 || captions.user || captions.assistant) && (
        <div
          className="well p-3 space-y-2 max-h-52 overflow-y-auto text-[12.5px] leading-relaxed"
          aria-live="polite"
        >
          <div className="os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
            Live Transcript · Syncs to Chat on End
          </div>
          {turns.map((turn) => (
            <div key={turn.id} className="flex items-start gap-2">
              <span
                className="os-mono text-[10.5px] uppercase shrink-0 mt-0.5 min-w-[44px]"
                style={{ color: turn.role === 'user' ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}
              >
                {turn.role === 'user' ? 'You' : 'Coach'}
              </span>
              <p
                className="flex-1"
                style={{
                  color: turn.role === 'user' ? 'var(--os-ink)' : 'var(--os-ink-secondary)',
                }}
              >
                {turn.text}
              </p>
            </div>
          ))}
          {captions.user && (
            <div className="flex items-start gap-2 opacity-80">
              <span className="os-mono text-[10.5px] uppercase shrink-0 mt-0.5 min-w-[44px]" style={{ color: 'var(--os-ink)' }}>
                You
              </span>
              <p className="flex-1 italic" style={{ color: 'var(--os-ink)' }}>
                {captions.user}
              </p>
            </div>
          )}
          {captions.assistant && (
            <div className="flex items-start gap-2 opacity-90">
              <span className="os-mono text-[10.5px] uppercase shrink-0 mt-0.5 min-w-[44px]" style={{ color: 'var(--os-ink-dim)' }}>
                Coach
              </span>
              <p className="flex-1" style={{ color: 'var(--os-ink-secondary)' }}>
                {captions.assistant}
              </p>
            </div>
          )}
          <div ref={transcriptEndRef} />
        </div>
      )}

      {/* Optional Mid-Call Text Nudge */}
      {isActive && (
        <form onSubmit={handleSendNudge} className="flex items-center gap-2">
          <input
            type="text"
            value={nudgeText}
            onChange={(e) => setNudgeText(e.target.value)}
            placeholder="Or type a quick note into the live voice session..."
            className="flex-1 bg-transparent px-3 py-2 text-xs well focus:outline-none placeholder:text-[var(--os-ink-dim)]"
            style={{ color: 'var(--os-ink)' }}
          />
          <button
            type="submit"
            disabled={!nudgeText.trim()}
            className="os-snap px-3 py-2 text-xs well well-interactive cursor-pointer flex items-center gap-1 disabled:opacity-40"
            style={{ color: 'var(--os-ink-secondary)' }}
            aria-label="Send text into live voice session"
          >
            <CornerDownLeft className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      )}

      {/* Confirmation Popup before applying voice-requested task mutations */}
      <TaskConfirmModal
        pending={pendingConfirm}
        currentDate={currentDate}
        onConfirm={handleConfirmModalApprove}
        onReject={handleConfirmModalReject}
      />
    </ObsidianTile>
  );
}
