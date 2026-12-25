import 'dotenv/config';
import { eq } from 'drizzle-orm';
import {
  addDays,
  dailyLogs,
  exercises,
  focusSessions,
  getIsoWeekKey,
  getLogicalDate,
  getMonthKey,
  habitLogs,
  habits,
  libraryItems,
  projects,
  targets,
  tasks,
  userSettings,
  vaultNotes,
  workouts,
  workoutSets,
  workoutTemplates,
} from '@daily-os/shared';
import { ensureDbReady, getDb } from './client.js';
import { DEV_USER_ID } from '../middleware/auth.js';

const STARTER_EXERCISES = [
  { name: 'Bench Press', muscleGroup: 'Chest', type: 'weighted', defaultRestSec: 150 },
  { name: 'Incline DB Press', muscleGroup: 'Chest', type: 'weighted', defaultRestSec: 120 },
  { name: 'Overhead Press', muscleGroup: 'Shoulders', type: 'weighted', defaultRestSec: 120 },
  { name: 'Weighted Dips', muscleGroup: 'Chest', type: 'weighted_bw', defaultRestSec: 120 },
  { name: 'Weighted Pull-Ups', muscleGroup: 'Back', type: 'weighted_bw', defaultRestSec: 150 },
  { name: 'Barbell Row', muscleGroup: 'Back', type: 'weighted', defaultRestSec: 120 },
  { name: 'Back Squat', muscleGroup: 'Legs', type: 'weighted', defaultRestSec: 180 },
  { name: 'Romanian Deadlift', muscleGroup: 'Legs', type: 'weighted', defaultRestSec: 150 },
  { name: 'Lateral Raises', muscleGroup: 'Shoulders', type: 'weighted', defaultRestSec: 60 },
  { name: 'Face Pulls', muscleGroup: 'Back', type: 'weighted', defaultRestSec: 60 },
  { name: 'Barbell Curl', muscleGroup: 'Arms', type: 'weighted', defaultRestSec: 75 },
  { name: 'Tricep Pushdown', muscleGroup: 'Arms', type: 'weighted', defaultRestSec: 75 },
  { name: 'Hanging Leg Raises', muscleGroup: 'Core', type: 'bodyweight', defaultRestSec: 60 },
  { name: 'Push-Ups', muscleGroup: 'Chest', type: 'bodyweight', defaultRestSec: 60 },
  { name: 'Plank', muscleGroup: 'Core', type: 'timed', defaultRestSec: 60 },
  { name: 'Dead Hang', muscleGroup: 'Grip', type: 'timed', defaultRestSec: 60 },
] as const;

