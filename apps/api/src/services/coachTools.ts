import { Type, type FunctionDeclaration } from '@google/genai';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import {
  addDays,
  computeNextRecurrenceDate,
  getLogicalDate,
  tasks,
  type CoachTaskToolName,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { getOrCreateSettings } from '../routes/settings.js';
import { invalidateCoachContextCache } from './coachContext.js';

export interface CoachActionRecord {
  tool: CoachTaskToolName;
  ok: boolean;
  summary: string;
}

export interface CoachToolExecutionResult {
  ok: boolean;
  mutatedTasks: boolean;
  summary: string;
  result: Record<string, unknown>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeDateArg(raw: unknown, baseDate: string): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim().toLowerCase();
  if (!clean || clean === 'none' || clean === 'null' || clean === 'backlog' || clean === 'unscheduled') {
    return null;
  }
  if (clean === 'today') return baseDate;
  if (clean === 'tomorrow') return addDays(baseDate, 1);
  if (clean === 'yesterday') return addDays(baseDate, -1);
  if (ISO_DATE_RE.test(clean)) return clean;
  return undefined;
}

function summarizeTask(t: typeof tasks.$inferSelect) {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    listName: t.listName,
    scheduledDate: t.scheduledDate,
    dueDate: t.dueDate,
    isTop3: t.isTop3,
    rolloverCount: t.rolloverCount,
    recurrenceRule: t.recurrenceRule,
    notesMd: t.notesMd,
  };
}

async function resolveTaskForUser(
  userId: string,
  args: Record<string, unknown>,
): Promise<
  | { ok: true; task: typeof tasks.$inferSelect }
  | { ok: false; error: string; matches?: Array<{ id: string; title: string; status: string; scheduledDate: string | null }> }
> {
  const db = getDb();
  const rawId = typeof args.taskId === 'string' ? args.taskId.trim() : '';
  if (rawId && UUID_RE.test(rawId)) {
    const [found] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, rawId), eq(tasks.userId, userId)));
    if (found) return { ok: true, task: found };
  }

  const rawTitle =
    typeof args.taskTitle === 'string'
      ? args.taskTitle.trim()
      : typeof args.titleQuery === 'string'
        ? args.titleQuery.trim()
        : '';

  if (!rawTitle) {
    return {
      ok: false,
      error: rawId
        ? `No task found with id "${rawId}". Provide a valid taskId or taskTitle.`
        : 'Provide either taskId or taskTitle to identify which task to modify.',
    };
  }

  const allUserTasks = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, userId), ne(tasks.status, 'dropped')))
    .orderBy(asc(tasks.position), asc(tasks.createdAt));

  const needle = rawTitle.toLowerCase();

  // 1. Exact case-insensitive match
  const exact = allUserTasks.filter((t) => t.title.trim().toLowerCase() === needle);
  if (exact.length === 1) return { ok: true, task: exact[0]! };
  if (exact.length > 1) {
    const openExact = exact.filter((t) => t.status === 'todo');
    if (openExact.length === 1) return { ok: true, task: openExact[0]! };
  }

  // 2. Substring match
  const partial = allUserTasks.filter((t) => t.title.toLowerCase().includes(needle));
  if (partial.length === 1) return { ok: true, task: partial[0]! };
  if (partial.length > 1) {
    const openPartial = partial.filter((t) => t.status === 'todo');
    if (openPartial.length === 1) return { ok: true, task: openPartial[0]! };
    return {
      ok: false,
      error: `Multiple tasks match "${rawTitle}". Clarify which one or pass an exact taskId.`,
      matches: partial.slice(0, 5).map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        scheduledDate: t.scheduledDate,
      })),
    };
  }

  return {
    ok: false,
    error: `No active task matched "${rawTitle}". Call list_tasks to inspect current tasks.`,
  };
}

