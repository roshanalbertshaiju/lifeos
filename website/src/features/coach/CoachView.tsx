import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AudioLines,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  CornerDownLeft,
  Loader2,
  Mic,
  Pencil,
  RotateCcw,
  RotateCw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { COACH_LIVE_VOICES, type CoachLiveRitualMode } from '@daily-os/shared';
import { api, type CoachActionDto, type CoachContextSummaryDto, type CoachUsageDto } from '@/lib/api';
import type { LiveTranscriptTurn } from '@/lib/geminiLive';
import { ObsidianTile } from '@/components/ObsidianTile';
import { LiveTalkPanel } from './LiveTalkPanel';

interface CoachViewProps {
  currentDate: string;
  initialOpenLive?: boolean;
  initialLiveRitual?: CoachLiveRitualMode;
  initialPrompt?: string | null;
  onClearInitialLive?: () => void;
  onClearInitialPrompt?: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  savedToVault?: boolean;
  source?: 'text' | 'voice';
  actions?: CoachActionDto[];
}

function renderInlineMarkdown(text: string) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold" style={{ color: 'var(--os-ink)' }}>
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="os-mono text-[12px] px-1.5 py-0.5 rounded"
          style={{
            background: 'var(--os-well-bg)',
            border: '1px solid var(--os-border-subtle)',
            color: 'var(--os-ink)',
          }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <span key={i}>{tok}</span>;
  });
}

