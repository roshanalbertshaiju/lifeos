import { Type, type FunctionDeclaration } from '@google/genai';
import { and, asc, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import {
  addDays,
  computeNextRecurrenceDate,
  dailyLogs,
  exercises,
  getIsoWeekKey,
  getLogicalDate,
  getMonthKey,
  habitLogs,
  habits,
  libraryItems,
  projects,
  targets,
  tasks,
  vaultNotes,
  workouts,
  workoutSets,
  workoutTemplates,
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

async function resolveHabitForUser(
  userId: string,
  args: Record<string, unknown>,
): Promise<
  | { ok: true; habit: typeof habits.$inferSelect }
  | { ok: false; error: string; matches?: Array<{ id: string; name: string; groupName: string }> }
> {
  const db = getDb();
  const rawId = typeof args.habitId === 'string' ? args.habitId.trim() : '';
  if (rawId && UUID_RE.test(rawId)) {
    const [found] = await db
      .select()
      .from(habits)
      .where(and(eq(habits.id, rawId), eq(habits.userId, userId), eq(habits.active, true)));
    if (found) return { ok: true, habit: found };
  }

  const rawName =
    typeof args.habitName === 'string'
      ? args.habitName.trim()
      : typeof args.name === 'string'
        ? args.name.trim()
        : '';

  if (!rawName) {
    return { ok: false, error: 'Provide habitName or habitId to identify the habit.' };
  }

  const activeHabits = await db
    .select()
    .from(habits)
    .where(and(eq(habits.userId, userId), eq(habits.active, true)))
    .orderBy(asc(habits.position));

  const needle = rawName.toLowerCase();
  const exact = activeHabits.filter((h) => h.name.trim().toLowerCase() === needle);
  if (exact.length === 1) return { ok: true, habit: exact[0]! };

  const partial = activeHabits.filter((h) => h.name.toLowerCase().includes(needle));
  if (partial.length === 1) return { ok: true, habit: partial[0]! };
  if (partial.length > 1) {
    return {
      ok: false,
      error: `Multiple habits match "${rawName}". Clarify which one.`,
      matches: partial.slice(0, 5).map((h) => ({ id: h.id, name: h.name, groupName: h.groupName })),
    };
  }

  return {
    ok: false,
    error: `No active habit matched "${rawName}". Active habits: ${activeHabits.map((h) => h.name).join(', ') || 'none'}.`,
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
    const effectiveStatus =
      typeof patch.status === 'string' ? patch.status : current.status;
    const needsTop3Check =
      effectiveTop3 &&
      effectiveStatus !== 'dropped' &&
      Boolean(effectiveScheduled) &&
      (!current.isTop3 ||
        current.scheduledDate !== effectiveScheduled ||
        current.status === 'dropped');

    if (needsTop3Check && effectiveScheduled) {
      const existingTop3 = await db
        .select({ id: tasks.id, title: tasks.title })
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, params.userId),
            eq(tasks.scheduledDate, effectiveScheduled),
            eq(tasks.isTop3, true),
            ne(tasks.status, 'dropped'),
            ne(tasks.id, current.id),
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

  if (params.name === 'create_habit') {
    const name = typeof args.name === 'string' ? args.name.trim() : '';
    if (!name) {
      return {
        ok: false,
        mutatedTasks: false,
        summary: 'Habit name is required',
        result: { error: 'name is required.' },
      };
    }

    const groupName =
      typeof args.groupName === 'string' && args.groupName.trim().length > 0
        ? args.groupName.trim().slice(0, 60)
        : 'Daily';
    const type = args.type === 'numeric' ? 'numeric' : 'binary';
    const targetNum =
      typeof args.targetValue === 'number' && Number.isFinite(args.targetValue) && args.targetValue > 0
        ? Math.min(999999.99, args.targetValue)
        : 1;
    const unit = typeof args.unit === 'string' ? args.unit.trim().slice(0, 24) : '';

    const [maxPosRow] = await db
      .select({ maxPos: sql<number>`COALESCE(MAX(${habits.position}), 0)` })
      .from(habits)
      .where(eq(habits.userId, params.userId));
    const position = Number(maxPosRow?.maxPos ?? 0) + 1000;

    const [created] = await db
      .insert(habits)
      .values({
        userId: params.userId,
        name: name.slice(0, 120),
        groupName,
        type,
        targetValue: targetNum.toFixed(2),
        unit,
        scheduleDays: [1, 2, 3, 4, 5, 6, 7],
        autoSource: 'manual',
        position,
      })
      .returning();

    invalidateCoachContextCache(params.userId);
    return {
      ok: true,
      mutatedTasks: true,
      summary: `Added habit "${created!.name}" (${created!.groupName})`,
      result: {
        habit: {
          id: created!.id,
          name: created!.name,
          groupName: created!.groupName,
          type: created!.type,
          targetValue: Number(created!.targetValue ?? 1),
          unit: created!.unit,
        },
      },
    };
  }

  if (params.name === 'log_habit') {
    const resolved = await resolveHabitForUser(params.userId, args);
    if (!resolved.ok) {
      return {
        ok: false,
        mutatedTasks: false,
        summary: resolved.error,
        result: { error: resolved.error, ...(resolved.matches ? { matches: resolved.matches } : {}) },
      };
    }

    const habit = resolved.habit;
    const logDate = normalizeDateArg(args.date, today) || today;
    const targetNum = Number(habit.targetValue ?? 1);
    const completedArg = typeof args.completed === 'boolean' ? args.completed : undefined;
    const valueArg =
      typeof args.value === 'number' && Number.isFinite(args.value) && args.value >= 0
        ? Math.min(999999.99, args.value)
        : undefined;

    const nextValue =
      valueArg !== undefined ? valueArg : completedArg === false ? 0 : targetNum;
    const nextCompleted =
      completedArg !== undefined ? completedArg : nextValue >= targetNum;

    const now = new Date();
    const [saved] = await db
      .insert(habitLogs)
      .values({
        userId: params.userId,
        habitId: habit.id,
        date: logDate,
        value: nextValue.toFixed(2),
        targetSnapshot: targetNum.toFixed(2),
        completed: nextCompleted,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [habitLogs.habitId, habitLogs.date],
        set: {
          value: nextValue.toFixed(2),
          targetSnapshot: targetNum.toFixed(2),
          completed: nextCompleted,
          updatedAt: now,
        },
      })
      .returning();

    invalidateCoachContextCache(params.userId);
    const label =
      habit.type === 'numeric'
        ? `${habit.name}: ${Number(saved!.value)}/${targetNum}${habit.unit ?? ''}`
        : `${nextCompleted ? 'Checked off' : 'Unchecked'} "${habit.name}"`;

    return {
      ok: true,
      mutatedTasks: true,
      summary: label,
      result: {
        habitId: habit.id,
        habitName: habit.name,
        date: logDate,
        completed: saved!.completed,
        value: Number(saved!.value),
      },
    };
  }

  if (params.name === 'delete_habit') {
    const resolved = await resolveHabitForUser(params.userId, args);
    if (!resolved.ok) {
      return {
        ok: false,
        mutatedTasks: false,
        summary: resolved.error,
        result: { error: resolved.error, ...(resolved.matches ? { matches: resolved.matches } : {}) },
      };
    }

    const [archived] = await db
      .update(habits)
      .set({ active: false, updatedAt: new Date() })
      .where(and(eq(habits.id, resolved.habit.id), eq(habits.userId, params.userId)))
      .returning();

    invalidateCoachContextCache(params.userId);
    return {
      ok: true,
      mutatedTasks: true,
      summary: `Removed habit "${archived!.name}"`,
      result: { removedId: archived!.id, removedName: archived!.name },
    };
  }

  if (params.name === 'get_daily_os_details') {
    const rawSection = typeof args.section === 'string' ? args.section.trim().toLowerCase() : 'all';
    const weekFrom = addDays(today, -6);
    const weekKey = getIsoWeekKey(today);
    const monthKey = getMonthKey(today);
    const want = (s: string) => rawSection === 'all' || rawSection === s;

    const payload: Record<string, unknown> = { date: today, section: rawSection };

    if (want('workouts')) {
      const recentW = await db
        .select()
        .from(workouts)
        .where(and(eq(workouts.userId, params.userId), eq(workouts.status, 'completed')))
        .orderBy(desc(workouts.date), desc(workouts.startedAt))
        .limit(5);
      const wIds = recentW.map((w) => w.id);
      const [sets, templates, exs] = await Promise.all([
        wIds.length > 0
          ? db
              .select()
              .from(workoutSets)
              .where(and(eq(workoutSets.userId, params.userId), inArray(workoutSets.workoutId, wIds), eq(workoutSets.completed, true)))
          : Promise.resolve([]),
        db.select({ id: workoutTemplates.id, name: workoutTemplates.name }).from(workoutTemplates).where(eq(workoutTemplates.userId, params.userId)),
        db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(eq(exercises.userId, params.userId)),
      ]);
      const tplMap = new Map(templates.map((t) => [t.id, t.name]));
      const exMap = new Map(exs.map((e) => [e.id, e.name]));
      payload.workouts = recentW.map((w) => {
        const ws = sets.filter((s) => s.workoutId === w.id && s.tag !== 'warmup');
        return {
          date: w.date,
          template: w.templateId ? (tplMap.get(w.templateId) ?? 'Custom') : 'Custom',
          durationMins: w.durationMins,
          workingSets: ws.length,
          prs: ws.filter((s) => s.isPr).length,
          exercises: [...new Set(ws.map((s) => exMap.get(s.exerciseId) ?? 'Exercise'))].slice(0, 6),
        };
      });
    }

    if (want('vault')) {
      const notes = await db
        .select()
        .from(vaultNotes)
        .where(eq(vaultNotes.userId, params.userId))
        .orderBy(desc(vaultNotes.pinned), desc(vaultNotes.updatedAt))
        .limit(8);
      payload.vault = notes.map((n) => ({
        title: n.title,
        pinned: n.pinned,
        tags: n.tags,
        content: n.contentMd.trim().slice(0, 220),
      }));
    }

    if (want('library')) {
      const items = await db
        .select()
        .from(libraryItems)
        .where(and(eq(libraryItems.userId, params.userId), eq(libraryItems.status, 'reading')))
        .orderBy(desc(libraryItems.updatedAt))
        .limit(6);
      payload.reading = items.map((r) => ({
        title: r.title,
        author: r.author,
        progress: `${r.progressCurrent}${r.progressTotal ? `/${r.progressTotal}` : ''} ${r.progressUnit}`,
      }));
    }

    if (want('projects') || want('targets')) {
      const [projs, tgs] = await Promise.all([
        db
          .select()
          .from(projects)
          .where(and(eq(projects.userId, params.userId), ne(projects.status, 'done')))
          .orderBy(asc(projects.deadline))
          .limit(8),
        db
          .select()
          .from(targets)
          .where(and(eq(targets.userId, params.userId), inArray(targets.periodKey, [weekKey, monthKey]))),
      ]);
      payload.projects = projs.map((p) => ({
        title: p.title,
        category: p.category,
        status: p.status,
        deadline: p.deadline,
      }));
      payload.targets = tgs.map((t) => ({
        periodType: t.periodType,
        title: t.title,
        completed: t.completed,
      }));
    }

    if (want('scratchpad') || want('reflections')) {
      const logs = await db
        .select()
        .from(dailyLogs)
        .where(and(eq(dailyLogs.userId, params.userId), gte(dailyLogs.date, weekFrom), lte(dailyLogs.date, today)))
        .orderBy(desc(dailyLogs.date));
      const todayLog = logs.find((l) => l.date === today);
      if (want('scratchpad')) {
        payload.scratchpad = todayLog?.scratchpadMd?.trim().slice(0, 800) || '';
      }
      if (want('reflections')) {
        payload.reflections = logs
          .filter((l) => l.reflectionWin || l.reflectionBlocker || l.reflectionNext)
          .slice(0, 4)
          .map((l) => ({
            date: l.date,
            win: l.reflectionWin.slice(0, 140),
            blocker: l.reflectionBlocker.slice(0, 140),
            next: l.reflectionNext.slice(0, 140),
          }));
      }
    }

    return {
      ok: true,
      mutatedTasks: false,
      summary: `Loaded ${rawSection} details`,
      result: payload,
    };
  }

  if (params.name === 'create_target') {
    const title = typeof args.title === 'string' ? args.title.trim() : '';
    if (!title) {
      return {
        ok: false,
        mutatedTasks: false,
        summary: 'Target title is required',
        result: { error: 'title is required' },
      };
    }
    const rawPeriod = typeof args.periodType === 'string' ? args.periodType.trim().toLowerCase() : 'weekly';
    const periodType = rawPeriod === 'monthly' ? 'monthly' : 'weekly';
    const rawKey = typeof args.periodKey === 'string' ? args.periodKey.trim() : '';
    const periodKey =
      rawKey || (periodType === 'monthly' ? getMonthKey(today) : getIsoWeekKey(today));

    const [maxRow] = await db
      .select({ maxPos: sql<number>`COALESCE(MAX(${targets.position}), 0)` })
      .from(targets)
      .where(eq(targets.userId, params.userId));

    const [created] = await db
      .insert(targets)
      .values({
        userId: params.userId,
        title: title.slice(0, 200),
        periodType,
        periodKey,
        completed: false,
        position: Number(maxRow?.maxPos ?? 0) + 1000,
      })
      .returning();

    invalidateCoachContextCache(params.userId);
    return {
      ok: true,
      mutatedTasks: true,
      summary: `Added ${periodType} target "${created!.title}" (${periodKey})`,
      result: { target: created },
    };
  }

  if (params.name === 'seal_day_shutdown') {
    const targetDate = normalizeDateArg(args.date, today) ?? today;
    const now = new Date();
    const patch: Record<string, unknown> = {
      shutdownDone: true,
      updatedAt: now,
    };
    const win = typeof args.reflectionWin === 'string' ? args.reflectionWin.trim() : undefined;
    const blocker = typeof args.reflectionBlocker === 'string' ? args.reflectionBlocker.trim() : undefined;
    const nextMove = typeof args.reflectionNext === 'string' ? args.reflectionNext.trim() : undefined;
    if (win !== undefined) patch.reflectionWin = win;
    if (blocker !== undefined) patch.reflectionBlocker = blocker;
    if (nextMove !== undefined) patch.reflectionNext = nextMove;

    await db
      .insert(dailyLogs)
      .values({
        userId: params.userId,
        date: targetDate,
        reflectionWin: win ?? '',
        reflectionBlocker: blocker ?? '',
        reflectionNext: nextMove ?? '',
        shutdownDone: true,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [dailyLogs.userId, dailyLogs.date],
        set: patch,
      });

    invalidateCoachContextCache(params.userId);
    return {
      ok: true,
      mutatedTasks: true,
      summary: `Sealed day ${targetDate}${win ? ` · Win logged` : ''}`,
      result: { ok: true, date: targetDate, shutdownDone: true },
    };
  }

  return {
    ok: false,
    mutatedTasks: false,
    summary: `Unknown tool: ${String(params.name)}`,
    result: { error: `Unknown tool: ${String(params.name)}` },
  };
}

// Compact Gemini Live API FunctionDeclarations (saves ~300 tokens/session)
export const LIVE_COACH_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'list_tasks',
    description: 'List or search Daily OS tasks.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING, description: 'todo|done|dropped|active|all' },
        scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD|today|tomorrow|backlog' },
        listName: { type: Type.STRING },
        search: { type: Type.STRING },
      },
    },
  },
  {
    name: 'create_task',
    description: 'Create a task in Daily OS (user confirms in popup).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        listName: { type: Type.STRING, description: 'Inbox|Work|Studies|Personal' },
        scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD|today|tomorrow|backlog' },
        dueDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        isTop3: { type: Type.BOOLEAN, description: 'Pin as Daily Top 3 (max 3/day)' },
        notesMd: { type: Type.STRING },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Modify a task by taskTitle or taskId (user confirms in popup).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING },
        taskTitle: { type: Type.STRING, description: 'Current title or partial match' },
        newTitle: { type: Type.STRING },
        status: { type: Type.STRING, description: 'todo|done|dropped' },
        scheduledDate: { type: Type.STRING, description: 'YYYY-MM-DD|today|tomorrow|backlog' },
        dueDate: { type: Type.STRING, description: 'YYYY-MM-DD|none' },
        isTop3: { type: Type.BOOLEAN },
        listName: { type: Type.STRING },
        notesMd: { type: Type.STRING },
      },
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a task by taskTitle or taskId (user confirms in popup).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING },
        taskTitle: { type: Type.STRING },
      },
    },
  },
  {
    name: 'create_habit',
    description: 'Add a daily habit or supplement to Habit Stacks (user confirms in popup).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'e.g. Omega-3 2g, Magnesium' },
        groupName: { type: Type.STRING, description: 'Supplements|Morning|Core|Daily' },
        type: { type: Type.STRING, description: 'binary|numeric' },
        targetValue: { type: Type.NUMBER },
        unit: { type: Type.STRING },
      },
      required: ['name'],
    },
  },
  {
    name: 'log_habit',
    description: 'Check off, uncheck, or log progress for a habit or supplement (user confirms in popup).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        habitName: { type: Type.STRING, description: 'Habit or supplement name' },
        completed: { type: Type.BOOLEAN, description: 'true to check off, false to uncheck' },
        value: { type: Type.NUMBER, description: 'Numeric value if counter habit' },
        date: { type: Type.STRING, description: 'YYYY-MM-DD|today' },
      },
      required: ['habitName'],
    },
  },
  {
    name: 'delete_habit',
    description: 'Remove/archive a habit or supplement from Habit Stacks (user confirms in popup).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        habitName: { type: Type.STRING },
      },
      required: ['habitName'],
    },
  },
  {
    name: 'create_target',
    description: 'Add a weekly or monthly target (user confirms in popup).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear target outcome' },
        periodType: { type: Type.STRING, description: 'weekly|monthly' },
        periodKey: { type: Type.STRING, description: 'Optional ISO week (YYYY-Www) or month (YYYY-MM)' },
      },
      required: ['title'],
    },
  },
  {
    name: 'seal_day_shutdown',
    description: 'Seal today’s evening shutdown and save win/blocker/next-move reflection (user confirms in popup).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'YYYY-MM-DD|today' },
        reflectionWin: { type: Type.STRING, description: 'One win from today' },
        reflectionBlocker: { type: Type.STRING, description: 'Main blocker or friction today' },
        reflectionNext: { type: Type.STRING, description: 'First move for tomorrow morning' },
      },
    },
  },
  {
    name: 'get_daily_os_details',
    description: 'Fetch detailed workouts, vault notes, reading progress, projects, targets, scratchpad, or reflections on demand.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        section: {
          type: Type.STRING,
          description: 'workouts|vault|library|projects|targets|scratchpad|reflections|all',
        },
      },
      required: ['section'],
    },
  },
  {
    name: 'end_call',
    description: 'Cut/end the live voice call when the user asks to hang up or disconnect.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING },
      },
    },
  },
];

