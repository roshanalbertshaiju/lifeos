import { GoogleGenAI, Modality } from '@google/genai';
import { and, asc, eq, ne } from 'drizzle-orm';
import {
  COACH_LIVE_VOICES,
  COACH_TASK_TOOL_NAMES,
  addDays,
  dailyLogs,
  getLogicalDate,
  tasks,
  type CoachLiveRitualMode,
  type CoachLiveVoice,
  type CoachMessageInput,
  type CoachTaskToolName,
  type MorningBriefPayload,
  type MorningBriefSuggestion,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { getOrCreateSettings } from '../routes/settings.js';
import { buildDailyOsCoachContext, type CoachContextSummary } from './coachContext.js';
import {
  recordGeminiRateLimit,
  recordGeminiUsage,
  type CoachUsageDto,
} from './aiUsage.js';
import {
  executeCoachTaskTool,
  INTERACTIONS_TASK_TOOLS,
  LIVE_COACH_FUNCTION_DECLARATIONS,
  type CoachActionRecord,
} from './coachTools.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GEMINI_LIVE_MODEL = 'gemini-4-live';
export const FALLBACK_GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-neon'] as const;

export const DEFAULT_COACH_PROMPTS = [
  'Plan my next 2 hours based on today’s Top 3 and energy',
  'Review my week: habits, deep work, and biggest blind spots',
  'Help me triage my overdue and rolled-over tasks',
  'Analyze my recent workouts and suggest today’s training focus',
  'Connect ideas from my scratchpad and pinned Vault notes',
];

export interface CoachStatusDto {
  configured: boolean;
  model: string;
  liveModel: string;
  liveVoices: readonly CoachLiveVoice[];
  mode: 'interactions' | 'unconfigured';
  suggestedPrompts: string[];
  usage?: CoachUsageDto;
}

export interface CoachChatResult {
  reply: string;
  model: string;
  mode: 'interactions';
  interactionId: string | null;
  contextDate: string;
  contextSummary: CoachContextSummary;
  suggestedFollowUps: string[];
  actions: CoachActionRecord[];
  mutatedTasks: boolean;
  usage?: CoachUsageDto;
}

export interface CoachLiveTokenResult {
  token: string;
  model: string;
  voice: CoachLiveVoice;
  ritualMode: CoachLiveRitualMode;
  apiVersion: 'v1beta';
  expiresAt: string;
  contextDate: string;
  contextSummary: CoachContextSummary;
  usage?: CoachUsageDto;
}

export interface CoachModelCallParams {
  userId: string;
  date: string;
  model: string;
  systemInstruction: string;
  message: string;
  history: CoachMessageInput[];
  previousInteractionId?: string | null;
}

export interface CoachModelCallOutput {
  text: string;
  interactionId: string | null;
  model?: string;
  actions?: CoachActionRecord[];
  mutatedTasks?: boolean;
  usage?: {
    requests?: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
}

export interface CoachLiveTokenCallParams {
  model: string;
  voice: CoachLiveVoice;
  systemInstruction: string;
  expireTime: string;
  newSessionExpireTime: string;
}

export interface CoachLiveTokenCallOutput {
  token: string;
  model?: string;
}

type CoachModelRunner = (params: CoachModelCallParams) => Promise<CoachModelCallOutput>;
type CoachLiveTokenRunner = (
  params: CoachLiveTokenCallParams,
) => Promise<CoachLiveTokenCallOutput>;

let customTestRunner: CoachModelRunner | null = null;
let customLiveTokenRunner: CoachLiveTokenRunner | null = null;
let cachedClient: GoogleGenAI | null = null;
let cachedClientKey: string | null = null;
let cachedLiveClient: GoogleGenAI | null = null;
let cachedLiveClientKey: string | null = null;

export function setCoachModelRunnerForTesting(runner: CoachModelRunner | null): void {
  customTestRunner = runner;
}

export function setCoachLiveTokenRunnerForTesting(runner: CoachLiveTokenRunner | null): void {
  customLiveTokenRunner = runner;
}

export function getGeminiApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim();
  return raw && raw.length > 0 ? raw : null;
}

export function getGeminiModel(): string {
  const raw = process.env.GEMINI_MODEL?.trim();
  return raw && raw.length > 0 ? raw : DEFAULT_GEMINI_MODEL;
}

export function getGeminiLiveModel(): string {
  const raw = process.env.GEMINI_LIVE_MODEL?.trim();
  return raw && raw.length > 0 ? raw : DEFAULT_GEMINI_LIVE_MODEL;
}

export function isGeminiConfigured(): boolean {
  return Boolean(customTestRunner || customLiveTokenRunner || getGeminiApiKey());
}

export function getCoachStatus(): CoachStatusDto {
  const configured = isGeminiConfigured();
  return {
    configured,
    model: getGeminiModel(),
    liveModel: getGeminiLiveModel(),
    liveVoices: COACH_LIVE_VOICES,
    mode: configured ? 'interactions' : 'unconfigured',
    suggestedPrompts: DEFAULT_COACH_PROMPTS,
  };
}

function getGenAiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new CoachServiceError(
      'Gemini API key is not configured on the server. Set GEMINI_API_KEY in your environment.',
      503,
    );
  }
  if (!cachedClient || cachedClientKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedClientKey = apiKey;
  }
  return cachedClient;
}

function getLiveGenAiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new CoachServiceError(
      'Gemini API key is not configured on the server. Set GEMINI_API_KEY in your environment.',
      503,
    );
  }
  if (!cachedLiveClient || cachedLiveClientKey !== apiKey) {
    // Live API and Ephemeral Tokens require v1beta
    cachedLiveClient = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });
    cachedLiveClientKey = apiKey;
  }
  return cachedLiveClient;
}

export class CoachServiceError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'CoachServiceError';
    this.status = status;
  }
}

function buildInputWithFallbackHistory(message: string, history: CoachMessageInput[]): string {
  if (!history.length) return message;
  const recent = history.slice(-6);
  const transcript = recent
    .map((m) => `${m.role === 'user' ? 'User' : 'Coach'}: ${m.content.trim().slice(0, 400)}`)
    .join('\n');
  return `Recent context:\n${transcript}\n\nUser:\n${message}`;
}

async function defaultModelRunner(params: CoachModelCallParams): Promise<CoachModelCallOutput> {
  const ai = getGenAiClient();

  const candidateModels = [
    params.model,
    ...FALLBACK_GEMINI_MODELS.filter((m) => m !== params.model),
  ];

  let hasMutatedInAnyAttempt = false;
  const callInteractions = async (modelName: string, usePreviousId: boolean) => {
    const initialInput = usePreviousId
      ? params.message
      : buildInputWithFallbackHistory(params.message, params.history);

    const actions: CoachActionRecord[] = [];
    let mutatedTasks = false;
    let hasMutatedInLoop = false;
    let endedWithPendingCalls = false;
    let prevId: string | undefined = usePreviousId
      ? (params.previousInteractionId ?? undefined)
      : undefined;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let nextInput: any = initialInput;
    let interaction: Awaited<ReturnType<typeof ai.interactions.create>> | null = null;
    let apiRequests = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;

    const validToolNames = new Set<string>(COACH_TASK_TOOL_NAMES);

    for (let hop = 0; hop < 6; hop++) {
      interaction = await ai.interactions.create({
        model: modelName,
        input: nextInput,
        system_instruction: params.systemInstruction,
        previous_interaction_id: prevId,
        tools: INTERACTIONS_TASK_TOOLS,
        generation_config: {
          thinking_level: 'low',
          max_output_tokens: 800,
        },
      });
      apiRequests++;
      const hopUsage = interaction.usage;
      if (hopUsage) {
        const inTok = hopUsage.total_input_tokens ?? 0;
        const outTok = hopUsage.total_output_tokens ?? 0;
        inputTokens += inTok;
        outputTokens += outTok;
        totalTokens += hopUsage.total_tokens ?? inTok + outTok;
      }

      const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
      const fnCalls = steps.filter(
        (s): s is { type: 'function_call'; id: string; name: string; arguments: Record<string, unknown> } =>
          s.type === 'function_call',
      );

      if (fnCalls.length === 0) {
        endedWithPendingCalls = false;
        break;
      }

      endedWithPendingCalls = true;
      const resultSteps = [];
      for (const call of fnCalls) {
        if (!validToolNames.has(call.name)) {
          resultSteps.push({
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            is_error: true,
            result: JSON.stringify({ error: `Unsupported tool: ${call.name}` }),
          });
          continue;
        }

        try {
          const exec = await executeCoachTaskTool({
            userId: params.userId,
            name: call.name as CoachTaskToolName,
            args: call.arguments ?? {},
            date: params.date,
          });
          if (exec.mutatedTasks) {
            mutatedTasks = true;
            hasMutatedInLoop = true;
            hasMutatedInAnyAttempt = true;
          }
          actions.push({
            tool: call.name as CoachTaskToolName,
            ok: exec.ok,
            summary: exec.summary,
          });
          resultSteps.push({
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            is_error: !exec.ok,
            result: JSON.stringify(exec.result),
          });
        } catch (toolErr) {
          const message = toolErr instanceof Error ? toolErr.message : 'Tool execution failed';
          actions.push({
            tool: call.name as CoachTaskToolName,
            ok: false,
            summary: message,
          });
          resultSteps.push({
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            is_error: true,
            result: JSON.stringify({ error: message }),
          });
        }
      }

      prevId = interaction.id ?? undefined;
      nextInput = resultSteps;
    }

    const text =
      interaction?.output_text?.trim() ||
      (actions.length > 0
        ? `Done — ${actions.map((a) => a.summary).join('; ')}.`
        : '');
    if (!text) {
      throw new CoachServiceError('Gemini returned an empty response. Please try again.', 502);
    }

    return {
      text,
      interactionId: endedWithPendingCalls ? null : (interaction?.id ?? null),
      model: modelName,
      actions,
      mutatedTasks,
      usage: {
        requests: Math.max(1, apiRequests),
        inputTokens,
        outputTokens,
        totalTokens,
      },
      __hasMutated: hasMutatedInLoop,
    };
  };

  let lastErr: unknown;
  for (let i = 0; i < candidateModels.length; i++) {
    const modelName = candidateModels[i]!;
    const canUsePrevId = Boolean(params.previousInteractionId && i === 0);

    try {
      if (canUsePrevId) {
        try {
          const res = await callInteractions(modelName, true);
          return {
            text: res.text,
            interactionId: res.interactionId,
            model: res.model,
            actions: res.actions,
            mutatedTasks: res.mutatedTasks,
            usage: res.usage,
          };
        } catch (err) {
          const status = (err as { status?: number })?.status;
          if (!hasMutatedInAnyAttempt && (status === 400 || status === 404)) {
            const res = await callInteractions(modelName, false);
            return {
              text: res.text,
              interactionId: res.interactionId,
              model: res.model,
              actions: res.actions,
              mutatedTasks: res.mutatedTasks,
              usage: res.usage,
            };
          }
          throw err;
        }
      }
      const res = await callInteractions(modelName, false);
      return {
        text: res.text,
        interactionId: res.interactionId,
        model: res.model,
        actions: res.actions,
        mutatedTasks: res.mutatedTasks,
        usage: res.usage,
      };
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransientDemand = status === 503 || status === 429 || msg.includes('503') || msg.includes('high demand');
      if (!hasMutatedInAnyAttempt && isTransientDemand && i < candidateModels.length - 1) {
        console.warn(`[coach] ${modelName} unavailable (${status ?? 'transient'}), falling back to ${candidateModels[i + 1]}`);
        continue;
      }
      throw err;
    }
  }

  throw lastErr;
}