function CoachMarkdown({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed" style={{ color: 'var(--os-ink-secondary)' }}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1.5" />;

        if (line.startsWith('### ')) {
          return (
            <h4
              key={idx}
              className="os-mono text-[11px] uppercase tracking-[0.08em] pt-2 font-semibold"
              style={{ color: 'var(--os-ink)' }}
            >
              {renderInlineMarkdown(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3
              key={idx}
              className="os-display text-[14.5px] pt-2"
              style={{ color: 'var(--os-ink)' }}
            >
              {renderInlineMarkdown(line.slice(3))}
            </h3>
          );
        }
        if (/^[-*•]\s+/.test(line)) {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-1">
              <span
                className="w-1.5 h-1.5 rounded-full mt-[8px] shrink-0"
                style={{ background: 'var(--os-signal)', opacity: 0.75 }}
              />
              <div className="flex-1">{renderInlineMarkdown(line.replace(/^[-*•]\s+/, ''))}</div>
            </div>
          );
        }
        const numMatch = /^(\d+)\.\s+(.*)$/.exec(line);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-1">
              <span
                className="os-mono text-[11px] mt-[2px] shrink-0 min-w-[16px]"
                style={{ color: 'var(--os-ink-dim)' }}
              >
                {numMatch[1]}.
              </span>
              <div className="flex-1">{renderInlineMarkdown(numMatch[2] ?? '')}</div>
            </div>
          );
        }
        return <p key={idx}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export function CoachView({
  currentDate,
  initialOpenLive = false,
  initialLiveRitual = 'freeform',
  initialPrompt = null,
  onClearInitialLive,
  onClearInitialPrompt,
}: CoachViewProps) {
  const queryClient = useQueryClient();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [interactionId, setInteractionId] = useState<string | null>(null);
  const [contextSummary, setContextSummary] = useState<CoachContextSummaryDto | null>(null);
  const [usageOverride, setUsageOverride] = useState<CoachUsageDto | null>(null);
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveTalkOpen, setLiveTalkOpen] = useState(initialOpenLive);
  const [activeRitualMode, setActiveRitualMode] = useState<CoachLiveRitualMode>(initialLiveRitual);

  // Inline editing state for hovering/editing the last prompt (ChatGPT/Gemini style)
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');

  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (initialOpenLive) {
      setActiveRitualMode(initialLiveRitual);
      setLiveTalkOpen(true);
      onClearInitialLive?.();
    }
  }, [initialOpenLive, initialLiveRitual, onClearInitialLive]);

  useEffect(() => {
    if (initialPrompt && initialPrompt.trim()) {
      setLiveTalkOpen(false);
      setInput(initialPrompt.trim());
      onClearInitialPrompt?.();
      window.setTimeout(() => textareaRef.current?.focus(), 40);
    }
  }, [initialPrompt, onClearInitialPrompt]);

  const handleCloseLiveTalk = useCallback(() => {
    setLiveTalkOpen(false);
    setActiveRitualMode('freeform');
    void queryClient.invalidateQueries({ queryKey: ['coach-status', currentDate] });
  }, [queryClient, currentDate]);

  const handleLiveTranscriptCommit = useCallback((turns: LiveTranscriptTurn[]) => {
    if (turns.length === 0) return;
    setInteractionId(null);
    setMessages((prev) => [
      ...prev,
      ...turns.map((t) => ({
        id: t.id,
        role: t.role,
        content: t.text,
        createdAt: t.createdAt,
        source: 'voice' as const,
      })),
    ]);
  }, []);

  const statusQuery = useQuery({
    queryKey: ['coach-status', currentDate],
    queryFn: () => api.getCoachStatus(currentDate, true),
    staleTime: 20_000,
  });

  const todayQuery = useQuery({
    queryKey: ['today', currentDate],
    queryFn: () => api.getToday(currentDate),
    staleTime: 30_000,
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isGenerating]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const lastUserMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') return messages[i]!.id;
    }
    return null;
  }, [messages]);

  const saveVaultMutation = useMutation({
    mutationFn: async (msg: ChatMessage) => {
      const firstLine = msg.content
        .split(/\r?\n/)
        .map((l) => l.replace(/^#+\s*/, '').replace(/^[-*•]\s*/, '').replace(/\*\*/g, '').trim())
        .find((l) => l.length > 0);
      const title = firstLine ? `Coach · ${firstLine.slice(0, 64)}` : `Coach Note · ${currentDate}`;
      await api.createVaultNote({
        title,
        contentMd: msg.content,
        tags: ['coach', 'gemini'],
        pinned: false,
      });
      return msg.id;
    },
    onSuccess: (savedId) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === savedId ? { ...m, savedToVault: true } : m)),
      );
      void queryClient.invalidateQueries({ queryKey: ['vault'] });
    },
  });

  const stopGeneration = () => {
    if (!abortControllerRef.current) return;
    abortControllerRef.current.abort();
    abortControllerRef.current = null;
    setIsGenerating(false);
    textareaRef.current?.focus();
  };

  const executeChatRequest = async (opts: {
    prompt: string;
    priorMessages: ChatMessage[];
    prevInteractionId: string | null;
  }) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const historyPayload = opts.priorMessages.slice(-12).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setIsGenerating(true);
    setErrorMsg(null);
    setFollowUps([]);

    try {
      const res = await api.sendCoachMessage(
        {
          message: opts.prompt,
          date: currentDate,
          history: historyPayload,
          previousInteractionId: opts.prevInteractionId,
        },
        controller.signal,
      );
      if (abortControllerRef.current !== controller) return;
      abortControllerRef.current = null;
      setInteractionId(res.interactionId);
      setContextSummary(res.contextSummary);
      if (res.usage) {
        setUsageOverride(res.usage);
      }
      setFollowUps(res.suggestedFollowUps);
      if (res.mutatedTasks) {
        void queryClient.invalidateQueries({ queryKey: ['today'] });
        void queryClient.invalidateQueries({ queryKey: ['tasks'] });
        void queryClient.invalidateQueries({ queryKey: ['projects'] });
        void queryClient.invalidateQueries({ queryKey: ['targets'] });
        void queryClient.invalidateQueries({ queryKey: ['weekly-reset'] });
        void queryClient.invalidateQueries({ queryKey: ['calendar'] });
        void queryClient.invalidateQueries({ queryKey: ['insights'] });
      }
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: res.reply,
          createdAt: new Date().toISOString(),
          actions: res.actions?.filter(
            (a) => a.tool !== 'list_tasks' && a.tool !== 'get_daily_os_details',
          ),
        },
      ]);
      setIsGenerating(false);
    } catch (err) {
      if (controller.signal.aborted) {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setIsGenerating(false);
        }
        return;
      }
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsGenerating(false);
        setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Gemini Coach.');
        void queryClient.invalidateQueries({ queryKey: ['coach-status', currentDate] });
      }
    }
  };

  const sendMessage = (raw: string) => {
    const clean = raw.trim();
    if (!clean || isGenerating) return;

    const prior = messages;
    const nextUserMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: clean,
      createdAt: new Date().toISOString(),
    };

    setEditingMsgId(null);
    setMessages([...prior, nextUserMsg]);
    setInput('');

    void executeChatRequest({
      prompt: clean,
      priorMessages: prior,
      prevInteractionId: interactionId,
    });
  };

  const startEditingPrompt = (msg: ChatMessage) => {
    setEditingMsgId(msg.id);
    setEditingDraft(msg.content);
  };

  const cancelEditingPrompt = () => {
    setEditingMsgId(null);
    setEditingDraft('');
  };

  const submitEditedPrompt = (msgId: string) => {
    const clean = editingDraft.trim();
    if (!clean) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;

    const prior = messages.slice(0, idx);
    const updatedUserMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: clean,
      createdAt: new Date().toISOString(),
    };

    setEditingMsgId(null);
    setEditingDraft('');
    setInteractionId(null);
    setMessages([...prior, updatedUserMsg]);

    void executeChatRequest({
      prompt: clean,
      priorMessages: prior,
      prevInteractionId: null,
    });
  };

  const retryPrompt = (msg: ChatMessage) => {
    const idx = messages.findIndex((m) => m.id === msg.id);
    if (idx === -1) return;
    const prior = messages.slice(0, idx);
    setEditingMsgId(null);
    setInteractionId(null);
    setMessages([...prior, msg]);

    void executeChatRequest({
      prompt: msg.content,
      priorMessages: prior,
      prevInteractionId: null,
    });
  };

  const resetChat = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsGenerating(false);
    setMessages([]);
    setInteractionId(null);
    setFollowUps([]);
    setEditingMsgId(null);
    setEditingDraft('');
    setErrorMsg(null);
    textareaRef.current?.focus();
  };

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  // Derive live telemetry pills from the latest Coach response OR the Today query
  const todayData = todayQuery.data;
  const top3Done =
    contextSummary?.top3Done ??
    (todayData ? todayData.top3.filter((t) => t.status === 'done').length : null);
  const top3Total = contextSummary?.top3Total ?? (todayData ? todayData.top3.length : null);
  const habitsDone =
    contextSummary?.habitsDone ??
    (todayData
      ? todayData.habits.filter((h) => h.isScheduledToday && h.log?.completed).length
      : null);
  const habitsScheduled =
    contextSummary?.habitsScheduled ??
    (todayData ? todayData.habits.filter((h) => h.isScheduledToday).length : null);
  const focusMins = contextSummary?.todayFocusMins ?? todayData?.todayFocusMins ?? null;

  const isConfigured = statusQuery.data?.configured ?? true;
  const modelName = statusQuery.data?.model || 'gemini-4-hydrogen';
  const liveModelName = statusQuery.data?.liveModel || 'gemini-4-live';
  const liveVoices = statusQuery.data?.liveVoices ?? COACH_LIVE_VOICES;
  const coachUsage =
    usageOverride && usageOverride.date === currentDate
      ? usageOverride
      : (statusQuery.data?.usage ?? null);
  const usageFillColor =
    coachUsage?.status === 'exhausted' || coachUsage?.status === 'critical'
      ? '#ef4444'
      : coachUsage?.status === 'warning'
        ? '#f59e0b'
        : 'var(--os-signal)';
  const formatCompactTokens = (n: number) =>
    n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${n}`;
  const liveHistoryPayload = useMemo(
    () => messages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
    [messages],
  );
  const starterPrompts = statusQuery.data?.suggestedPrompts ?? [
    'Plan my next 2 hours based on today’s Top 3 and energy',
    'Review my week: habits, deep work, and biggest blind spots',
    'Help me triage my overdue and rolled-over tasks',
    'Analyze my recent workouts and suggest today’s training focus',
  ];

  return (
    <div className="flex flex-col min-h-[calc(100vh-4rem)] md:min-h-screen">
      {/* Sticky Header */}
      <header
        style={{
          borderBottom: '1px solid var(--os-border)',
          background: 'var(--os-header)',
          boxShadow: '0 8px 24px -16px rgba(0, 0, 0, 0.85)',
        }}
        className="sticky top-0 z-20 px-4 sm:px-6 lg:px-7 py-3.5"
      >
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
              style={{
                background: 'var(--os-tile-raised)',
                border: '1px solid var(--os-border-strong)',
                boxShadow: 'var(--os-item-shadow)',
              }}
            >
              <Sparkles className="w-4 h-4" style={{ color: 'var(--os-ink)' }} />
            </span>
            <div>
              <h1 className="os-display text-[17px] leading-tight" style={{ color: 'var(--os-ink)' }}>
                Daily OS Coach
              </h1>
              <div className="flex items-center gap-2 mt-0.5">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    background: isConfigured ? 'var(--os-signal)' : 'var(--os-ink-dim)',
                    opacity: isConfigured ? 0.9 : 0.4,
                  }}
                />
                <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
                  Gemini · {modelName} · {currentDate}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isConfigured && (
              <button
                type="button"
                onClick={() => {
                  if (isGenerating) stopGeneration();
                  setLiveTalkOpen((open) => {
                    if (open) setActiveRitualMode('freeform');
                    return !open;
                  });
                }}
                className={
                  liveTalkOpen
                    ? 'os-snap px-3 py-1.5 text-xs well well-interactive cursor-pointer flex items-center gap-1.5'
                    : 'os-snap chrome-btn px-3 py-1.5 text-xs font-semibold cursor-pointer flex items-center gap-1.5'
                }
                style={{
                  borderRadius: 'var(--os-radius-sm)',
                  color: liveTalkOpen ? 'var(--os-ink)' : undefined,
                  borderColor: liveTalkOpen ? 'var(--os-border-strong)' : undefined,
                }}
              >
                <AudioLines className="w-3.5 h-3.5" />
                <span>{liveTalkOpen ? 'Close Live' : 'Live Talk'}</span>
              </button>
            )}
            {messages.length > 0 && (
              <button
                type="button"
                onClick={resetChat}
                className="os-snap px-3 py-1.5 text-xs well well-interactive cursor-pointer flex items-center gap-1.5"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>New Chat</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Column */}
      <div className="flex-1 flex flex-col max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-7 py-5 gap-4">
        {/* Live Grounded Telemetry Strip */}
        <ObsidianTile variant="quiet" className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span
              className="os-mono uppercase tracking-[0.09em]"
              style={{ color: 'var(--os-ink-dim)' }}
            >
              Live Context Synced
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {top3Total !== null && (
                <span className="os-mono px-2 py-0.5 well" style={{ color: 'var(--os-ink-secondary)' }}>
                  Top 3: {top3Done}/{top3Total}
                </span>
              )}
              {habitsScheduled !== null && (
                <span className="os-mono px-2 py-0.5 well" style={{ color: 'var(--os-ink-secondary)' }}>
                  Habits: {habitsDone}/{habitsScheduled}
                </span>
              )}
              {focusMins !== null && (
                <span className="os-mono px-2 py-0.5 well" style={{ color: 'var(--os-ink-secondary)' }}>
                  Focus: {focusMins}m
                </span>
              )}
              {contextSummary?.sleepHours != null && (
                <span className="os-mono px-2 py-0.5 well" style={{ color: 'var(--os-ink-secondary)' }}>
                  Sleep: {contextSummary.sleepHours}h
                </span>
              )}
              {contextSummary && (
                <span className="os-mono px-2 py-0.5 well" style={{ color: 'var(--os-ink-muted)' }}>
                  Workouts: {contextSummary.recentWorkouts} · Vault: {contextSummary.pinnedNotes} pinned
                </span>
              )}
              {coachUsage && (
                <span
                  className="os-mono px-2 py-0.5 well inline-flex items-center gap-2"
                  title={
                    coachUsage.rateLimited
                      ? `Gemini rate limit reached (${coachUsage.requestsUsed}/${coachUsage.requestLimit} requests · ${formatCompactTokens(coachUsage.totalTokens)}/${formatCompactTokens(coachUsage.tokenLimit)} tokens today)`
                      : `Daily Gemini usage: ${coachUsage.usedPercent}% used (${coachUsage.remainingPercent}% left) · ${coachUsage.requestsUsed}/${coachUsage.requestLimit} requests · ${formatCompactTokens(coachUsage.totalTokens)}/${formatCompactTokens(coachUsage.tokenLimit)} tokens today`
                  }
                  style={{
                    color:
                      coachUsage.status === 'exhausted' || coachUsage.status === 'critical'
                        ? '#ef4444'
                        : coachUsage.status === 'warning'
                          ? '#f59e0b'
                          : 'var(--os-ink-secondary)',
                    borderColor:
                      coachUsage.status === 'exhausted' || coachUsage.status === 'critical'
                        ? 'rgba(239, 68, 68, 0.45)'
                        : coachUsage.status === 'warning'
                          ? 'rgba(245, 158, 11, 0.4)'
                          : undefined,
                  }}
                >
                  <span>
                    {coachUsage.rateLimited ? 'AI Limit' : 'AI Usage'}: {coachUsage.usedPercent}%
                  </span>
                  <span
                    className="w-12 h-1.5 rounded-full overflow-hidden inline-block"
                    style={{ background: 'var(--os-border-strong)' }}
                  >
                    <span
                      className="block h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(coachUsage.usedPercent > 0 ? 6 : 0, Math.min(100, coachUsage.usedPercent))}%`,
                        background: usageFillColor,
                      }}
                    />
                  </span>
                  <span className="hidden sm:inline" style={{ color: 'var(--os-ink-dim)' }}>
                    {coachUsage.requestsUsed}/{coachUsage.requestLimit}
                  </span>
                </span>
              )}
            </div>
          </div>
        </ObsidianTile>

        {/* Unconfigured warning */}
        {!statusQuery.isLoading && !isConfigured && (
          <ObsidianTile variant="raised" className="p-4 space-y-1.5">
            <div className="os-mono text-xs font-semibold" style={{ color: 'var(--os-ink)' }}>
              GEMINI_API_KEY Not Configured
            </div>
            <p className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
              Add <code className="os-mono">GEMINI_API_KEY</code> to your server{' '}
              <code className="os-mono">.env</code> (or Vercel project environment variables) to
              activate Daily OS Coach.
            </p>
          </ObsidianTile>
        )}

        {/* Real-Time Gemini Live Voice Studio */}
        {liveTalkOpen && isConfigured && (
          <LiveTalkPanel
            key={`${currentDate}-${activeRitualMode}`}
            currentDate={currentDate}
            liveModel={liveModelName}
            availableVoices={liveVoices}
            chatHistory={liveHistoryPayload}
            ritualMode={activeRitualMode}
            autoStart={true}
            onContextSynced={setContextSummary}
            onTranscriptCommit={handleLiveTranscriptCommit}
            onClose={handleCloseLiveTalk}
          />
        )}

        {/* Empty State + Starter Prompts */}
        {messages.length === 0 && !liveTalkOpen ? (
          <div className="flex-1 flex flex-col justify-center py-4 space-y-5">
            <div className="space-y-1.5 max-w-xl">
              <h2 className="os-display text-xl" style={{ color: 'var(--os-ink)' }}>
                Ask anything about your day, week, training, or vault.
              </h2>
              <p className="text-[13px]" style={{ color: 'var(--os-ink-muted)' }}>
                Gemini reads your live Daily Top 3, habits, vitals, deep work sessions, workouts,
                reading shelf, and Idea Vault notes before replying.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={!isConfigured || isGenerating}
                  onClick={() => sendMessage(prompt)}
                  className="os-snap shadow-item p-3.5 text-left cursor-pointer flex items-start justify-between gap-3 disabled:opacity-45"
                >
                  <span className="text-[13px] leading-snug" style={{ color: 'var(--os-ink-secondary)' }}>
                    {prompt}
                  </span>
                  <Sparkles
                    className="w-3.5 h-3.5 shrink-0 mt-0.5"
                    style={{ color: 'var(--os-ink-dim)' }}
                  />
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Conversation Thread */
          <div className="flex-1 space-y-3.5 pb-2">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isLastUser = isUser && msg.id === lastUserMessageId;
              const isEditing = editingMsgId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {isUser ? (
                    <div
                      className={`group flex flex-col items-end gap-1.5 max-w-[85%] sm:max-w-[75%] ${isEditing ? 'w-full' : ''}`}
                    >
                      {isEditing ? (
                        <ObsidianTile variant="raised" className="w-full p-3 space-y-2.5">
                          <textarea
                            value={editingDraft}
                            onChange={(e) => setEditingDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                submitEditedPrompt(msg.id);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                cancelEditingPrompt();
                              }
                            }}
                            rows={2}
                            autoFocus
                            className="w-full resize-none bg-transparent px-3 py-2 text-[13.5px] leading-snug well focus:outline-none max-h-40"
                            style={{ color: 'var(--os-ink)' }}
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={cancelEditingPrompt}
                              className="os-snap px-2.5 py-1.5 text-xs well well-interactive cursor-pointer flex items-center gap-1"
                              style={{ color: 'var(--os-ink-muted)' }}
                            >
                              <X className="w-3 h-3" />
                              <span>Cancel</span>
                            </button>
                            <button
                              type="button"
                              disabled={!editingDraft.trim()}
                              onClick={() => submitEditedPrompt(msg.id)}
                              className="os-snap chrome-btn px-3 py-1.5 text-xs font-semibold cursor-pointer flex items-center gap-1.5 disabled:opacity-45"
                              style={{ borderRadius: 'var(--os-radius-sm)' }}
                            >
                              <CornerDownLeft className="w-3 h-3" />
                              <span>Save &amp; Send</span>
                            </button>
                          </div>
                        </ObsidianTile>
                      ) : (
                        <>
                          <div
                            className="px-4 py-3 rounded-[14px] text-[13.5px] leading-relaxed whitespace-pre-wrap"
                            style={{
                              background: 'var(--os-inset-active)',
                              border: '1px solid var(--os-border-strong)',
                              color: 'var(--os-ink)',
                              boxShadow: 'var(--os-item-shadow)',
                            }}
                          >
                            {msg.content}
                          </div>

                          {/* ChatGPT / Gemini style hover action bar on the last user prompt */}
                          {isLastUser && (
                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-150">
                              <button
                                type="button"
                                onClick={() => void handleCopy(msg)}
                                title="Copy prompt"
                                className="os-snap px-2 py-1 text-[11px] well well-interactive cursor-pointer flex items-center gap-1"
                                style={{ color: 'var(--os-ink-muted)' }}
                              >
                                {copiedId === msg.id ? (
                                  <>
                                    <Check className="w-3 h-3" style={{ color: 'var(--os-ink)' }} />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditingPrompt(msg)}
                                title="Edit prompt"
                                className="os-snap px-2 py-1 text-[11px] well well-interactive cursor-pointer flex items-center gap-1"
                                style={{ color: 'var(--os-ink-muted)' }}
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              {!isGenerating && (
                                <button
                                  type="button"
                                  onClick={() => retryPrompt(msg)}
                                  title="Resend prompt"
                                  className="os-snap px-2 py-1 text-[11px] well well-interactive cursor-pointer flex items-center gap-1"
                                  style={{ color: 'var(--os-ink-muted)' }}
                                >
                                  <RotateCw className="w-3 h-3" />
                                  <span>Retry</span>
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <ObsidianTile className="w-full p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--os-ink)' }} />
                          <span
                            className="os-mono text-[11px] uppercase tracking-[0.08em]"
                            style={{ color: 'var(--os-ink-muted)' }}
                          >
                            {msg.source === 'voice' ? 'Gemini Coach · Live Voice' : 'Gemini Coach'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg)}
                            className="os-snap px-2 py-1 text-[11px] well well-interactive cursor-pointer flex items-center gap-1"
                            style={{ color: 'var(--os-ink-muted)' }}
                            title="Copy response"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3 h-3" style={{ color: 'var(--os-ink)' }} />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={msg.savedToVault || saveVaultMutation.isPending}
                            onClick={() => saveVaultMutation.mutate(msg)}
                            className="os-snap px-2 py-1 text-[11px] well well-interactive cursor-pointer flex items-center gap-1 disabled:opacity-60"
                            style={{ color: msg.savedToVault ? 'var(--os-ink)' : 'var(--os-ink-muted)' }}
                            title="Save reply to Idea Vault"
                          >
                            {msg.savedToVault ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Saved to Vault</span>
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="w-3 h-3" />
                                <span>Save to Vault</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {msg.actions && msg.actions.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {msg.actions.map((act, idx) => (
                            <span
                              key={`${msg.id}-act-${idx}`}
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

                      <CoachMarkdown text={msg.content} />
                    </ObsidianTile>
                  )}
                </div>
              );
            })}

            {isGenerating && (
              <ObsidianTile variant="quiet" className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" style={{ color: 'var(--os-ink)' }} />
                  <span className="os-mono text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                    Analyzing your Daily OS telemetry &amp; crafting response...
                  </span>
                </div>
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer flex items-center gap-1.5 shrink-0"
                  style={{ color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Stop</span>
                </button>
              </ObsidianTile>
            )}

            {errorMsg && (
              <div
                className="px-4 py-3 well text-xs flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }}
              >
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Follow-up suggestions */}
            {!isGenerating && followUps.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {followUps.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="os-snap px-3 py-1.5 text-xs well well-interactive cursor-pointer"
                    style={{ color: 'var(--os-ink-secondary)' }}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            <div ref={endRef} />
          </div>
        )}

        {/* Composer */}
        <div className="sticky bottom-16 md:bottom-4 z-10 pt-2">
          <ObsidianTile variant="raised" className="p-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (isGenerating) {
                  stopGeneration();
                } else {
                  sendMessage(input);
                }
              }}
              className="flex items-end gap-2.5"
            >
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!isGenerating) sendMessage(input);
                  }
                }}
                rows={1}
                disabled={!isConfigured}
                aria-label="Message Daily OS Coach"
                className="flex-1 resize-none bg-transparent px-3 py-2.5 min-h-[40px] text-[13.5px] leading-snug well focus:outline-none max-h-36"
                style={{ color: 'var(--os-ink)' }}
              />
              {!isGenerating && (
                <button
                  type="button"
                  disabled={!isConfigured}
                  onClick={() => setLiveTalkOpen((open) => !open)}
                  className="os-snap px-3 py-2.5 text-xs well well-interactive cursor-pointer flex items-center gap-1.5 shrink-0 disabled:opacity-45"
                  style={{
                    color: liveTalkOpen ? 'var(--os-ink)' : 'var(--os-ink-secondary)',
                    borderColor: liveTalkOpen ? 'var(--os-border-strong)' : undefined,
                  }}
                  aria-label={liveTalkOpen ? 'Close Live Talk' : 'Start Live Talk'}
                  title="Live AI Talk (Voice)"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Talk</span>
                </button>
              )}
              {isGenerating ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="os-snap chrome-btn px-4 py-2.5 text-xs font-semibold cursor-pointer flex items-center gap-1.5 shrink-0"
                  style={{ borderRadius: 'var(--os-radius-sm)' }}
                  aria-label="Stop generating"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!isConfigured || !input.trim()}
                  className="os-snap chrome-btn px-4 py-2.5 text-xs font-semibold cursor-pointer flex items-center gap-1.5 shrink-0 disabled:opacity-45"
                  style={{ borderRadius: 'var(--os-radius-sm)' }}
                >
                  <CornerDownLeft className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              )}
            </form>
          </ObsidianTile>
        </div>
      </div>
    </div>
  );
}