// Compact Interactions API Tool Declarations (used in text Coach chat)
export const INTERACTIONS_TASK_TOOLS = [
  {
    type: 'function' as const,
    name: 'list_tasks',
    description: 'List or search Daily OS tasks.',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'todo|done|dropped|active|all' },
        scheduledDate: { type: 'string', description: 'YYYY-MM-DD|today|tomorrow|backlog' },
        listName: { type: 'string' },
        search: { type: 'string' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'create_task',
    description: 'Create a new task in Daily OS.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        listName: { type: 'string', description: 'Inbox|Work|Studies|Personal' },
        scheduledDate: { type: 'string', description: 'YYYY-MM-DD|today|tomorrow|backlog' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD' },
        isTop3: { type: 'boolean' },
        notesMd: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'update_task',
    description: 'Modify a task by taskTitle or taskId.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        taskTitle: { type: 'string' },
        newTitle: { type: 'string' },
        status: { type: 'string', enum: ['todo', 'done', 'dropped'] },
        scheduledDate: { type: 'string', description: 'YYYY-MM-DD|today|tomorrow|backlog' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD|none' },
        isTop3: { type: 'boolean' },
        listName: { type: 'string' },
        notesMd: { type: 'string' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'delete_task',
    description: 'Delete a task by taskTitle or taskId.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        taskTitle: { type: 'string' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'create_habit',
    description: 'Add a habit or supplement to Habit Stacks.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        groupName: { type: 'string', description: 'Supplements|Morning|Core|Daily' },
        type: { type: 'string', enum: ['binary', 'numeric'] },
        targetValue: { type: 'number' },
        unit: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    type: 'function' as const,
    name: 'log_habit',
    description: 'Check off, uncheck, or log value for a habit or supplement.',
    parameters: {
      type: 'object',
      properties: {
        habitName: { type: 'string' },
        completed: { type: 'boolean' },
        value: { type: 'number' },
        date: { type: 'string', description: 'YYYY-MM-DD|today' },
      },
      required: ['habitName'],
    },
  },
  {
    type: 'function' as const,
    name: 'delete_habit',
    description: 'Remove/archive a habit or supplement from Habit Stacks.',
    parameters: {
      type: 'object',
      properties: {
        habitName: { type: 'string' },
      },
      required: ['habitName'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_target',
    description: 'Add a weekly or monthly target.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        periodType: { type: 'string', enum: ['weekly', 'monthly'] },
        periodKey: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function' as const,
    name: 'seal_day_shutdown',
    description: 'Seal today’s evening shutdown with optional reflection notes.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD|today' },
        reflectionWin: { type: 'string' },
        reflectionBlocker: { type: 'string' },
        reflectionNext: { type: 'string' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'get_daily_os_details',
    description: 'Fetch detailed workouts, vault notes, reading, projects, targets, scratchpad, or reflections on demand.',
    parameters: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          enum: ['workouts', 'vault', 'library', 'projects', 'targets', 'scratchpad', 'reflections', 'all'],
        },
      },
      required: ['section'],
    },
  },
];