function buildSuggestedFollowUps(summary: CoachContextSummary): string[] {
  const out: string[] = [];
  if (summary.top3Total === 0) {
    out.push('Suggest my Daily Top 3 for today');
  } else if (summary.top3Done < summary.top3Total) {
    out.push('Break my next Top 3 task into a 25-min focus block');
  }
  if (summary.habitsScheduled > 0 && summary.habitsDone < summary.habitsScheduled) {
    out.push('Which remaining habits give the highest leverage today?');
  }
  if (summary.sleepHours == null) {
    out.push('Give me a quick evening wind-down checklist');
  } else if (summary.todayFocusMins < 60) {
    out.push('Design a distraction-free deep work sprint right now');
  }
  if (summary.recentWorkouts > 0) {
    out.push('Review my training volume and recovery balance');
  }
  if (out.length < 3) {
    out.push('Draft my 60-second evening shutdown reflection');
  }
  return out.slice(0, 3);
}

export async function runCoachChat(params: {
  userId: string;
  message: string;
  date?: string;
  history?: CoachMessageInput[];
  previousInteractionId?: string | null;
}): Promise<CoachChatResult> {
  if (!isGeminiConfigured()) {
    throw new CoachServiceError(
      'Gemini API key is not configured on the server. Set GEMINI_API_KEY in .env.',
      503,
    );
  }

  const context = await buildDailyOsCoachContext(params.userId, params.date);
  const model = getGeminiModel();
  const runner = customTestRunner ?? defaultModelRunner;

  try {
    const result = await runner({
      userId: params.userId,
      date: context.date,
      model,
      systemInstruction: context.systemPrompt,
      message: params.message,
      history: params.history ?? [],
      previousInteractionId: params.previousInteractionId ?? null,
    });

    const mutatedTasks = Boolean(result.mutatedTasks);
    const [finalSummary, usage] = await Promise.all([
      mutatedTasks
        ? buildDailyOsCoachContext(params.userId, context.date, { bypassCache: true }).then(
            (ctx) => ctx.summary,
          )
        : Promise.resolve(context.summary),
      recordGeminiUsage({
        userId: params.userId,
        date: context.date,
        requests: result.usage?.requests ?? 1,
        inputTokens: result.usage?.inputTokens ?? 0,
        outputTokens: result.usage?.outputTokens ?? 0,
        totalTokens: result.usage?.totalTokens ?? 0,
      }).catch(() => undefined),
    ]);

    return {
      reply: result.text,
      model: result.model ?? model,
      mode: 'interactions',
      interactionId: result.interactionId,
      contextDate: context.date,
      contextSummary: finalSummary,
      suggestedFollowUps: buildSuggestedFollowUps(finalSummary),
      actions: result.actions ?? [],
      mutatedTasks,
      usage,
    };
  } catch (err) {
    if (err instanceof CoachServiceError) throw err;
    const status = (err as { status?: number })?.status;
    if (status === 401 || status === 403) {
      throw new CoachServiceError(
        'Gemini authentication failed. Check that GEMINI_API_KEY is valid and active.',
        502,
      );
    }
    if (status === 429) {
      await recordGeminiRateLimit(params.userId, context.date).catch(() => undefined);
      throw new CoachServiceError(
        'Gemini rate limit reached. Please wait a moment and try again.',
        429,
      );
    }
    if (status === 503) {
      throw new CoachServiceError(
        'Gemini is experiencing temporary high demand. Please retry in a few seconds.',
        503,
      );
    }
    const detail = err instanceof Error ? err.message : 'Unknown Gemini API error';
    console.error('[coach] Gemini call failed:', detail);
    throw new CoachServiceError('Failed to reach Gemini Coach. Please try again shortly.', 502);
  }
}

