import { and, asc, desc, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import {
  addDays,
  calculateSleepMinutes,
  dailyLogs,
  diffDays,
  exercises,
  focusSessions,
  getIsoWeekday,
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

function truncateText(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trimEnd()}…`;
}

export async function buildDailyOsCoachContext(
  userId: string,
  requestedDate?: string,
): Promise<BuiltCoachContext> {
  const db = getDb();
  const settings = await getOrCreateSettings(userId);
  const date = requestedDate || getLogicalDate(new Date(), settings.dayResetHour);
  const weekFrom = addDays(date, -6);
  const tomorrowDate = addDays(date, 1);
  const horizonDate = addDays(date, 14);
  const weekday = getIsoWeekday(date);
  const weekKey = getIsoWeekKey(date);
  const monthKey = getMonthKey(date);

  const [
    recentLogs,
    activeHabits,
    recentHabitLogs,
    allTasks,
    activeProjects,
    periodTargets,
    recentFocus,
    recentWorkouts,
    templateRows,
    exerciseRows,
    readingItems,
    recentVault,
  ] = await Promise.all([
    db
      .select()
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, userId), gte(dailyLogs.date, weekFrom), lte(dailyLogs.date, date)))
      .orderBy(desc(dailyLogs.date)),
    db
      .select()
      .from(habits)
      .where(and(eq(habits.userId, userId), eq(habits.active, true)))
      .orderBy(asc(habits.position)),
    db
      .select()
      .from(habitLogs)
      .where(and(eq(habitLogs.userId, userId), gte(habitLogs.date, weekFrom), lte(habitLogs.date, date))),
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, userId), ne(tasks.status, 'dropped')))
      .orderBy(asc(tasks.position), asc(tasks.createdAt)),
    db
      .select()
      .from(projects)
      .where(and(eq(projects.userId, userId), ne(projects.status, 'done')))
      .orderBy(asc(projects.deadline)),
    db
      .select()
      .from(targets)
      .where(and(eq(targets.userId, userId), inArray(targets.periodKey, [weekKey, monthKey]))),
    db
      .select()
      .from(focusSessions)
      .where(
        and(
          eq(focusSessions.userId, userId),
          gte(focusSessions.startedAt, new Date(`${weekFrom}T00:00:00.000Z`)),
          lte(focusSessions.startedAt, new Date(`${tomorrowDate}T04:00:00.000Z`)),
        ),
      )
      .orderBy(desc(focusSessions.startedAt)),
    db
      .select()
      .from(workouts)
      .where(and(eq(workouts.userId, userId), eq(workouts.status, 'completed')))
      .orderBy(desc(workouts.date), desc(workouts.startedAt))
      .limit(5),
    db.select({ id: workoutTemplates.id, name: workoutTemplates.name }).from(workoutTemplates).where(eq(workoutTemplates.userId, userId)),
    db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(eq(exercises.userId, userId)),
    db
      .select()
      .from(libraryItems)
      .where(and(eq(libraryItems.userId, userId), eq(libraryItems.status, 'reading')))
      .orderBy(desc(libraryItems.updatedAt))
      .limit(6),
    db
      .select()
      .from(vaultNotes)
      .where(eq(vaultNotes.userId, userId))
      .orderBy(desc(vaultNotes.pinned), desc(vaultNotes.updatedAt))
      .limit(8),
  ]);

  // Fetch sets for the recent completed workouts (if any)
  const recentWorkoutIds = recentWorkouts.map((w) => w.id);
  const recentSetRows =
    recentWorkoutIds.length > 0
      ? await db
          .select()
          .from(workoutSets)
          .where(and(eq(workoutSets.userId, userId), inArray(workoutSets.workoutId, recentWorkoutIds), eq(workoutSets.completed, true)))
      : [];

  // 1. Today's vitals & 7-day sleep/energy trends
  const todayLog = recentLogs.find((l) => l.date === date) ?? null;
  const todaySleepMins = calculateSleepMinutes(
    todayLog?.sleepStart?.toISOString(),
    todayLog?.sleepEnd?.toISOString(),
  );
  const todaySleepHours = todaySleepMins != null ? Math.round((todaySleepMins / 60) * 10) / 10 : null;

  const weekSleepHours = recentLogs
    .map((l) => calculateSleepMinutes(l.sleepStart?.toISOString(), l.sleepEnd?.toISOString()))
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
    const fDate = getLogicalDate(f.startedAt, settings.dayResetHour);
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
  const templateNameMap = new Map(templateRows.map((t) => [t.id, t.name]));
  const exerciseNameMap = new Map(exerciseRows.map((e) => [e.id, e.name]));
  const workoutLines = recentWorkouts.map((w) => {
    const sets = recentSetRows.filter((s) => s.workoutId === w.id && s.tag !== 'warmup');
    const prs = sets.filter((s) => s.isPr).length;
    const exNames = [...new Set(sets.map((s) => exerciseNameMap.get(s.exerciseId) ?? 'Exercise'))].slice(0, 5);
    const label = w.templateId ? (templateNameMap.get(w.templateId) ?? 'Custom') : 'Custom';
    return `- ${w.date} (${label}): ${sets.length} working sets${w.durationMins ? `, ${w.durationMins}m` : ''}${prs > 0 ? `, ${prs} PR${prs > 1 ? 's' : ''}` : ''}${exNames.length ? ` [${exNames.join(', ')}]` : ''}`;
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
            .map((d) => `${d.kind}: "${d.title}" (${d.daysLeft < 0 ? `${Math.abs(d.daysLeft)}d overdue` : d.daysLeft === 0 ? 'due today' : `in ${d.daysLeft}d`})`)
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
            .map((r) => `"${r.title}" (${r.progressCurrent}${r.progressTotal ? `/${r.progressTotal}` : ''} ${r.progressUnit})`)
            .join('; ')}`,
        ]
      : ['- Currently reading: (none)']),
    ...(recentVault.length > 0
      ? recentVault.slice(0, 6).map(
          (n) =>
            `- ${n.pinned ? '[Pinned] ' : ''}${n.title}${n.tags.length ? ` [${n.tags.join(', ')}]` : ''}${n.contentMd ? `: ${truncateText(n.contentMd, 160)}` : ''}`,
        )
      : ['- Vault notes: (none)']),
    ...(reflectionLines.length > 0 ? ['', `### Recent Daily Reflections`, ...reflectionLines] : []),
  ];

  return {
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
}
