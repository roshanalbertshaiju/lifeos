import { sql } from 'drizzle-orm';
import {
  addDays,
  calculateSleepMinutes,
  computeRecentSleepStats,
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
const CONTEXT_CACHE_MAX_SIZE = 256;
const contextCache = new Map<string, { value: BuiltCoachContext; expiresAt: number }>();
const contextVersions = new Map<string, number>();
const inflightBuilds = new Map<string, Promise<BuiltCoachContext>>();

export function invalidateCoachContextCache(userId?: string): void {
  if (!userId) {
    contextCache.clear();
    contextVersions.clear();
    inflightBuilds.clear();
    return;
  }
  contextVersions.set(userId, (contextVersions.get(userId) ?? 0) + 1);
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
              JOIN exercises e ON e.id = ws2.exercise_id AND e.user_id = ${params.userId}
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

  const startVersion = contextVersions.get(userId) ?? 0;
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

    // 5. Pinned Vault notes & reflection counts
    const pinnedNotesCount = recentVault.filter((n) => n.pinned).length;
    const reflectionCount = recentLogs.filter(
      (l) => l.reflectionWin || l.reflectionBlocker || l.reflectionNext,
    ).length;

    // Format ultra-compact structured context for Gemini (static rules first for prefix cache hits)
    const remainingHabits = scheduledHabits.filter((h) => !todayHabitLogMap.get(h.id)?.completed);
    const readingTitles = readingItems.slice(0, 3).map((r) => r.title);
    const pinnedTitles = recentVault
      .filter((n) => n.pinned)
      .slice(0, 3)
      .map((n) => n.title);
    const targetsDone = periodTargets.filter((t) => t.completed).length;

    // 6. Active friction signals (matches Daily Signal Strip thresholds)
    const sleepStats = computeRecentSleepStats(recentLogs, date);
    const activeFriction: string[] = [];
    if (
      todayLog?.phoneMinsManual != null &&
      todayLog.phoneMinsManual >= 120 &&
      top3Done === 0 &&
      todayFocusMins < 25
    ) {
      activeFriction.push(`phone_drift(${todayLog.phoneMinsManual}m phone, 0 Top 3 done)`);
    }
    const stuckToday = [...top3, ...todayTasks]
      .filter((t) => t.status === 'todo' && t.rolloverCount >= 3)
      .sort((a, b) => b.rolloverCount - a.rolloverCount);
    if (stuckToday.length > 0) {
      activeFriction.push(
        `stuck_tasks(${stuckToday
          .slice(0, 3)
          .map((t) => `"${t.title}" r${t.rolloverCount}`)
          .join(', ')})`,
      );
    }
    if (
      (sleepStats.avg3dHours != null && sleepStats.avg3dHours < 6.0) ||
      (sleepStats.bedtimeDriftMins != null && sleepStats.bedtimeDriftMins >= 60)
    ) {
      activeFriction.push(
        `sleep_drift(3dAvg=${sleepStats.avg3dHours ?? '—'}h, drift=±${sleepStats.bedtimeDriftMins ?? 0}m)`,
      );
    }

    const sections: string[] = [
      `You are Daily OS Coach — a calm, sharp, high-agency personal performance assistant embedded inside Personal Daily OS.`,
      `Rules:
- Ground advice in the real snapshot below. Never invent tasks or metrics.
- Be concise and actionable. Respect the Daily Top 3 cap (max 3/day).
- Use tools (list_tasks, create_task, update_task, delete_task, create_habit, log_habit, delete_habit) to manage tasks and habits/supplements directly when asked. Match existing items by title/name.
- Call get_daily_os_details(section) only when the user asks about workouts, vault note bodies, scratchpad, reading progress, projects, targets, or reflections.`,
      ``,
      `## LIVE DAILY OS SNAPSHOT (${date} | ${weekKey} | ${monthKey} | ${settings.weightUnit}, ${settings.pomodoroMins}m pomo)`,
      `Vitals: sleep=${todaySleepHours != null ? `${todaySleepHours}h` : '—'}${todayLog?.sleepQuality ? `(${todayLog.sleepQuality}/5)` : ''}(7d:${avgSleep7d != null ? `${avgSleep7d}h` : '—'}) | energy=${todayLog?.energyScore != null ? `${todayLog.energyScore}/5` : '—'} | bw=${todayLog?.bodyweightKg != null ? `${Number(todayLog.bodyweightKg)}kg` : '—'} | phone=${todayLog?.phoneMinsManual != null ? `${todayLog.phoneMinsManual}m` : '—'}(7d:${avgPhone7d != null ? `${avgPhone7d}m` : '—'}) | focus=${todayFocusMins}m(7d:${Math.round((weekFocusMins / 60) * 10) / 10}h) | shutdown=${todayLog?.shutdownDone ? 'done' : 'open'}`,
      ``,
      `Top 3 (${top3Done}/${top3.length}):`,
      ...(top3.length > 0
        ? top3.map(
            (t) =>
              `- [${t.status === 'done' ? 'x' : ' '}] ${t.title}${t.projectId && projectMap.has(t.projectId) ? ` (${projectMap.get(t.projectId)!.title})` : ''}${t.rolloverCount > 0 ? ` [r${t.rolloverCount}]` : ''}`,
          )
        : ['- (none)']),
      ``,
      `Today/Overdue (${todayTasks.length}, backlog:${openBacklogCount}${rolledOverTasks.length > 0 ? `, rolled:${rolledOverTasks.length}` : ''}):`,
      ...(todayTasks.length > 0
        ? todayTasks
            .slice(0, 10)
            .map(
              (t) =>
                `- [${t.status === 'done' ? 'x' : ' '}] ${t.title} (#${t.listName}${t.scheduledDate && t.scheduledDate < date ? `, from ${t.scheduledDate}` : ''}${t.rolloverCount > 0 ? `, r${t.rolloverCount}` : ''})`,
            )
        : ['- (none)']),
      ``,
      `Habits: ${habitsDoneToday}/${scheduledHabits.length} today (7d:${weekHabitPct}%)${
        remainingHabits.length > 0
          ? ` | Left: ${remainingHabits
              .map((h) => {
                const log = todayHabitLogMap.get(h.id);
                return h.type === 'numeric'
                  ? `${h.name}(${Number(log?.value ?? 0)}/${Number(h.targetValue ?? 1)}${h.unit ?? ''})`
                  : h.name;
              })
              .join(', ')}`
          : ' | All done'
      }`,
      ...(upcomingDeadlines.length > 0
        ? [
            `Deadlines(14d): ${upcomingDeadlines
              .slice(0, 4)
              .map(
                (d) =>
                  `${d.title}(${d.daysLeft < 0 ? `${Math.abs(d.daysLeft)}d late` : d.daysLeft === 0 ? 'today' : `in ${d.daysLeft}d`})`,
              )
              .join('; ')}`,
          ]
        : []),
      `More (use get_daily_os_details for full info): projects=${activeProjects.length} | targets=${targetsDone}/${periodTargets.length} | workouts=${recentWorkouts.length} | reading=${readingTitles.length ? readingTitles.join(', ') : 'none'} | pinnedVault=${pinnedTitles.length ? pinnedTitles.join(', ') : 'none'} | scratchpad=${todayLog?.scratchpadMd?.trim() ? 'has notes' : 'empty'} | reflections=${reflectionCount}`,
      ...(activeFriction.length > 0 ? [`ActiveFriction: ${activeFriction.join(' | ')}`] : []),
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

    const nowMs = Date.now();
    if (contextCache.size >= CONTEXT_CACHE_MAX_SIZE && !contextCache.has(cacheKey)) {
      for (const [k, v] of contextCache) {
        if (v.expiresAt <= nowMs) contextCache.delete(k);
      }
      if (contextCache.size >= CONTEXT_CACHE_MAX_SIZE) {
        const oldest = contextCache.keys().next().value;
        if (oldest) contextCache.delete(oldest);
      }
    }
    if ((contextVersions.get(userId) ?? 0) === startVersion) {
      contextCache.set(cacheKey, {
        value: built,
        expiresAt: nowMs + CONTEXT_CACHE_TTL_MS,
      });
    }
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