function buildLiveVoiceSystemInstruction(
  baseSystemPrompt: string,
  history: CoachMessageInput[] = [],
  ritualMode: CoachLiveRitualMode = 'freeform',
): string {
  const voiceRules = [
    '',
    '## LIVE VOICE MODE RULES',
    '- Real-time voice call: speak naturally and concisely (2–3 spoken sentences) unless asked to elaborate. Never read markdown, bullets, UUIDs, or emojis aloud.',
    '- Mutating tools (create_task, update_task, delete_task, create_habit, log_habit, delete_habit, create_target, seal_day_shutdown) open a confirmation popup for the user before saving. If the user rejects a popup, acknowledge calmly and ask what they meant; if confirmed, confirm briefly.',
    '- Call get_daily_os_details(section) only when asked about workouts, vault notes, reading, projects, scratchpad, or reflections.',
    '- When asked to cut/end the call, hang up, or disconnect, immediately call `end_call` and say a 2–4 word goodbye.',
  ];

  if (ritualMode === 'morning_brief') {
    voiceRules.push(
      '',
      '## COACH-LED RITUAL: 60-SECOND MORNING BRIEF',
      '- Lead the conversation calmly right away when kicked off.',
      '- Step 1: Give a crisp 2-sentence brief grounded in sleep, upcoming deadlines, and any carry-over or friction from the snapshot.',
      '- Step 2: Propose up to 3 realistic Daily Top 3 priorities (respecting max 3/day) and ask if the user wants to pin them.',
      '- Step 3: When approved, use create_task or update_task with isTop3=true and scheduledDate="today". Once locked in, offer a brief send-off and call end_call if they are ready to start.',
    );
  } else if (ritualMode === 'evening_shutdown') {
    voiceRules.push(
      '',
      '## COACH-LED RITUAL: 60-SECOND EVENING SHUTDOWN',
      '- Lead the conversation warmly and efficiently right away when kicked off.',
      '- Step 1: Briefly recap what got done today and ask how to triage unfinished tasks (tomorrow, backlog, or drop) — call update_task for agreed moves.',
      '- Step 2: Ask for one quick win from today and tomorrow’s #1 first move.',
      '- Step 3: Offer to pin tomorrow’s Top 3 (create_task/update_task with scheduledDate="tomorrow", isTop3=true) and seal today via seal_day_shutdown(reflectionWin, reflectionBlocker, reflectionNext).',
      '- Keep the whole ritual calm, anti-guilt, and under ~60 seconds. Call end_call once sealed.',
    );
  } else if (ritualMode === 'weekly_reset') {
    voiceRules.push(
      '',
      '## COACH-LED RITUAL: 2-MINUTE WEEKLY RESET',
      '- Lead the conversation right away when kicked off.',
      '- Step 1: Summarize the week’s momentum, habits, focus hours, and any chronically rolled-over tasks.',
      '- Step 2: Help prune stuck tasks (update_task to backlog/dropped) and ask for 2–3 clear targets for next week.',
      '- Step 3: Save agreed targets using create_target(title, periodType="weekly"). Wrap up crisply and call end_call when done.',
    );
  }

  if (history.length > 0) {
    const recent = history.slice(-4);
    voiceRules.push('', '## RECENT TEXT CHAT');
    for (const m of recent) {
      const clean = m.content.trim().slice(0, 220);
      voiceRules.push(`${m.role === 'user' ? 'User' : 'Coach'}: ${clean}`);
    }
  }

  return `${baseSystemPrompt}\n${voiceRules.join('\n')}`;
}

