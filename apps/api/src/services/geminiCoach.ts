import { GoogleGenAI } from '@google/genai';
import type { CoachMessageInput } from '@daily-os/shared';
import { buildDailyOsCoachContext, type CoachContextSummary } from './coachContext.js';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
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
  mode: 'interactions' | 'unconfigured';
  suggestedPrompts: string[];
}

export interface CoachChatResult {
  reply: string;
  model: string;
  mode: 'interactions';
  interactionId: string | null;
  contextDate: string;
  contextSummary: CoachContextSummary;
  suggestedFollowUps: string[];
}

export interface CoachModelCallParams {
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
}

type CoachModelRunner = (params: CoachModelCallParams) => Promise<CoachModelCallOutput>;

let customTestRunner: CoachModelRunner | null = null;
let cachedClient: GoogleGenAI | null = null;
let cachedClientKey: string | null = null;

export function setCoachModelRunnerForTesting(runner: CoachModelRunner | null): void {
  customTestRunner = runner;
}

export function getGeminiApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim();
  return raw && raw.length > 0 ? raw : null;
}

export function getGeminiModel(): string {
  const raw = process.env.GEMINI_MODEL?.trim();
  return raw && raw.length > 0 ? raw : DEFAULT_GEMINI_MODEL;
}

export function isGeminiConfigured(): boolean {
  return Boolean(customTestRunner || getGeminiApiKey());
}

export function getCoachStatus(): CoachStatusDto {
  const configured = isGeminiConfigured();
  return {
    configured,
    model: getGeminiModel(),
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
  const recent = history.slice(-10);
  const transcript = recent
    .map((m) => `${m.role === 'user' ? 'User' : 'Coach'}: ${m.content}`)
    .join('\n\n');
  return `Previous conversation context:\n${transcript}\n\nLatest message from user:\n${message}`;
}

async function defaultModelRunner(params: CoachModelCallParams): Promise<CoachModelCallOutput> {
  const ai = getGenAiClient();

  const candidateModels = [
    params.model,
    ...FALLBACK_GEMINI_MODELS.filter((m) => m !== params.model),
  ];

  const callInteractions = async (modelName: string, usePreviousId: boolean) => {
    const input = usePreviousId
      ? params.message
      : buildInputWithFallbackHistory(params.message, params.history);

    const interaction = await ai.interactions.create({
      model: modelName,
      input,
      system_instruction: params.systemInstruction,
      previous_interaction_id: usePreviousId ? (params.previousInteractionId ?? undefined) : undefined,
      generation_config: {
        thinking_level: 'low',
        max_output_tokens: 1400,
      },
    });

    const text = interaction.output_text?.trim() || '';
    if (!text) {
      throw new CoachServiceError('Gemini returned an empty response. Please try again.', 502);
    }

    return {
      text,
      interactionId: interaction.id ?? null,
      model: modelName,
    };
  };

  let lastErr: unknown;
  for (let i = 0; i < candidateModels.length; i++) {
    const modelName = candidateModels[i]!;
    const canUsePrevId = Boolean(params.previousInteractionId && i === 0);

    try {
      if (canUsePrevId) {
        try {
          return await callInteractions(modelName, true);
        } catch (err) {
          const status = (err as { status?: number })?.status;
          if (status === 400 || status === 404) {
            return await callInteractions(modelName, false);
          }
          throw err;
        }
      }
      return await callInteractions(modelName, false);
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransientDemand = status === 503 || status === 429 || msg.includes('503') || msg.includes('high demand');
      if (isTransientDemand && i < candidateModels.length - 1) {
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
      model,
      systemInstruction: context.systemPrompt,
      message: params.message,
      history: params.history ?? [],
      previousInteractionId: params.previousInteractionId ?? null,
    });

    return {
      reply: result.text,
      model: result.model ?? model,
      mode: 'interactions',
      interactionId: result.interactionId,
      contextDate: context.date,
      contextSummary: context.summary,
      suggestedFollowUps: buildSuggestedFollowUps(context.summary),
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