export async function executeCoachTaskTool(params: {
  userId: string;
  name: CoachTaskToolName;
  args?: Record<string, unknown>;
  date?: string;
}): Promise<CoachToolExecutionResult> {
  const db = getDb();
  const settings = await getOrCreateSettings(params.userId);
  const today = params.date || getLogicalDate(new Date(), settings.dayResetHour);
  const args = params.args ?? {};

  if (params.name === 'list_tasks') {
    const statusFilter = typeof args.status === 'string' ? args.status.trim().toLowerCase() : 'active';
    const listFilter = typeof args.listName === 'string' ? args.listName.trim().toLowerCase() : '';
    const searchFilter = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
    const dateFilter = normalizeDateArg(args.scheduledDate, today);

    const conditions = [eq(tasks.userId, params.userId)];
    if (statusFilter === 'todo' || statusFilter === 'done' || statusFilter === 'dropped') {
      conditions.push(eq(tasks.status, statusFilter));
    } else if (statusFilter !== 'all') {
      conditions.push(ne(tasks.status, 'dropped'));
    }

    const rows = await db
      .select()
      .from(tasks)
      .where(and(...conditions))
      .orderBy(asc(tasks.position), asc(tasks.createdAt));

    const filtered = rows.filter((t) => {
      if (listFilter && t.listName.toLowerCase() !== listFilter) return false;
      if (searchFilter && !t.title.toLowerCase().includes(searchFilter)) return false;
      if (dateFilter !== undefined && t.scheduledDate !== dateFilter) return false;
      return true;
    });

    const out = filtered.slice(0, 40).map(summarizeTask);
    return {
      ok: true,
      mutatedTasks: false,
      summary: `Checked ${out.length} task${out.length === 1 ? '' : 's'}`,
      result: {
        today,
        count: out.length,
        tasks: out,
      },
    };
  }

  if (params.name === 'create_task') {
    const title = typeof args.title === 'string' ? args.title.trim() : '';
    if (!title) {
      return {
        ok: false,
        mutatedTasks: false,
        summary: 'Task title is required',
        result: { error: 'title is required and must be non-empty.' },
      };
    }

    const listName =
      typeof args.listName === 'string' && args.listName.trim().length > 0
        ? args.listName.trim().slice(0, 60)
        : 'Inbox';
    const isTop3 = Boolean(args.isTop3);
    const parsedScheduled = normalizeDateArg(args.scheduledDate, today);
    const scheduledDate =
      parsedScheduled !== undefined ? parsedScheduled : isTop3 ? today : today;
    const dueDate = normalizeDateArg(args.dueDate, today) ?? null;
    const notesMd = typeof args.notesMd === 'string' ? args.notesMd : '';
    const recurrenceRule =
      typeof args.recurrenceRule === 'string' && args.recurrenceRule.trim().length > 0
        ? args.recurrenceRule.trim().slice(0, 120)
        : null;

    if (isTop3 && scheduledDate) {
      const existingTop3 = await db
        .select({ id: tasks.id, title: tasks.title })
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, params.userId),
            eq(tasks.scheduledDate, scheduledDate),
            eq(tasks.isTop3, true),
          ),
        );
      if (existingTop3.length >= 3) {
        return {
          ok: false,
          mutatedTasks: false,
          summary: 'Daily Top 3 is already full (3/3)',
          result: {
            error: `Daily Top 3 for ${scheduledDate} already has 3 tasks. Unpin one first or add it as a regular task.`,
            currentTop3: existingTop3,
          },
        };
      }
    }

    const [maxPosRow] = await db
      .select({ maxPos: sql<number>`COALESCE(MAX(${tasks.position}), 0)` })
      .from(tasks)
      .where(eq(tasks.userId, params.userId));
    const maxPos = Number(maxPosRow?.maxPos ?? 0);

    const [created] = await db
      .insert(tasks)
      .values({
        userId: params.userId,
        title: title.slice(0, 240),
        listName,
        scheduledDate,
        dueDate,
        isTop3,
        recurrenceRule,
        notesMd,
        position: maxPos + 1000,
      })
      .returning();

    invalidateCoachContextCache(params.userId);
    const detailBits = [
      created!.isTop3 ? 'Top 3' : null,
      created!.scheduledDate === today ? 'Today' : created!.scheduledDate || 'Backlog',
    ].filter(Boolean);

    return {
      ok: true,
      mutatedTasks: true,
      summary: `Added "${created!.title}" (${detailBits.join(' · ')})`,
      result: { task: summarizeTask(created!) },
    };
  }

  if (params.name === 'update_task') {
    const resolved = await resolveTaskForUser(params.userId, args);
    if (!resolved.ok) {
      return {
        ok: false,
        mutatedTasks: false,
        summary: resolved.error,
        result: { error: resolved.error, ...(resolved.matches ? { matches: resolved.matches } : {}) },
      };
    }

    const current = resolved.task;
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    const changeNotes: string[] = [];

    if (typeof args.newTitle === 'string' && args.newTitle.trim().length > 0) {
      patch.title = args.newTitle.trim().slice(0, 240);
      changeNotes.push(`renamed to "${patch.title}"`);
    } else if (
      typeof args.title === 'string' &&
      args.title.trim().length > 0 &&
      typeof args.taskId === 'string' &&
      args.title.trim() !== current.title
    ) {
      patch.title = args.title.trim().slice(0, 240);
      changeNotes.push(`renamed to "${patch.title}"`);
    }

    if (typeof args.listName === 'string' && args.listName.trim().length > 0) {
      patch.listName = args.listName.trim().slice(0, 60);
      changeNotes.push(`moved to #${patch.listName}`);
    }

    const nextScheduled = normalizeDateArg(args.scheduledDate, today);
    if (nextScheduled !== undefined) {
      patch.scheduledDate = nextScheduled;
      changeNotes.push(
        nextScheduled === null
          ? 'moved to backlog'
          : nextScheduled === today
            ? 'scheduled for today'
            : `rescheduled to ${nextScheduled}`,
      );
    }

    const nextDue = normalizeDateArg(args.dueDate, today);
    if (nextDue !== undefined) {
      patch.dueDate = nextDue;
      changeNotes.push(nextDue === null ? 'cleared due date' : `due ${nextDue}`);
    }

    if (typeof args.notesMd === 'string') {
      patch.notesMd = args.notesMd;
      changeNotes.push('updated notes');
    }

    if (typeof args.isTop3 === 'boolean') {
      patch.isTop3 = args.isTop3;
      changeNotes.push(args.isTop3 ? 'pinned to Top 3' : 'unpinned from Top 3');
    }

    if (args.status === 'todo' || args.status === 'done' || args.status === 'dropped') {
      patch.status = args.status;
      if (args.status === 'done' && current.status !== 'done') {
        patch.completedAt = new Date();
        changeNotes.push('marked done');
      } else if (args.status !== 'done') {
        patch.completedAt = null;
        changeNotes.push(args.status === 'todo' ? 'reopened' : 'dropped');
      }
    }

    const effectiveScheduled =
      patch.scheduledDate !== undefined
        ? (patch.scheduledDate as string | null)
        : current.scheduledDate;
    const effectiveTop3 =
      typeof patch.isTop3 === 'boolean' ? patch.isTop3 : current.isTop3;

    if (effectiveTop3 && !current.isTop3 && effectiveScheduled) {
      const existingTop3 = await db
        .select({ id: tasks.id, title: tasks.title })
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, params.userId),
            eq(tasks.scheduledDate, effectiveScheduled),
            eq(tasks.isTop3, true),
          ),
        );
      if (existingTop3.length >= 3) {
        return {
          ok: false,
          mutatedTasks: false,
          summary: 'Daily Top 3 is already full (3/3)',
          result: {
            error: `Daily Top 3 for ${effectiveScheduled} is capped at 3 tasks. Unpin one first.`,
            currentTop3: existingTop3,
          },
        };
      }
    }

    if (changeNotes.length === 0) {
      return {
        ok: true,
        mutatedTasks: false,
        summary: `No changes needed for "${current.title}"`,
        result: { task: summarizeTask(current) },
      };
    }

    const [updated] = await db
      .update(tasks)
      .set(patch)
      .where(and(eq(tasks.id, current.id), eq(tasks.userId, params.userId)))
      .returning();

    let spawnedTask = null;
    const completingNow = patch.status === 'done' && current.status !== 'done';
    if (completingNow && updated?.recurrenceRule) {
      const baseDate = updated.scheduledDate || today;
      const nextDate = computeNextRecurrenceDate(updated.recurrenceRule, baseDate, today);
      if (nextDate) {
        const [createdNext] = await db
          .insert(tasks)
          .values({
            userId: params.userId,
            title: updated.title,
            listName: updated.listName,
            projectId: updated.projectId,
            parentId: updated.parentId,
            scheduledDate: nextDate,
            dueDate: null,
            isTop3: false,
            recurrenceRule: updated.recurrenceRule,
            notesMd: updated.notesMd,
            position: updated.position + 50,
          })
          .returning();
        spawnedTask = createdNext ? summarizeTask(createdNext) : null;
      }
    }

    invalidateCoachContextCache(params.userId);
    return {
      ok: true,
      mutatedTasks: true,
      summary: `${updated!.title}: ${changeNotes.join(', ')}`,
      result: {
        task: summarizeTask(updated!),
        ...(spawnedTask ? { spawnedNextOccurrence: spawnedTask } : {}),
      },
    };
  }

  if (params.name === 'delete_task') {
    const resolved = await resolveTaskForUser(params.userId, args);
    if (!resolved.ok) {
      return {
        ok: false,
        mutatedTasks: false,
        summary: resolved.error,
        result: { error: resolved.error, ...(resolved.matches ? { matches: resolved.matches } : {}) },
      };
    }

    const [deleted] = await db
      .delete(tasks)
      .where(and(eq(tasks.id, resolved.task.id), eq(tasks.userId, params.userId)))
      .returning();

    invalidateCoachContextCache(params.userId);
    return {
      ok: true,
      mutatedTasks: true,
      summary: `Deleted "${deleted!.title}"`,
      result: { deletedId: deleted!.id, deletedTitle: deleted!.title },
    };
  }

  return {
    ok: false,
    mutatedTasks: false,
    summary: `Unknown tool: ${String(params.name)}`,
    result: { error: `Unknown tool: ${String(params.name)}` },
  };
}