async function defaultLiveTokenRunner(
  params: CoachLiveTokenCallParams,
): Promise<CoachLiveTokenCallOutput> {
  const ai = getLiveGenAiClient();
  const authToken = await ai.authTokens.create({
    config: {
      uses: 1,
      expireTime: params.expireTime,
      newSessionExpireTime: params.newSessionExpireTime,
      liveConnectConstraints: {
        model: params.model,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: {
            parts: [{ text: params.systemInstruction }],
          },
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: params.voice,
              },
            },
          },
          tools: [
            {
              functionDeclarations: LIVE_COACH_FUNCTION_DECLARATIONS,
            },
          ],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          sessionResumption: {},
          contextWindowCompression: {
            triggerTokens: '12000',
            slidingWindow: {
              targetTokens: '6000',
            },
          },
        },
      },
    },
  });

  if (!authToken.name) {
    throw new CoachServiceError('Gemini did not return an ephemeral session token.', 502);
  }

  return {
    token: authToken.name,
    model: params.model,
  };
}

export async function createCoachLiveSessionToken(params: {
  userId: string;
  date?: string;
  voice?: CoachLiveVoice;
  ritualMode?: CoachLiveRitualMode;
  history?: CoachMessageInput[];
}): Promise<CoachLiveTokenResult> {
  if (!isGeminiConfigured()) {
    throw new CoachServiceError(
      'Gemini API key is not configured on the server. Set GEMINI_API_KEY in .env.',
      503,
    );
  }

  const voice: CoachLiveVoice = params.voice ?? 'Kore';
  const ritualMode: CoachLiveRitualMode = params.ritualMode ?? 'freeform';
  const context = await buildDailyOsCoachContext(params.userId, params.date);
  const model = getGeminiLiveModel();
  const now = Date.now();
  const expireTime = new Date(now + 30 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString();
  const systemInstruction = buildLiveVoiceSystemInstruction(
    context.systemPrompt,
    params.history ?? [],
    ritualMode,
  );
  const liveRunner = customLiveTokenRunner ?? defaultLiveTokenRunner;

  try {
    const result = await liveRunner({
      model,
      voice,
      systemInstruction,
      expireTime,
      newSessionExpireTime,
    });

    const usage = await recordGeminiUsage({
      userId: params.userId,
      date: context.date,
      requests: 1,
    }).catch(() => undefined);

    return {
      token: result.token,
      model: result.model ?? model,
      voice,
      ritualMode,
      apiVersion: 'v1beta',
      expiresAt: expireTime,
      contextDate: context.date,
      contextSummary: context.summary,
      usage,
    };
  } catch (err) {
    if (err instanceof CoachServiceError) throw err;
    const status = (err as { status?: number })?.status;
    if (status === 401 || status === 403) {
      throw new CoachServiceError(
        'Gemini authentication failed. Check that GEMINI_API_KEY is valid and active.',
        502,
      );
    }
    if (status === 429) {
      await recordGeminiRateLimit(params.userId, context.date).catch(() => undefined);
      throw new CoachServiceError(
        'Gemini rate limit reached. Please wait a moment and try again.',
        429,
      );
    }
    if (status === 503) {
      throw new CoachServiceError(
        'Gemini Live is experiencing temporary high demand. Please retry in a few seconds.',
        503,
      );
    }
    const detail = err instanceof Error ? err.message : 'Unknown Gemini Live API error';
    console.error('[coach/live] Ephemeral token creation failed:', detail);
    throw new CoachServiceError(
      'Failed to initialize Gemini Live voice session. Please try again shortly.',
      502,
    );
  }
}

function parseJsonObjectFromText(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function runSingleShotTextPrompt(
  systemInstruction: string,
  userPrompt: string,
  maxOutputTokens = 320,
  usageCtx?: { userId: string; date?: string },
): Promise<string | null> {
  if (customTestRunner) {
    const out = await customTestRunner({
      userId: usageCtx?.userId ?? 'system',
      date: usageCtx?.date ?? '',
      model: getGeminiModel(),
      systemInstruction,
      message: userPrompt,
      history: [],
    });
    if (usageCtx) {
      await recordGeminiUsage({
        userId: usageCtx.userId,
        date: usageCtx.date,
        requests: out.usage?.requests ?? 1,
        inputTokens: out.usage?.inputTokens ?? 0,
        outputTokens: out.usage?.outputTokens ?? 0,
        totalTokens: out.usage?.totalTokens ?? 0,
      }).catch(() => undefined);
    }
    return out.text?.trim() || null;
  }

  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;

  const ai = getGenAiClient();
  const primary = getGeminiModel();
  const models = [primary, ...FALLBACK_GEMINI_MODELS.filter((m) => m !== primary)];

  for (const modelName of models) {
    try {
      const interaction = await ai.interactions.create({
        model: modelName,
        input: userPrompt,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
          max_output_tokens: maxOutputTokens,
        },
      });
      if (usageCtx) {
        const u = interaction.usage;
        const inTok = u?.total_input_tokens ?? 0;
        const outTok = u?.total_output_tokens ?? 0;
        await recordGeminiUsage({
          userId: usageCtx.userId,
          date: usageCtx.date,
          requests: 1,
          inputTokens: inTok,
          outputTokens: outTok,
          totalTokens: u?.total_tokens ?? inTok + outTok,
        }).catch(() => undefined);
      }
      const text = interaction?.output_text?.trim();
      if (text) return text;
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 429 && usageCtx) {
        await recordGeminiRateLimit(usageCtx.userId, usageCtx.date).catch(() => undefined);
      }
      if (status === 429 || status === 503) continue;
      console.warn(`[coach/brief] ${modelName} failed:`, err instanceof Error ? err.message : err);
      break;
    }
  }
  return null;
}