export async function seedUser(userId: string, includeDemo = false) {
  await ensureDbReady();
  const db = getDb();
  const today = getLogicalDate(new Date(), 4);

  // 1. User settings (idempotent)
  await db
    .insert(userSettings)
    .values({ userId, dayResetHour: 4, weightUnit: 'kg', defaultRestSec: 90, pomodoroMins: 25, theme: 'dark' })
    .onConflictDoNothing();

  // 2. Starter Exercises & Templates (only if user has none)
  const existingExercises = await db.select().from(exercises).where(eq(exercises.userId, userId));
  let exMap = new Map(existingExercises.map((e) => [e.name, e.id]));

  if (existingExercises.length === 0) {
    const inserted = await db
      .insert(exercises)
      .values(
        STARTER_EXERCISES.map((ex) => ({
          userId,
          name: ex.name,
          muscleGroup: ex.muscleGroup,
          type: ex.type,
          defaultRestSec: ex.defaultRestSec,
        })),
      )
      .returning();
    exMap = new Map(inserted.map((e) => [e.name, e.id]));

    const pick = (name: string, defaultSets: number, defaultRestSec?: number) => ({
      exercise_id: exMap.get(name)!,
      default_sets: defaultSets,
      default_rest_sec: defaultRestSec,
    });

    await db.insert(workoutTemplates).values([
      {
        userId,
        name: 'Push A',
        position: 1000,
        exercisesJson: [
          pick('Bench Press', 4, 150),
          pick('Weighted Dips', 3, 120),
          pick('Incline DB Press', 3, 120),
          pick('Lateral Raises', 3, 60),
          pick('Tricep Pushdown', 3, 75),
        ],
      },
      {
        userId,
        name: 'Pull A',
        position: 2000,
        exercisesJson: [
          pick('Weighted Pull-Ups', 4, 150),
          pick('Barbell Row', 3, 120),
          pick('Face Pulls', 3, 60),
          pick('Barbell Curl', 3, 75),
          pick('Dead Hang', 2, 60),
        ],
      },
      {
        userId,
        name: 'Legs & Core',
        position: 3000,
        exercisesJson: [
          pick('Back Squat', 4, 180),
          pick('Romanian Deadlift', 3, 150),
          pick('Hanging Leg Raises', 3, 60),
          pick('Plank', 2, 60),
        ],
      },
    ]);
  }

  // 3. Starter Habits
  const existingHabits = await db.select().from(habits).where(eq(habits.userId, userId));
  let seededHabits = existingHabits;
  if (existingHabits.length === 0) {
    seededHabits = await db
      .insert(habits)
      .values([
        { userId, name: 'Hydrate 500ml', groupName: 'Morning', type: 'binary', targetValue: '1', unit: '', position: 1000 },
        { userId, name: 'Sunlight 10m', groupName: 'Morning', type: 'binary', targetValue: '1', unit: '', position: 2000 },
        { userId, name: 'Creatine 5g', groupName: 'Supplements', type: 'binary', targetValue: '1', unit: '', position: 3000 },
        { userId, name: 'Vitamin D3', groupName: 'Supplements', type: 'binary', targetValue: '1', unit: '', position: 4000 },
        {
          userId,
          name: 'Deep Work',
          groupName: 'Core',
          type: 'numeric',
          targetValue: '90',
          unit: 'm',
          autoSource: 'focus_mins',
          position: 5000,
        },
        {
          userId,
          name: 'Train',
          groupName: 'Core',
          type: 'binary',
          targetValue: '1',
          unit: '',
          scheduleDays: [1, 2, 3, 4, 5, 6],
          targetPerWeek: 4,
          autoSource: 'workout',
          position: 6000,
        },
        {
          userId,
          name: 'Read',
          groupName: 'Core',
          type: 'binary',
          targetValue: '1',
          unit: '',
          autoSource: 'reading',
          position: 7000,
        },
      ])
      .returning();
  }

  // 4. Sample Projects & Today's Tasks (only if empty)
  const existingProjects = await db.select().from(projects).where(eq(projects.userId, userId));
  if (existingProjects.length === 0) {
    const [p1, p2] = await db
      .insert(projects)
      .values([
        {
          userId,
          title: 'Ship Daily OS v1',
          category: 'Personal',
          status: 'active',
          deadline: addDays(today, 9),
          notesMd: 'Milestone 1: Today + Shutdown\nMilestone 2: Tasks + Focus + Vault\nMilestone 3: Workouts + Insights',
        },
        {
          userId,
          title: 'Systems Architecture Exam',
          category: 'Studies',
          status: 'active',
          deadline: addDays(today, 4),
          notesMd: 'Review distributed consensus, storage engines, and replication chapters.',
        },
      ])
      .returning();

    await db.insert(tasks).values([
      {
        userId,
        title: 'Complete Milestone 1 verification & visual polish',
        listName: 'Work',
        projectId: p1!.id,
        scheduledDate: today,
        isTop3: true,
        position: 1000,
      },
      {
        userId,
        title: 'Review Ch. 5–7 Distributed Replication notes',
        listName: 'Studies',
        projectId: p2!.id,
        scheduledDate: today,
        dueDate: addDays(today, 4),
        isTop3: true,
        rolloverCount: 2,
        position: 2000,
      },
      {
        userId,
        title: 'Push A session — Weighted Dips + Incline DB',
        listName: 'Personal',
        scheduledDate: today,
        isTop3: true,
        position: 3000,
      },
      {
        userId,
        title: 'Order magnesium glycinate & electrolytes',
        listName: 'Personal',
        scheduledDate: today,
        position: 4000,
      },
      {
        userId,
        title: 'Audit Supabase RLS policies before cloud connect',
        listName: 'Work',
        projectId: p1!.id,
        scheduledDate: today,
        position: 5000,
      },
    ]);
  }

  // 5. Today's initial daily log
  const prevDay = addDays(today, -1);
  await db
    .insert(dailyLogs)
    .values({
      userId,
      date: today,
      sleepStart: new Date(`${prevDay}T23:35:00.000Z`),
      sleepEnd: new Date(`${today}T07:15:00.000Z`),
      sleepQuality: 4,
      phoneMinsManual: 42,
      energyScore: 4,
      bodyweightKg: '74.20',
      scratchpadMd:
        '- Keep daily friction under 3 seconds\n- Test Cmd+K quick capture & 60s Shutdown Ritual\n- Idea: auto-link focus sessions to Deep Work habit',
      reflectionWin: '',
      reflectionBlocker: '',
      reflectionNext: '',
    })
    .onConflictDoNothing();

  // Seed initial focus session + habit checkoffs for today
  if (seededHabits.length > 0) {
    const hydrate = seededHabits.find((h) => h.name === 'Hydrate 500ml');
    const sunlight = seededHabits.find((h) => h.name === 'Sunlight 10m');
    const deepWork = seededHabits.find((h) => h.name === 'Deep Work');
    for (const h of [hydrate, sunlight]) {
      if (h) {
        await db
          .insert(habitLogs)
          .values({ userId, habitId: h.id, date: today, value: '1', targetSnapshot: '1', completed: true })
          .onConflictDoNothing();
      }
    }
    if (deepWork) {
      await db
        .insert(habitLogs)
        .values({ userId, habitId: deepWork.id, date: today, value: '45', targetSnapshot: '90', completed: false })
        .onConflictDoNothing();
    }
  }

  // 6. Starter Weekly & Monthly Targets + Library + Vault (idempotent)
  const existingTargets = await db.select().from(targets).where(eq(targets.userId, userId));
  if (existingTargets.length === 0) {
    const weekKey = getIsoWeekKey(today);
    const monthKey = getMonthKey(today);
    await db.insert(targets).values([
      { userId, title: 'Ship Milestones 1 & 2 cleanly', periodType: 'weekly', periodKey: weekKey, completed: false, position: 1000 },
      { userId, title: 'Hit 4 gym sessions this week', periodType: 'weekly', periodKey: weekKey, completed: false, position: 2000 },
      { userId, title: 'Finish Designing Data-Intensive Apps', periodType: 'monthly', periodKey: monthKey, completed: false, position: 1000 },
      { userId, title: 'Average 7h 30m+ sleep duration', periodType: 'monthly', periodKey: monthKey, completed: false, position: 2000 },
    ]);
  }

  const existingLib = await db.select().from(libraryItems).where(eq(libraryItems.userId, userId));
  if (existingLib.length === 0) {
    await db.insert(libraryItems).values([
      {
        userId,
        title: 'Designing Data-Intensive Applications',
        author: 'Martin Kleppmann',
        type: 'book',
        status: 'reading',
        progressCurrent: 245,
        progressTotal: 560,
        progressUnit: 'pages',
        rating: 5,
        notesMd: '- Replication lag & read-after-write consistency\n- LSM-trees vs B-trees write amplification',
        startedAt: addDays(today, -14),
      },
      {
        userId,
        title: 'Lord of the Mysteries',
        author: 'Cuttlefish That Loves Diving',
        type: 'webnovel',
        status: 'reading',
        progressCurrent: 412,
        progressTotal: 1432,
        progressUnit: 'chapters',
        url: 'https://www.webnovel.com',
        rating: 5,
        notesMd: 'Volume 3 pacing is incredible.',
        startedAt: addDays(today, -30),
      },
      {
        userId,
        title: 'Local-First Software: You Own Your Data',
        author: 'Ink & Switch',
        type: 'article',
        status: 'completed',
        progressCurrent: 100,
        progressTotal: 100,
        progressUnit: 'percent',
        url: 'https://www.inkandswitch.com/local-first/',
        rating: 5,
        finishedAt: addDays(today, -5),
      },
    ]);
  }

  const existingVault = await db.select().from(vaultNotes).where(eq(vaultNotes.userId, userId));
  if (existingVault.length === 0) {
    await db.insert(vaultNotes).values([
      {
        userId,
        title: 'Phase 2 OS Telemetry Collector Idea',
        contentMd:
          'Capture active window title + duration locally every 30s and batch-sync to `device_telemetry` nightly so Insights overrides manual phone mins automatically.',
        tags: ['daily-os', 'architecture', 'phase-2'],
        pinned: true,
      },
      {
        userId,
        title: 'DLC Black Metal Design Tokens Reference',
        contentMd: '92% pure #030304 black void, 6% neutral machined chrome, 2% cold blue specular Fresnel rim (`#8CC2FF`).',
        tags: ['design', 'ui'],
        pinned: false,
      },
    ]);
  }

  if (includeDemo) {
    // 14-day history for Insights & Workout Ghost History testing
    for (let offset = 1; offset <= 13; offset++) {
      const d = addDays(today, -offset);
      const prev = addDays(d, -1);
      const sleepHours = 6.8 + ((offset * 7) % 14) * 0.1;
      const endMins = Math.round(sleepHours * 60);
      const sleepStart = new Date(`${prev}T23:30:00.000Z`);
      const sleepEnd = new Date(sleepStart.getTime() + endMins * 60_000);
      await db
        .insert(dailyLogs)
        .values({
          userId,
          date: d,
          sleepStart,
          sleepEnd,
          sleepQuality: (offset % 3) + 3,
          phoneMinsManual: 35 + ((offset * 11) % 65),
          energyScore: (offset % 3) + 3,
          bodyweightKg: (74.6 - offset * 0.03 + (offset % 2) * 0.15).toFixed(2),
          scratchpadMd: `Notes for ${d}: Steady progress on core priorities.`,
          reflectionWin: offset <= 5 ? `Closed deep work block cleanly on ${d}` : '',
          shutdownDone: true,
        })
        .onConflictDoNothing();

      await db.insert(focusSessions).values({
        userId,
        startedAt: new Date(`${d}T10:00:00.000Z`),
        durationMins: 60 + ((offset * 15) % 90),
        mode: 'pomodoro',
        note: 'Deep work block',
      });

      // Seed habit completion across past 13 days for heatmap realism
      for (let hi = 0; hi < seededHabits.length; hi++) {
        const h = seededHabits[hi]!;
        const completed = (offset + hi) % 4 !== 0;
        const target = Number(h.targetValue ?? 1);
        await db
          .insert(habitLogs)
          .values({
            userId,
            habitId: h.id,
            date: d,
            value: (completed ? target : Math.floor(target * 0.4)).toFixed(2),
            targetSnapshot: target.toFixed(2),
            completed,
          })
          .onConflictDoNothing();
      }
    }

    // Seed 3 historical completed workouts so ghost text + Strength 1RM progression work immediately
    const existingWorkouts = await db.select().from(workouts).where(eq(workouts.userId, userId));
    const templates = await db.select().from(workoutTemplates).where(eq(workoutTemplates.userId, userId));
    const pushTpl = templates.find((t) => t.name === 'Push A');
    const pullTpl = templates.find((t) => t.name === 'Pull A');
    const benchId = exMap.get('Bench Press');
    const dipsId = exMap.get('Weighted Dips');
    const pullupId = exMap.get('Weighted Pull-Ups');

    if (existingWorkouts.length === 0 && benchId && dipsId && pullupId) {
      const sessions = [
        { date: addDays(today, -10), tpl: pushTpl?.id ?? null, bw: '74.50', bench: 77.5, dips: 17.5, pr: false },
        { date: addDays(today, -6), tpl: pullTpl?.id ?? null, bw: '74.30', bench: 0, dips: 0, pr: false, isPull: true },
        { date: addDays(today, -3), tpl: pushTpl?.id ?? null, bw: '74.20', bench: 80, dips: 20, pr: true },
      ];

      for (const s of sessions) {
        const [wk] = await db
          .insert(workouts)
          .values({
            userId,
            date: s.date,
            templateId: s.tpl,
            status: 'completed',
            startedAt: new Date(`${s.date}T17:00:00.000Z`),
            endedAt: new Date(`${s.date}T17:52:00.000Z`),
            bodyweightKg: s.bw,
            durationMins: 52,
            notes: 'Solid progressive overload session',
          })
          .returning();

        if (s.isPull) {
          await db.insert(workoutSets).values([
            { userId, workoutId: wk!.id, exerciseId: pullupId, exerciseOrder: 0, setNo: 1, weightKg: '0.00', reps: 8, tag: 'warmup', completed: true },
            { userId, workoutId: wk!.id, exerciseId: pullupId, exerciseOrder: 0, setNo: 2, weightKg: '15.00', reps: 8, tag: 'working', completed: true },
            { userId, workoutId: wk!.id, exerciseId: pullupId, exerciseOrder: 0, setNo: 3, weightKg: '15.00', reps: 7, tag: 'failure', completed: true },
          ]);
        } else {
          await db.insert(workoutSets).values([
            { userId, workoutId: wk!.id, exerciseId: benchId, exerciseOrder: 0, setNo: 1, weightKg: '50.00', reps: 10, tag: 'warmup', completed: true },
            { userId, workoutId: wk!.id, exerciseId: benchId, exerciseOrder: 0, setNo: 2, weightKg: s.bench.toFixed(2), reps: 8, tag: 'working', completed: true, isPr: s.pr, prTypes: s.pr ? ['weight', '1rm'] : null },
            { userId, workoutId: wk!.id, exerciseId: benchId, exerciseOrder: 0, setNo: 3, weightKg: s.bench.toFixed(2), reps: 7, tag: 'working', completed: true },
            { userId, workoutId: wk!.id, exerciseId: dipsId, exerciseOrder: 1, setNo: 1, weightKg: '0.00', reps: 8, tag: 'warmup', completed: true },
            { userId, workoutId: wk!.id, exerciseId: dipsId, exerciseOrder: 1, setNo: 2, weightKg: s.dips.toFixed(2), reps: 8, tag: 'working', completed: true, isPr: s.pr, prTypes: s.pr ? ['weight', '1rm'] : null },
            { userId, workoutId: wk!.id, exerciseId: dipsId, exerciseOrder: 1, setNo: 3, weightKg: s.dips.toFixed(2), reps: 7, tag: 'failure', completed: true },
          ]);
        }
      }
    }
  }
}

// Run when invoked directly via CLI
if (process.argv[1]?.includes('seed')) {
  const includeDemo = process.argv.includes('--demo');
  const targetUserId = process.env.SEED_USER_ID || DEV_USER_ID;
  seedUser(targetUserId, includeDemo)
    .then(() => {
      console.log(`[db:seed] Seeded starter data${includeDemo ? ' (+ 14d demo)' : ''} for user ${targetUserId}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[db:seed] Failed:', err);
      process.exit(1);
    });
}