// Gemini Live API FunctionDeclarations (used in liveConnectConstraints.config.tools)
export const LIVE_COACH_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'list_tasks',
    description:
      'List the user’s Daily OS tasks. Use when you need to look up a task ID, search backlog tasks, or verify current Top 3 tasks.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: {
          type: Type.STRING,
          description: 'Filter by status: "todo", "done", "dropped", "active" (default, excludes dropped), or "all".',
        },
        scheduledDate: {
          type: Type.STRING,
          description: 'Optional YYYY-MM-DD date, "today", "tomorrow", or "backlog" for unscheduled tasks.',
        },
        listName: {
          type: Type.STRING,
          description: 'Optional list name filter (e.g. Inbox, Work, Studies, Personal).',
        },
        search: {
          type: Type.STRING,
          description: 'Optional case-insensitive substring to search in task titles.',
        },
      },
    },
  },
  {
    name: 'create_task',
    description:
      'Create a new task in Daily OS on the user’s behalf. Defaults to today unless scheduledDate is specified.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Clear, concise task title.',
        },
        listName: {
          type: Type.STRING,
          description: 'Task list name (e.g. Inbox, Work, Studies, Personal). Defaults to Inbox.',
        },
        scheduledDate: {
          type: Type.STRING,
          description: 'YYYY-MM-DD date, "today", "tomorrow", or "backlog" (unscheduled). Defaults to today.',
        },
        dueDate: {
          type: Type.STRING,
          description: 'Optional hard deadline in YYYY-MM-DD format.',
        },
        isTop3: {
          type: Type.BOOLEAN,
          description: 'Set true to pin as one of the Daily Top 3 priorities (max 3 per day).',
        },
        notesMd: {
          type: Type.STRING,
          description: 'Optional markdown notes for the task.',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description:
      'Modify an existing task in Daily OS: mark done/todo/dropped, rename it, reschedule it to another date or backlog, pin/unpin Daily Top 3, change list, or edit notes.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: {
          type: Type.STRING,
          description: 'Exact UUID of the task if known from the snapshot or list_tasks.',
        },
        taskTitle: {
          type: Type.STRING,
          description: 'Current task title (or partial title) if taskId is not provided.',
        },
        newTitle: {
          type: Type.STRING,
          description: 'New title if renaming the task.',
        },
        status: {
          type: Type.STRING,
          description: 'New status: "todo", "done", or "dropped".',
        },
        scheduledDate: {
          type: Type.STRING,
          description: 'New scheduled date (YYYY-MM-DD, "today", "tomorrow", or "backlog" to unschedule).',
        },
        dueDate: {
          type: Type.STRING,
          description: 'New due date (YYYY-MM-DD or "none" to clear).',
        },
        isTop3: {
          type: Type.BOOLEAN,
          description: 'Pin (true) or unpin (false) from Daily Top 3.',
        },
        listName: {
          type: Type.STRING,
          description: 'Move to another list (e.g. Work, Personal, Studies, Inbox).',
        },
        notesMd: {
          type: Type.STRING,
          description: 'Replace task notes.',
        },
      },
    },
  },
  {
    name: 'delete_task',
    description:
      'Permanently delete a task when the user explicitly asks to delete or remove it.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: {
          type: Type.STRING,
          description: 'Exact UUID of the task if known.',
        },
        taskTitle: {
          type: Type.STRING,
          description: 'Task title (or partial title) if taskId is not provided.',
        },
      },
    },
  },
  {
    name: 'end_call',
    description:
      'End and disconnect the live voice call immediately when the user asks to cut the call, hang up, end the call, stop talking, or says goodbye to close the session.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description: 'Short reason for ending the call (e.g. "User requested to cut the call").',
        },
      },
    },
  },
];