/**
 * Generates (and caches once per logical day on daily_logs.morning_brief_json)
 * a sharp 2-line Morning Brief + up to 3 suggested Top 3 moves.
 * Gracefully falls back to a crisp deterministic brief if Gemini is unavailable.
 */
export async function generateDailyMorningBrief(params: {
  userId: string;
  date?: string;
  forceRefresh?: boolean;
}): Promise<MorningBriefPayload> {
  const db = getDb();
  const settings = await getOrCreateSettings(params.userId);
  const date = params.date || getLogicalDate(new Date(), settings.dayResetHour);
  const yesterdayDate = addDays(date, -1);

  if (!params.forceRefresh) {
    const [existing] = await db
      .select({ morningBriefJson: dailyLogs.morningBriefJson })
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, params.userId), eq(dailyLogs.date, date)));
    if (existing?.morningBriefJson && existing.morningBriefJson.date === date) {
      return existing.morningBriefJson;
    }
  }

  const [context, openUserTasks, yesterdayRows] = await Promise.all([
    buildDailyOsCoachContext(params.userId, date, { bypassCache: params.forceRefresh }),
    db
      .select({
        id: tasks.id,
        title: tasks.title,
        scheduledDate: tasks.scheduledDate,
        dueDate: tasks.dueDate,
        isTop3: tasks.isTop3,
        rolloverCount: tasks.rolloverCount,
        status: tasks.status,
      })
      .from(tasks)
      .where(and(eq(tasks.userId, params.userId), eq(tasks.status, 'todo')))
      .orderBy(asc(tasks.position), asc(tasks.createdAt)),
    db
      .select({ reflectionNext: dailyLogs.reflectionNext })
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, params.userId), eq(dailyLogs.date, yesterdayDate))),
  ]);

  const existingTop3 = openUserTasks.filter((t) => t.isTop3 && t.scheduledDate === date);
  const remainingSlots = Math.max(0, 3 - existingTop3.length);
  const yesterdayNext = yesterdayRows[0]?.reflectionNext?.trim() ?? '';

  // Heuristic candidates (today's non-Top3, overdue, due soon, or yesterdayNext)
  const candidateTasks = openUserTasks
    .filter((t) => !(t.isTop3 && t.scheduledDate === date))
    .sort((a, b) => {
      const aToday = a.scheduledDate === date ? 0 : a.scheduledDate && a.scheduledDate < date ? 1 : 2;
      const bToday = b.scheduledDate === date ? 0 : b.scheduledDate && b.scheduledDate < date ? 1 : 2;
      if (aToday !== bToday) return aToday - bToday;
      const aDue = a.dueDate ?? '9999-12-31';
      const bDue = b.dueDate ?? '9999-12-31';
      return aDue.localeCompare(bDue);
    });

  const buildFallbackBrief = (): MorningBriefPayload => {
    const sleepHrs = context.summary.sleepHours;
    const sleepPart =
      sleepHrs != null
        ? sleepHrs < 6
          ? `${sleepHrs}h sleep — keep Top 3 lean and protect energy.`
          : `${sleepHrs}h sleep logged — steady runway for deep work.`
        : 'Fresh day — lock in your highest-leverage move first.';
    const advice =
      yesterdayNext
        ? `Start with last night’s carry-over: "${yesterdayNext}".`
        : context.summary.top3Total === 0
          ? 'Pick 1–3 clear Top 3 moves before checking messages.'
          : `${context.summary.top3Done}/${context.summary.top3Total} Top 3 done · ${context.summary.habitsDone}/${context.summary.habitsScheduled} habits checked.`;

    const suggestions: MorningBriefSuggestion[] = [];
    if (
      yesterdayNext &&
      !existingTop3.some((t) => t.title.trim().toLowerCase() === yesterdayNext.toLowerCase())
    ) {
      const match = candidateTasks.find(
        (t) => t.title.trim().toLowerCase() === yesterdayNext.toLowerCase(),
      );
      suggestions.push({ title: yesterdayNext, taskId: match?.id ?? null });
    }
    for (const t of candidateTasks) {
      if (suggestions.length >= Math.max(remainingSlots, 1)) break;
      if (suggestions.some((s) => s.title.toLowerCase() === t.title.trim().toLowerCase())) continue;
      suggestions.push({ title: t.title, taskId: t.id });
    }

    return {
      date,
      headline: sleepPart,
      advice,
      suggestedTop3: suggestions.slice(0, Math.min(3, Math.max(remainingSlots, 0))),
      source: 'heuristic',
      generatedAt: new Date().toISOString(),
    };
  };

  let brief: MorningBriefPayload | null = null;

  if (isGeminiConfigured()) {
    const prompt = [
      `Generate a concise, high-agency Morning Brief for today (${date}).`,
      `Return ONLY valid JSON with exact keys:`,
      `{"headline": string (<= 95 chars, sharp summary of sleep/deadlines/load), "advice": string (<= 135 chars, 1 concrete tactical cue), "suggestedTop3": Array<{"title": string}> (0 to ${remainingSlots} concrete Top 3 suggestions from existing open tasks or yesterday's first move; return [] if Top 3 already has 3 items)}`,
      `No markdown fences or extra commentary. Ground strictly in the snapshot.`,
    ].join('\n');

    const raw = await runSingleShotTextPrompt(context.systemPrompt, prompt, 280, {
      userId: params.userId,
      date,
    });
    const parsed = raw ? parseJsonObjectFromText(raw) : null;
    const headline = typeof parsed?.headline === 'string' ? parsed.headline.trim().slice(0, 140) : '';
    const advice = typeof parsed?.advice === 'string' ? parsed.advice.trim().slice(0, 200) : '';
    if (headline && advice) {
      const rawSugs = Array.isArray(parsed?.suggestedTop3) ? parsed.suggestedTop3 : [];
      const suggestedTop3: MorningBriefSuggestion[] = [];
      for (const item of rawSugs) {
        if (suggestedTop3.length >= remainingSlots) break;
        const title =
          typeof item === 'string'
            ? item.trim()
            : item && typeof item === 'object' && typeof (item as { title?: unknown }).title === 'string'
              ? (item as { title: string }).title.trim()
              : '';
        if (!title) continue;
        if (existingTop3.some((t) => t.title.trim().toLowerCase() === title.toLowerCase())) continue;
        const matched = candidateTasks.find(
          (t) =>
            t.title.trim().toLowerCase() === title.toLowerCase() ||
            t.title.trim().toLowerCase().includes(title.toLowerCase()),
        );
        suggestedTop3.push({ title: matched?.title ?? title.slice(0, 120), taskId: matched?.id ?? null });
      }
      brief = {
        date,
        headline,
        advice,
        suggestedTop3,
        source: 'ai',
        generatedAt: new Date().toISOString(),
      };
    }
  }

  const finalBrief = brief ?? buildFallbackBrief();

  // Only persist AI-generated briefs so transient Gemini outages never lock in heuristic output all day
  if (finalBrief.source === 'ai') {
    const now = new Date();
    await db
      .insert(dailyLogs)
      .values({
        userId: params.userId,
        date,
        morningBriefJson: finalBrief,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [dailyLogs.userId, dailyLogs.date],
        set: {
          morningBriefJson: finalBrief,
          updatedAt: now,
        },
      });
  }

  return finalBrief;
}

