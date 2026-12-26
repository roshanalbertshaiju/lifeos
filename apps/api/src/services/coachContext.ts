import { sql } from 'drizzle-orm';
import {
  addDays,
  calculateSleepMinutes,
  diffDays,
  getIsoWeekday,
  getIsoWeekKey,
  getLogicalDate,
  getMonthKey,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import { getOrCreateSettings } from '../routes/settings.js';

export interface CoachContextSummary {
  top3Total: number;
  top3Done: number;
  habitsScheduled: number;
  habitsDone: number;
  todayFocusMins: number;
  sleepHours: number | null;
  recentWorkouts: number;
  pinnedNotes: number;
}

export interface BuiltCoachContext {
  date: string;
  systemPrompt: string;
  summary: CoachContextSummary;
}

interface SnapshotDailyLog {
  date: string;
  sleepStart: string | null;
  sleepEnd: string | null;
  sleepQuality: number | null;
  phoneMinsManual: number | null;
  energyScore: number | null;
  bodyweightKg: string | number | null;
  scratchpadMd: string;
  reflectionWin: string;
  reflectionBlocker: string;
  reflectionNext: string;
  shutdownDone: boolean;
}

interface SnapshotHabit {
  id: string;
  name: string;
  groupName: string;
  type: string;
  targetValue: string | number | null;
  unit: string | null;
  scheduleDays: number[];
}

interface SnapshotHabitLog {
  habitId: string;
  date: string;
  value: string | number | null;
  completed: boolean;
}

interface SnapshotTask {
  id: string;
  title: string;
  listName: string;
  projectId: string | null;
  scheduledDate: string | null;
  dueDate: string | null;
  isTop3: boolean;
  rolloverCount: number;
  status: string;
}

interface SnapshotProject {
  id: string;
  title: string;
  category: string;
  status: string;
  deadline: string | null;
}

interface SnapshotTarget {
  title: string;
  periodType: string;
  completed: boolean;
}

interface SnapshotFocus {
  startedAt: string;
  durationMins: number;
}

interface SnapshotWorkout {
  id: string;
  date: string;
  durationMins: number | null;
  templateName: string | null;
  workingSets: number;
  prCount: number;
  exercises: string[];
}

interface SnapshotReadingItem {
  title: string;
  progressCurrent: number;
  progressTotal: number | null;
  progressUnit: string;
}

interface SnapshotVaultNote {
  title: string;
  contentMd: string;
  tags: string[];
  pinned: boolean;
}

interface CoachDbSnapshot {
  recentLogs: SnapshotDailyLog[];
  activeHabits: SnapshotHabit[];
  recentHabitLogs: SnapshotHabitLog[];
  allTasks: SnapshotTask[];
  activeProjects: SnapshotProject[];
  periodTargets: SnapshotTarget[];
  recentFocus: SnapshotFocus[];
  recentWorkouts: SnapshotWorkout[];
  readingItems: SnapshotReadingItem[];
  recentVault: SnapshotVaultNote[];
}

const CONTEXT_CACHE_TTL_MS = 30_000;
const contextCache = new Map<string, { value: BuiltCoachContext; expiresAt: number }>();
const inflightBuilds = new Map<string, Promise<BuiltCoachContext>>();

export function invalidateCoachContextCache(userId?: string): void {
  if (!userId) {
    contextCache.clear();
    inflightBuilds.clear();
    return;
  }
  const prefix = `${userId}:`;
  for (const key of contextCache.keys()) {
    if (key.startsWith(prefix)) contextCache.delete(key);
  }
  for (const key of inflightBuilds.keys()) {
    if (key.startsWith(prefix)) inflightBuilds.delete(key);
  }
}

export function warmDailyOsCoachContext(userId: string, requestedDate?: string): void {
  void buildDailyOsCoachContext(userId, requestedDate).catch(() => {
    // Best-effort pre-warm; ignore errors
  });
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trimEnd()}…`;
}

function extractFirstRow<T>(result: unknown): T | undefined {
  if (Array.isArray(result)) {
    return result[0] as T | undefined;
  }
  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as { rows?: unknown[] }).rows;
    if (Array.isArray(rows)) return rows[0] as T | undefined;
  }
  return undefined;
}

async function fetchCoachSnapshotSingleRoundtrip(params: {
  userId: string;
  date: string;
  weekFrom: string;
  tomorrowDate: string;
  weekKey: string;
  monthKey: string;
}): Promise<CoachDbSnapshot> {
  const db = getDb();
  const focusFromIso = `${params.weekFrom}T00:00:00.000Z`;
  const focusToIso = `${params.tomorrowDate}T04:00:00.000Z`;

  // Single SQL roundtrip aggregating all 13 slices (works identically on Supabase Postgres & PGlite)
  const rawResult = await db.execute(sql`
    WITH recent_w AS (
      SELECT w.id, w.date, w.duration_mins, w.started_at, wt.name AS template_name
      FROM workouts w
      LEFT JOIN workout_templates wt ON wt.id = w.template_id AND wt.user_id = ${params.userId}
      WHERE w.user_id = ${params.userId} AND w.status = 'completed'
      ORDER BY w.date DESC, w.started_at DESC
      LIMIT 5
    ),
    recent_w_agg AS (
      SELECT
        rw.id,
        rw.date,
        rw.duration_mins,
        rw.started_at,
        rw.template_name,
        COALESCE(COUNT(ws.id) FILTER (WHERE ws.completed = true AND ws.tag <> 'warmup'), 0)::int AS working_sets,
        COALESCE(COUNT(ws.id) FILTER (WHERE ws.completed = true AND ws.tag <> 'warmup' AND ws.is_pr = true), 0)::int AS pr_count,
        COALESCE(
          (
            SELECT json_agg(ex_name)
            FROM (
              SELECT DISTINCT e.name AS ex_name
              FROM workout_sets ws2
              JOIN exercises e ON e.id = ws2.exercise_id
              WHERE ws2.workout_id = rw.id
                AND ws2.user_id = ${params.userId}
                AND ws2.completed = true
                AND ws2.tag <> 'warmup'
              LIMIT 5
            ) ex_sub
          ),
          '[]'::json
        ) AS exercises
      FROM recent_w rw
      LEFT JOIN workout_sets ws ON ws.workout_id = rw.id AND ws.user_id = ${params.userId}
      GROUP BY rw.id, rw.date, rw.duration_mins, rw.started_at, rw.template_name
      ORDER BY rw.date DESC, rw.started_at DESC
    )
    SELECT json_build_object(
      'recentLogs', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            date::text AS "date",
            sleep_start AS "sleepStart",
            sleep_end AS "sleepEnd",
            sleep_quality AS "sleepQuality",
            phone_mins_manual AS "phoneMinsManual",
            energy_score AS "energyScore",
            bodyweight_kg AS "bodyweightKg",
            LEFT(scratchpad_md, 620) AS "scratchpadMd",
            LEFT(reflection_win, 120) AS "reflectionWin",
            LEFT(reflection_blocker, 120) AS "reflectionBlocker",
            LEFT(reflection_next, 120) AS "reflectionNext",
            shutdown_done AS "shutdownDone"
          FROM daily_logs
          WHERE user_id = ${params.userId} AND date >= ${params.weekFrom} AND date <= ${params.date}
          ORDER BY date DESC
        ) t
      ), '[]'::json),

      'activeHabits', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            id,
            name,
            group_name AS "groupName",
            type,
            target_value AS "targetValue",
            unit,
            schedule_days AS "scheduleDays"
          FROM habits
          WHERE user_id = ${params.userId} AND active = true
          ORDER BY position ASC
        ) t
      ), '[]'::json),

      'recentHabitLogs', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            habit_id AS "habitId",
            date::text AS "date",
            value,
            completed
          FROM habit_logs
          WHERE user_id = ${params.userId} AND date >= ${params.weekFrom} AND date <= ${params.date}
        ) t
      ), '[]'::json),

      'allTasks', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            id,
            title,
            list_name AS "listName",
            project_id AS "projectId",
            scheduled_date::text AS "scheduledDate",
            due_date::text AS "dueDate",
            is_top_3 AS "isTop3",
            rollover_count AS "rolloverCount",
            status
          FROM tasks
          WHERE user_id = ${params.userId} AND status <> 'dropped'
          ORDER BY position ASC, created_at ASC
        ) t
      ), '[]'::json),

      'activeProjects', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            id,
            title,
            category,
            status,
            deadline::text AS "deadline"
          FROM projects
          WHERE user_id = ${params.userId} AND status <> 'done'
          ORDER BY deadline ASC NULLS LAST
        ) t
      ), '[]'::json),

      'periodTargets', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            title,
            period_type AS "periodType",
            completed
          FROM targets
          WHERE user_id = ${params.userId} AND period_key IN (${params.weekKey}, ${params.monthKey})
          ORDER BY position ASC
        ) t
      ), '[]'::json),

      'recentFocus', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            started_at AS "startedAt",
            duration_mins AS "durationMins"
          FROM focus_sessions
          WHERE user_id = ${params.userId}
            AND started_at >= ${focusFromIso}::timestamptz
            AND started_at <= ${focusToIso}::timestamptz
          ORDER BY started_at DESC
        ) t
      ), '[]'::json),

      'recentWorkouts', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            id,
            date::text AS "date",
            duration_mins AS "durationMins",
            template_name AS "templateName",
            working_sets AS "workingSets",
            pr_count AS "prCount",
            exercises
          FROM recent_w_agg
        ) t
      ), '[]'::json),

      'readingItems', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            title,
            progress_current AS "progressCurrent",
            progress_total AS "progressTotal",
            progress_unit AS "progressUnit"
          FROM library_items
          WHERE user_id = ${params.userId} AND status = 'reading'
          ORDER BY updated_at DESC
          LIMIT 6
        ) t
      ), '[]'::json),

      'recentVault', COALESCE((
        SELECT json_agg(row_to_json(t)) FROM (
          SELECT
            title,
            LEFT(content_md, 180) AS "contentMd",
            tags,
            pinned
          FROM vault_notes
          WHERE user_id = ${params.userId}
          ORDER BY pinned DESC, updated_at DESC
          LIMIT 8
        ) t
      ), '[]'::json)
    ) AS snapshot
  `);

  const row = extractFirstRow<{ snapshot: CoachDbSnapshot | string }>(rawResult);
  const rawSnapshot = row?.snapshot;
  const parsed: CoachDbSnapshot =
    typeof rawSnapshot === 'string'
      ? (JSON.parse(rawSnapshot) as CoachDbSnapshot)
      : (rawSnapshot ?? {
          recentLogs: [],
          activeHabits: [],
          recentHabitLogs: [],
          allTasks: [],
          activeProjects: [],
          periodTargets: [],
          recentFocus: [],
          recentWorkouts: [],
          readingItems: [],
          recentVault: [],
        });

  return parsed;
}

export async function buildDailyOsCoachContext(
  userId: string,
  requestedDate?: string,
  options?: { bypassCache?: boolean },
): Promise<BuiltCoachContext> {
  const settings = await getOrCreateSettings(userId);
  const date = requestedDate || getLogicalDate(new Date(), settings.dayResetHour);
  const cacheKey = `${userId}:${date}`;

  if (!options?.bypassCache) {
    const cached = contextCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    const existingInflight = inflightBuilds.get(cacheKey);
    if (existingInflight) {
      return existingInflight;
    }
  }

  const buildPromise = (async (): Promise<BuiltCoachContext> => {
    const weekFrom = addDays(date, -6);
    const tomorrowDate = addDays(date, 1);
    const horizonDate = addDays(date, 14);
    const weekday = getIsoWeekday(date);
    const weekKey = getIsoWeekKey(date);
    const monthKey = getMonthKey(date);

    const {
      recentLogs,
      activeHabits,
      recentHabitLogs,
      allTasks,
      activeProjects,
      periodTargets,
      recentFocus,
      recentWorkouts,
      readingItems,
      recentVault,
    } = await fetchCoachSnapshotSingleRoundtrip({
      userId,
      date,
      weekFrom,
      tomorrowDate,
      weekKey,
      monthKey,
    });

    // 1. Today's vitals & 7-day sleep/energy trends
    const todayLog = recentLogs.find((l) => l.date === date) ?? null;
    const todaySleepMins = calculateSleepMinutes(
      todayLog?.sleepStart ?? undefined,
      todayLog?.sleepEnd ?? undefined,
    );
    const todaySleepHours =
      todaySleepMins != null ? Math.round((todaySleepMins / 60) * 10) / 10 : null;

    const weekSleepHours = recentLogs
      .map((l) => calculateSleepMinutes(l.sleepStart ?? undefined, l.sleepEnd ?? undefined))
      .filter((m): m is number => m != null)
      .map((m) => m / 60);
    const avgSleep7d =
      weekSleepHours.length > 0
        ? Math.round((weekSleepHours.reduce((a, b) => a + b, 0) / weekSleepHours.length) * 10) / 10
        : null;

    const weekPhoneMins = recentLogs
      .map((l) => l.phoneMinsManual)
      .filter((m): m is number => m != null);
    const avgPhone7d =
      weekPhoneMins.length > 0
        ? Math.round(weekPhoneMins.reduce((a, b) => a + b, 0) / weekPhoneMins.length)
        : null;

    // 2. Focus sessions
    let todayFocusMins = 0;
    let weekFocusMins = 0;
    for (const f of recentFocus) {
      const fDate = getLogicalDate(new Date(f.startedAt), settings.dayResetHour);
      if (fDate >= weekFrom && fDate <= date) {
        weekFocusMins += f.durationMins;
      }
      if (fDate === date) {
        todayFocusMins += f.durationMins;
      }
    }

    // 3. Habits
    const todayHabitLogMap = new Map(
      recentHabitLogs.filter((l) => l.date === date).map((l) => [l.habitId, l]),
    );
    const scheduledHabits = activeHabits.filter((h) => h.scheduleDays.includes(weekday));
    const habitsDoneToday = scheduledHabits.filter((h) => todayHabitLogMap.get(h.id)?.completed).length;

    const habitLogKey = new Map(recentHabitLogs.map((l) => [`${l.habitId}:${l.date}`, l]));
    let weekHabitScheduled = 0;
    let weekHabitDone = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekFrom, i);
      const wd = getIsoWeekday(d);
      for (const h of activeHabits) {
        if (h.scheduleDays.includes(wd)) {
          weekHabitScheduled++;
          if (habitLogKey.get(`${h.id}:${d}`)?.completed) weekHabitDone++;
        }
      }
    }
    const weekHabitPct =
      weekHabitScheduled > 0 ? Math.round((weekHabitDone / weekHabitScheduled) * 100) : 0;

    // 4. Tasks & Projects & Deadlines
    const projectMap = new Map(activeProjects.map((p) => [p.id, p]));
    const top3 = allTasks.filter((t) => t.isTop3 && t.scheduledDate === date).slice(0, 3);
    const top3Ids = new Set(top3.map((t) => t.id));
    const top3Done = top3.filter((t) => t.status === 'done').length;

    const todayTasks = allTasks.filter((t) => {
      if (top3Ids.has(t.id)) return false;
      if (t.scheduledDate === date) return true;
      if (t.scheduledDate && t.scheduledDate < date && t.status === 'todo') return true;
      return false;
    });
    const rolledOverTasks = allTasks.filter((t) => t.status === 'todo' && t.rolloverCount > 0);
    const openBacklogCount = allTasks.filter(
      (t) => t.status === 'todo' && !t.isTop3 && (!t.scheduledDate || t.scheduledDate > date),
    ).length;

    const upcomingDeadlines: Array<{ title: string; kind: string; dueDate: string; daysLeft: number }> = [];
    for (const p of activeProjects) {
      if (p.deadline && p.deadline <= horizonDate && diffDays(date, p.deadline) >= -7) {
        upcomingDeadlines.push({
          title: p.title,
          kind: 'Project',
          dueDate: p.deadline,
          daysLeft: diffDays(date, p.deadline),
        });
      }
    }
    for (const t of allTasks) {
      if (t.status === 'todo' && t.dueDate && t.dueDate <= horizonDate && diffDays(date, t.dueDate) >= -7) {
        upcomingDeadlines.push({
          title: t.title,
          kind: 'Task',
          dueDate: t.dueDate,
          daysLeft: diffDays(date, t.dueDate),
        });
      }
    }
    upcomingDeadlines.sort((a, b) => a.daysLeft - b.daysLeft);

    // 5. Workouts
    const workoutLines = recentWorkouts.map((w) => {
      const label = w.templateName ?? 'Custom';
      const exNames = Array.isArray(w.exercises) ? w.exercises.slice(0, 5) : [];
      return `- ${w.date} (${label}): ${w.workingSets} working sets${w.durationMins ? `, ${w.durationMins}m` : ''}${w.prCount > 0 ? `, ${w.prCount} PR${w.prCount > 1 ? 's' : ''}` : ''}${exNames.length ? ` [${exNames.join(', ')}]` : ''}`;
    });

    // 6. Pinned / Recent Vault notes & reflections
    const pinnedNotesCount = recentVault.filter((n) => n.pinned).length;
    const reflectionLines = recentLogs
      .filter((l) => l.reflectionWin || l.reflectionBlocker || l.reflectionNext)
      .slice(0, 4)
      .map(
        (l) =>
          `- ${l.date}: Win="${truncateText(l.reflectionWin || '—', 100)}" | Blocker="${truncateText(l.reflectionBlocker || '—', 100)}" | Next="${truncateText(l.reflectionNext || '—', 100)}"`,
      );

    // Format crisp structured context for Gemini
    const sections: string[] = [
      `You are Daily OS Coach — a calm, sharp, high-agency personal performance assistant embedded inside the user's Personal Daily OS app.`,
      `Your job is to help the user plan their day, protect deep work, stay consistent with habits and training, clear rolled-over tasks, and reflect honestly using their ACTUAL live telemetry below.`,
      `Rules:
- Ground every recommendation in the user's real data below. Reference exact task titles, habit names, projects, workouts, and vault notes when relevant.
- Never invent data, tasks, or metrics that aren't in the context. If something isn't logged yet (e.g. sleep or phone time), note it concisely.
- Be concise, structured, and actionable (use short bullet lists, clear priorities, and realistic time blocks). Avoid generic motivational fluff.
- When suggesting tasks or schedules, respect the Daily Top 3 philosophy (max 3 focal priorities per day).
- You have direct tools (list_tasks, create_task, update_task, delete_task) to create, complete, rename, reschedule, pin/unpin Daily Top 3, or delete the user's tasks. When the user asks you to add, check off, move, reprioritize, or remove tasks, execute the tool directly instead of only suggesting it, then briefly confirm what changed.`,
      ``,
      `## LIVE DAILY OS SNAPSHOT (Logical Date: ${date}, Week: ${weekKey}, Month: ${monthKey})`,
      `Preferences: weightUnit=${settings.weightUnit}, pomodoro=${settings.pomodoroMins}m, dayResetHour=${settings.dayResetHour}:00`,
      ``,
      `### Vitals & Focus`,
      `- Today Sleep: ${todaySleepHours != null ? `${todaySleepHours}h` : 'not logged'}${todayLog?.sleepQuality ? ` (quality ${todayLog.sleepQuality}/5)` : ''} | 7d avg: ${avgSleep7d != null ? `${avgSleep7d}h` : 'n/a'}`,
      `- Today Energy: ${todayLog?.energyScore != null ? `${todayLog.energyScore}/5` : 'not logged'} | Bodyweight: ${todayLog?.bodyweightKg != null ? `${Number(todayLog.bodyweightKg)} kg` : 'not logged'}`,
      `- Today Phone Screen Time: ${todayLog?.phoneMinsManual != null ? `${todayLog.phoneMinsManual} mins` : 'not logged'} | 7d avg: ${avgPhone7d != null ? `${avgPhone7d} mins` : 'n/a'}`,
      `- Deep Work Focus: ${todayFocusMins} mins today | ${Math.round((weekFocusMins / 60) * 10) / 10}h over last 7 days`,
      `- Evening Shutdown: ${todayLog?.shutdownDone ? 'Completed' : 'Not yet completed'}`,
      todayLog?.scratchpadMd?.trim()
        ? `- Today Scratchpad:\n${truncateText(todayLog.scratchpadMd, 600)}`
        : `- Today Scratchpad: (empty)`,
      ``,
      `### Daily Top 3 (${top3Done}/${top3.length} done)`,
      ...(top3.length > 0
        ? top3.map(
            (t) =>
              `- [${t.status === 'done' ? 'x' : ' '}] ${t.title} [id:${t.id}]${t.projectId && projectMap.has(t.projectId) ? ` (Project: ${projectMap.get(t.projectId)!.title})` : ''}${t.rolloverCount > 0 ? ` [rolled ${t.rolloverCount}x]` : ''}`,
          )
        : ['- (No Top 3 pinned yet for today)']),
      ``,
      `### Other Scheduled / Overdue Tasks (${todayTasks.length}) & Backlog (${openBacklogCount} open)`,
      ...(todayTasks.length > 0
        ? todayTasks
            .slice(0, 12)
            .map(
              (t) =>
                `- [${t.status === 'done' ? 'x' : ' '}] ${t.title} [id:${t.id}] (#${t.listName}${t.scheduledDate && t.scheduledDate < date ? `, overdue from ${t.scheduledDate}` : ''}${t.rolloverCount > 0 ? `, rolled ${t.rolloverCount}x` : ''})`,
            )
        : ['- (None)']),
      ...(rolledOverTasks.length > 0
        ? [
            `- Rolled-over tasks needing triage (${rolledOverTasks.length}): ${rolledOverTasks
              .slice(0, 6)
              .map((t) => `"${t.title}" (${t.rolloverCount}x)`)
              .join(', ')}`,
          ]
        : []),
      ``,
      `### Habits (${habitsDoneToday}/${scheduledHabits.length} scheduled done today | 7d consistency: ${weekHabitPct}%)`,
      ...(scheduledHabits.length > 0
        ? scheduledHabits.map((h) => {
            const log = todayHabitLogMap.get(h.id);
            const done = Boolean(log?.completed);
            const prog =
              h.type === 'numeric'
                ? ` (${Number(log?.value ?? 0)}/${Number(h.targetValue ?? 1)} ${h.unit ?? ''})`
                : '';
            return `- [${done ? 'x' : ' '}] ${h.name} [${h.groupName}]${prog}`;
          })
        : ['- (No active habits scheduled today)']),
      ``,
      `### Active Projects (${activeProjects.length}) & Upcoming Deadlines`,
      ...(activeProjects.length > 0
        ? activeProjects.slice(0, 8).map((p) => {
            const pTasks = allTasks.filter((t) => t.projectId === p.id);
            const pDone = pTasks.filter((t) => t.status === 'done').length;
            return `- ${p.title} [${p.category}, ${p.status}] (${pDone}/${pTasks.length} tasks)${p.deadline ? ` — due ${p.deadline}` : ''}`;
          })
        : ['- (No active projects)']),
      ...(upcomingDeadlines.length > 0
        ? [
            `Upcoming 14-day deadlines: ${upcomingDeadlines
              .slice(0, 6)
              .map(
                (d) =>
                  `${d.kind}: "${d.title}" (${d.daysLeft < 0 ? `${Math.abs(d.daysLeft)}d overdue` : d.daysLeft === 0 ? 'due today' : `in ${d.daysLeft}d`})`,
              )
              .join('; ')}`,
          ]
        : []),
      ``,
      `### Weekly (${weekKey}) & Monthly (${monthKey}) Targets`,
      ...(periodTargets.length > 0
        ? periodTargets.map((t) => `- [${t.completed ? 'x' : ' '}] (${t.periodType}) ${t.title}`)
        : ['- (No targets set for current week/month)']),
      ``,
      `### Recent Workouts (${recentWorkouts.length})`,
      ...(workoutLines.length > 0 ? workoutLines : ['- (No completed workouts logged yet)']),
      ``,
      `### Reading Shelf & Idea Vault`,
      ...(readingItems.length > 0
        ? [
            `Currently reading: ${readingItems
              .map(
                (r) =>
                  `"${r.title}" (${r.progressCurrent}${r.progressTotal ? `/${r.progressTotal}` : ''} ${r.progressUnit})`,
              )
              .join('; ')}`,
          ]
        : ['- Currently reading: (none)']),
      ...(recentVault.length > 0
        ? recentVault
            .slice(0, 6)
            .map(
              (n) =>
                `- ${n.pinned ? '[Pinned] ' : ''}${n.title}${n.tags.length ? ` [${n.tags.join(', ')}]` : ''}${n.contentMd ? `: ${truncateText(n.contentMd, 160)}` : ''}`,
            )
        : ['- Vault notes: (none)']),
      ...(reflectionLines.length > 0 ? ['', `### Recent Daily Reflections`, ...reflectionLines] : []),
    ];

    const built: BuiltCoachContext = {
      date,
      systemPrompt: sections.join('\n'),
      summary: {
        top3Total: top3.length,
        top3Done,
        habitsScheduled: scheduledHabits.length,
        habitsDone: habitsDoneToday,
        todayFocusMins,
        sleepHours: todaySleepHours,
        recentWorkouts: recentWorkouts.length,
        pinnedNotes: pinnedNotesCount,
      },
    };

    contextCache.set(cacheKey, {
      value: built,
      expiresAt: Date.now() + CONTEXT_CACHE_TTL_MS,
    });
    return built;
  })();

  inflightBuilds.set(cacheKey, buildPromise);
  try {
    return await buildPromise;
  } finally {
    if (inflightBuilds.get(cacheKey) === buildPromise) {
      inflightBuilds.delete(cacheKey);
    }
  }
}