// Interactions API Tool Declarations (used in text Coach chat)
export const INTERACTIONS_TASK_TOOLS = [
  {
    type: 'function' as const,
    name: 'list_tasks',
    description:
      'List the user’s Daily OS tasks to inspect IDs, backlog items, or current Top 3 priorities.',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: '"todo", "done", "dropped", "active" (default), or "all".',
        },
        scheduledDate: {
          type: 'string',
          description: 'YYYY-MM-DD, "today", "tomorrow", or "backlog".',
        },
        listName: { type: 'string', description: 'Optional list name filter.' },
        search: { type: 'string', description: 'Optional title substring filter.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'create_task',
    description:
      'Create a new task in Daily OS on the user’s behalf.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Clear task title.' },
        listName: { type: 'string', description: 'List name (Inbox, Work, Studies, Personal).' },
        scheduledDate: {
          type: 'string',
          description: 'YYYY-MM-DD, "today", "tomorrow", or "backlog". Defaults to today.',
        },
        dueDate: { type: 'string', description: 'Optional YYYY-MM-DD due date.' },
        isTop3: { type: 'boolean', description: 'Pin as a Daily Top 3 priority (max 3/day).' },
        notesMd: { type: 'string', description: 'Optional markdown notes.' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'update_task',
    description:
      'Modify an existing task in Daily OS (mark done/todo/dropped, rename, reschedule, pin/unpin Top 3, change list, or update notes).',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task UUID if known.' },
        taskTitle: { type: 'string', description: 'Task title or substring if taskId not known.' },
        newTitle: { type: 'string', description: 'New title if renaming.' },
        status: { type: 'string', enum: ['todo', 'done', 'dropped'] },
        scheduledDate: {
          type: 'string',
          description: 'YYYY-MM-DD, "today", "tomorrow", or "backlog".',
        },
        dueDate: { type: 'string', description: 'YYYY-MM-DD or "none".' },
        isTop3: { type: 'boolean', description: 'Pin or unpin Daily Top 3.' },
        listName: { type: 'string', description: 'New list name.' },
        notesMd: { type: 'string', description: 'Updated markdown notes.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'delete_task',
    description: 'Permanently delete a task when explicitly requested by the user.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task UUID if known.' },
        taskTitle: { type: 'string', description: 'Task title or substring if taskId not known.' },
      },
    },
  },
];