/**
 * Generates a concise 2–3 sentence Weekly Reset synthesis for the Sunday/Monday modal.
 */
export async function generateWeeklyResetSummary(input: {
  weekKey: string;
  habitCompletionPct: number;
  deepWorkHours: number;
  tasksCompleted: number;
  stuckCount: number;
  workoutsCompleted: number;
  prsHit: number;
  dropoffHabits: string[];
  wins: string[];
  blockers: string[];
}): Promise<string> {
  const fallbackParts: string[] = [
    `${input.weekKey}: ${input.habitCompletionPct}% habits, ${input.deepWorkHours}h deep work, ${input.tasksCompleted} tasks completed${input.workoutsCompleted > 0 ? `, and ${input.workoutsCompleted} workout${input.workoutsCompleted === 1 ? '' : 's'}${input.prsHit > 0 ? ` (${input.prsHit} PR${input.prsHit === 1 ? '' : 's'})` : ''}` : ''}.`,
  ];
  if (input.dropoffHabits.length > 0) {
    fallbackParts.push(`Lowest habit traction: ${input.dropoffHabits.slice(0, 2).join(', ')}.`);
  }
  if (input.stuckCount > 0) {
    fallbackParts.push(
      `${input.stuckCount} task${input.stuckCount === 1 ? '' : 's'} rolled over 3+ times — prune or shrink before arming next week.`,
    );
  }
  const fallback = fallbackParts.join(' ');

  if (!isGeminiConfigured()) return fallback;

  const sys =
    'You are Daily OS Coach writing a calm, sharp, anti-guilt 2-sentence Weekly Reset synthesis. No bullets, no markdown, no emojis.';
  const msg = [
    `Week ${input.weekKey} metrics:`,
    `- Habits: ${input.habitCompletionPct}% | Lowest habits: ${input.dropoffHabits.join(', ') || 'none'}`,
    `- Deep Work: ${input.deepWorkHours}h | Tasks Done: ${input.tasksCompleted} | Stuck (3+ rollovers): ${input.stuckCount}`,
    `- Workouts: ${input.workoutsCompleted} (${input.prsHit} PRs)`,
    `- Recent Wins: ${input.wins.slice(0, 3).join(' ; ') || 'none logged'}`,
    `- Recent Blockers: ${input.blockers.slice(0, 3).join(' ; ') || 'none logged'}`,
    `Write exactly 2 crisp sentences: (1) highlight what worked, (2) name the single highest-leverage adjustment for next week.`,
  ].join('\n');

  const raw = await runSingleShotTextPrompt(sys, msg, 180);
  return raw ? raw.replace(/\s+/g, ' ').trim().slice(0, 500) : fallback;
}
