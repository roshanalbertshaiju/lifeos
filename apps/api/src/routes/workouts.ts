import { Hono } from 'hono';
import { and, asc, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import {
  computeEffectiveLoadKg,
  createExerciseSchema,
  createWorkoutTemplateSchema,
  dailyLogs,
  evaluateSetPRs,
  exercises,
  extractWorkingGhostSets,
  finishWorkoutSchema,
  getLogicalDate,
  habitLogs,
  habits,
  startWorkoutSchema,
  updateWorkoutSchema,
  upsertWorkoutSetSchema,
  workouts,
  workoutSets,
  workoutTemplates,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';
import { getOrCreateSettings } from './settings.js';

export const workoutRoutes = new Hono<{ Variables: AuthVariables }>();

export interface GhostSetDto {
  setNo: number;
  weightKg: number | null;
  reps: number | null;
  durationSec: number | null;
  tag: 'warmup' | 'working' | 'failure';
}

function computeExerciseGhostsFromData(
  completedWorkouts: Array<{ id: string }>,
  completedSets: Array<typeof workoutSets.$inferSelect>,
): Record<string, GhostSetDto[]> {
  if (completedWorkouts.length === 0) return {};

  const workoutOrder = new Map(completedWorkouts.map((w, i) => [w.id, i]));
  const bestWorkoutByExercise = new Map<string, { order: number; workoutId: string }>();
  const setsByExWorkout = new Map<string, typeof completedSets>();

  for (const s of completedSets) {
    const order = workoutOrder.get(s.workoutId);
    if (order === undefined) continue;
    const key = `${s.exerciseId}:${s.workoutId}`;
    const list = setsByExWorkout.get(key) ?? [];
    list.push(s);
    setsByExWorkout.set(key, list);

    const prev = bestWorkoutByExercise.get(s.exerciseId);
    if (!prev || order < prev.order) {
      bestWorkoutByExercise.set(s.exerciseId, { order, workoutId: s.workoutId });
    }
  }

  const ghosts: Record<string, GhostSetDto[]> = {};
  for (const [exerciseId, info] of bestWorkoutByExercise.entries()) {
    const rawSets = setsByExWorkout.get(`${exerciseId}:${info.workoutId}`) ?? [];
    const working = extractWorkingGhostSets(rawSets);
    ghosts[exerciseId] = working.map((s) => ({
      setNo: s.setNo,
      weightKg: s.weightKg != null ? Number(s.weightKg) : null,
      reps: s.reps,
      durationSec: s.durationSec,
      tag: s.tag,
    }));
  }

  return ghosts;
}

async function buildExerciseGhosts(
  userId: string,
  excludeWorkoutId?: string,
): Promise<Record<string, GhostSetDto[]>> {
  const db = getDb();
  const completedWorkouts = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(
      excludeWorkoutId
        ? and(eq(workouts.userId, userId), eq(workouts.status, 'completed'), ne(workouts.id, excludeWorkoutId))
        : and(eq(workouts.userId, userId), eq(workouts.status, 'completed')),
    )
    .orderBy(desc(workouts.date), desc(workouts.startedAt))
    .limit(40);

  if (completedWorkouts.length === 0) return {};

  const workoutIds = completedWorkouts.map((w) => w.id);
  const allSets = await db
    .select()
    .from(workoutSets)
    .where(
      and(
        eq(workoutSets.userId, userId),
        eq(workoutSets.completed, true),
        inArray(workoutSets.workoutId, workoutIds),
      ),
    );

  return computeExerciseGhostsFromData(completedWorkouts, allSets);
}

async function formatWorkoutWithSets(userId: string, workoutRow: typeof workouts.$inferSelect) {
  const db = getDb();
  const sets = await db
    .select()
    .from(workoutSets)
    .where(and(eq(workoutSets.workoutId, workoutRow.id), eq(workoutSets.userId, userId)))
    .orderBy(asc(workoutSets.exerciseOrder), asc(workoutSets.setNo));

  return {
    ...workoutRow,
    bodyweightKg: workoutRow.bodyweightKg != null ? Number(workoutRow.bodyweightKg) : null,
    sets: sets.map((s) => ({
      ...s,
      weightKg: s.weightKg != null ? Number(s.weightKg) : null,
    })),
  };
}

workoutRoutes.get('/workouts/overview', async (c) => {
  const userId = c.get('userId');
  const db = getDb();

  const [exerciseRows, templateRows, workoutRows, latestBwRows] = await Promise.all([
    db
      .select()
      .from(exercises)
      .where(and(eq(exercises.userId, userId), eq(exercises.archived, false)))
      .orderBy(asc(exercises.muscleGroup), asc(exercises.name)),
    db
      .select()
      .from(workoutTemplates)
      .where(eq(workoutTemplates.userId, userId))
      .orderBy(asc(workoutTemplates.position), asc(workoutTemplates.createdAt)),
    db
      .select()
      .from(workouts)
      .where(eq(workouts.userId, userId))
      .orderBy(desc(workouts.date), desc(workouts.startedAt))
      .limit(40),
    db
      .select({ bodyweightKg: dailyLogs.bodyweightKg })
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, userId), isNotNull(dailyLogs.bodyweightKg)))
      .orderBy(desc(dailyLogs.date))
      .limit(1),
  ]);

  const activeRow = workoutRows.find((w) => w.status === 'in_progress') ?? null;
  const completedRows = workoutRows.filter((w) => w.status === 'completed');
  const completedIds = completedRows.map((w) => w.id);

  // Fetch active workout sets and completed workout sets in a single parallel round-trip
  const [activeWorkout, allCompletedSets] = await Promise.all([
    activeRow ? formatWorkoutWithSets(userId, activeRow) : Promise.resolve(null),
    completedIds.length > 0
      ? db
          .select()
          .from(workoutSets)
          .where(
            and(
              eq(workoutSets.userId, userId),
              eq(workoutSets.completed, true),
              inArray(workoutSets.workoutId, completedIds),
            ),
          )
      : Promise.resolve([]),
  ]);

  const ghosts = computeExerciseGhostsFromData(completedRows, allCompletedSets);

  // Compute last performed date per template + recent session summaries
  const lastPerformedByTemplate = new Map<string, string>();
  for (const w of completedRows) {
    if (w.templateId && !lastPerformedByTemplate.has(w.templateId)) {
      lastPerformedByTemplate.set(w.templateId, w.date);
    }
  }

  const setsByWorkout = new Map<string, typeof allCompletedSets>();
  for (const s of allCompletedSets) {
    const arr = setsByWorkout.get(s.workoutId) ?? [];
    arr.push(s);
    setsByWorkout.set(s.workoutId, arr);
  }

  const templateMap = new Map(templateRows.map((t) => [t.id, t.name]));
  const exerciseMap = new Map(exerciseRows.map((e) => [e.id, e]));

  const recentSessions = completedRows.slice(0, 10).map((w) => {
    const wSets = setsByWorkout.get(w.id) ?? [];
    const bw = w.bodyweightKg != null ? Number(w.bodyweightKg) : 0;
    let totalVolumeKg = 0;
    let prCount = 0;
    for (const s of wSets) {
      if (s.isPr) prCount++;
      if (s.tag === 'warmup') continue;
      const ex = exerciseMap.get(s.exerciseId);
      const eff = computeEffectiveLoadKg(
        ex?.type ?? 'weighted',
        s.weightKg != null ? Number(s.weightKg) : 0,
        bw,
      );
      totalVolumeKg += eff * (s.reps ?? 0);
    }
    return {
      id: w.id,
      date: w.date,
      templateName: w.templateId ? (templateMap.get(w.templateId) ?? 'Custom Workout') : 'Freestyle Workout',
      durationMins: w.durationMins,
      bodyweightKg: w.bodyweightKg != null ? Number(w.bodyweightKg) : null,
      setCount: wSets.length,
      totalVolumeKg: Math.round(totalVolumeKg),
      prCount,
      notes: w.notes,
    };
  });

  const latestBodyweight = latestBwRows[0]?.bodyweightKg ?? null;

  return c.json({
    activeWorkout,
    ghosts,
    exercises: exerciseRows,
    templates: templateRows.map((t) => ({
      ...t,
      lastPerformed: lastPerformedByTemplate.get(t.id) ?? null,
    })),
    recentSessions,
    latestBodyweightKg: latestBodyweight != null ? Number(latestBodyweight) : null,
  });
});

workoutRoutes.post('/exercises', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = createExerciseSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid exercise payload', issues: parsed.error.issues }, 400);
  }
  const db = getDb();
  const [created] = await db
    .insert(exercises)
    .values({ ...parsed.data, userId })
    .returning();
  return c.json({ exercise: created }, 201);
});

workoutRoutes.post('/workout-templates', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = createWorkoutTemplateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid template payload', issues: parsed.error.issues }, 400);
  }
  const db = getDb();
  let position = parsed.data.position;
  if (position === undefined) {
    const [row] = await db
      .select({ maxPos: sql<number>`COALESCE(MAX(${workoutTemplates.position}), 0)` })
      .from(workoutTemplates)
      .where(eq(workoutTemplates.userId, userId));
    position = Number(row?.maxPos ?? 0) + 1000;
  }

  const [created] = await db
    .insert(workoutTemplates)
    .values({
      ...parsed.data,
      userId,
      position,
    })
    .returning();
  return c.json({ template: created }, 201);
});

workoutRoutes.delete('/workout-templates/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const db = getDb();
  const [deleted] = await db
    .delete(workoutTemplates)
    .where(and(eq(workoutTemplates.id, id), eq(workoutTemplates.userId, userId)))
    .returning();
  if (!deleted) return c.json({ error: 'Template not found' }, 404);
  return c.json({ ok: true });
});

workoutRoutes.post('/workouts/start', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json();
  const parsed = startWorkoutSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid start workout payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const settings = await getOrCreateSettings(userId);
  const date = parsed.data.date || getLogicalDate(new Date(), settings.dayResetHour);

  // Auto-prefill bodyweight from latest daily_logs if omitted
  let bw = parsed.data.bodyweightKg ?? null;
  if (bw === null) {
    const recentLogs = await db
      .select({ bodyweightKg: dailyLogs.bodyweightKg })
      .from(dailyLogs)
      .where(eq(dailyLogs.userId, userId))
      .orderBy(desc(dailyLogs.date))
      .limit(10);
    const latest = recentLogs.find((r) => r.bodyweightKg !== null)?.bodyweightKg;
    if (latest != null) bw = Number(latest);
  }

  const [created] = await db
    .insert(workouts)
    .values({
      id: parsed.data.id,
      userId,
      date,
      templateId: parsed.data.templateId ?? null,
      status: 'in_progress',
      startedAt: new Date(),
      bodyweightKg: bw != null ? bw.toFixed(2) : null,
      notes: parsed.data.notes,
    })
    .returning();

  // Pre-seed placeholder sets from template if templateId provided
  if (parsed.data.templateId) {
    const [tpl] = await db
      .select()
      .from(workoutTemplates)
      .where(and(eq(workoutTemplates.id, parsed.data.templateId), eq(workoutTemplates.userId, userId)));

    if (tpl && tpl.exercisesJson.length > 0) {
      const toInsert: Array<typeof workoutSets.$inferInsert> = [];
      tpl.exercisesJson.forEach((entry, exIdx) => {
        for (let sNo = 1; sNo <= entry.default_sets; sNo++) {
          toInsert.push({
            userId,
            workoutId: created!.id,
            exerciseId: entry.exercise_id,
            exerciseOrder: exIdx,
            setNo: sNo,
            supersetGroup: entry.superset_group ?? null,
            tag: 'working',
            completed: false,
          });
        }
      });
      if (toInsert.length > 0) {
        await db.insert(workoutSets).values(toInsert);
      }
    }
  }

  const [formatted, ghosts] = await Promise.all([
    formatWorkoutWithSets(userId, created!),
    buildExerciseGhosts(userId, created!.id),
  ]);
  return c.json({ workout: formatted, ghosts }, 201);
});

workoutRoutes.patch('/workouts/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const body = await c.req.json();
  const parsed = updateWorkoutSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid workout update payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.bodyweightKg !== undefined) {
    patch.bodyweightKg = parsed.data.bodyweightKg === null ? null : parsed.data.bodyweightKg.toFixed(2);
  }
  if (parsed.data.notes !== undefined) patch.notes = parsed.data.notes;

  const [updated] = await db
    .update(workouts)
    .set(patch)
    .where(and(eq(workouts.id, id), eq(workouts.userId, userId)))
    .returning();

  if (!updated) return c.json({ error: 'Workout not found' }, 404);
  return c.json({
    workout: {
      ...updated,
      bodyweightKg: updated.bodyweightKg != null ? Number(updated.bodyweightKg) : null,
    },
  });
});

workoutRoutes.put('/workouts/:id/sets', async (c) => {
  const userId = c.get('userId');
  const workoutId = c.req.param('id');
  const body = await c.req.json();
  const parsed = upsertWorkoutSetSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid workout set payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const [wk] = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)));
  if (!wk) return c.json({ error: 'Workout not found' }, 404);

  const d = parsed.data;
  const payload = {
    exerciseId: d.exerciseId,
    exerciseOrder: d.exerciseOrder,
    setNo: d.setNo,
    supersetGroup: d.supersetGroup ?? null,
    weightKg: d.weightKg != null ? d.weightKg.toFixed(2) : null,
    reps: d.reps ?? null,
    durationSec: d.durationSec ?? null,
    tag: d.tag,
    completed: d.completed,
    updatedAt: new Date(),
  };

  let saved;
  if (d.id) {
    [saved] = await db
      .insert(workoutSets)
      .values({ id: d.id, userId, workoutId, ...payload })
      .onConflictDoUpdate({
        target: workoutSets.id,
        set: payload,
      })
      .returning();
  } else {
    [saved] = await db
      .insert(workoutSets)
      .values({ userId, workoutId, ...payload })
      .returning();
  }

  return c.json({
    set: { ...saved!, weightKg: saved!.weightKg != null ? Number(saved!.weightKg) : null },
  });
});

workoutRoutes.delete('/workouts/:id/sets/:setId', async (c) => {
  const userId = c.get('userId');
  const workoutId = c.req.param('id');
  const setId = c.req.param('setId');
  const db = getDb();

  await db
    .delete(workoutSets)
    .where(
      and(
        eq(workoutSets.id, setId),
        eq(workoutSets.workoutId, workoutId),
        eq(workoutSets.userId, userId),
      ),
    );
  return c.json({ ok: true });
});

workoutRoutes.post('/workouts/:id/finish', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const parsed = finishWorkoutSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid finish payload', issues: parsed.error.issues }, 400);
  }

  const db = getDb();
  const [wk] = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.userId, userId)));
  if (!wk) return c.json({ error: 'Workout not found' }, 404);

  const now = new Date();
  const computedMins = Math.max(1, Math.round((now.getTime() - wk.startedAt.getTime()) / 60_000));
  const durationMins = parsed.data.durationMins ?? computedMins;
  const bw =
    parsed.data.bodyweightKg !== undefined
      ? parsed.data.bodyweightKg
      : wk.bodyweightKg != null
        ? Number(wk.bodyweightKg)
        : null;

  // Delete uncompleted placeholder sets before finalizing
  await db
    .delete(workoutSets)
    .where(
      and(
        eq(workoutSets.workoutId, id),
        eq(workoutSets.userId, userId),
        eq(workoutSets.completed, false),
      ),
    );

  // Load completed sets of this workout + historical completed sets for PR evaluation
  const [currentSets, allPriorWorkouts, exerciseRows] = await Promise.all([
    db
      .select()
      .from(workoutSets)
      .where(and(eq(workoutSets.workoutId, id), eq(workoutSets.userId, userId)))
      .orderBy(asc(workoutSets.exerciseOrder), asc(workoutSets.setNo)),
    db
      .select({ id: workouts.id, bodyweightKg: workouts.bodyweightKg })
      .from(workouts)
      .where(
        and(eq(workouts.userId, userId), eq(workouts.status, 'completed'), ne(workouts.id, id)),
      ),
    db.select().from(exercises).where(eq(exercises.userId, userId)),
  ]);

  const exerciseMap = new Map(exerciseRows.map((e) => [e.id, e]));
  const priorWorkoutBw = new Map(
    allPriorWorkouts.map((w) => [w.id, w.bodyweightKg != null ? Number(w.bodyweightKg) : null]),
  );

  const priorSetsRaw =
    allPriorWorkouts.length > 0
      ? await db
          .select()
          .from(workoutSets)
          .where(
            and(
              eq(workoutSets.userId, userId),
              eq(workoutSets.completed, true),
              ne(workoutSets.workoutId, id),
            ),
          )
      : [];

  const historyByEx = new Map<
    string,
    Array<{
      weightKg: number | null;
      reps: number | null;
      durationSec: number | null;
      tag: 'warmup' | 'working' | 'failure';
      bodyweightKg: number | null;
    }>
  >();

  for (const s of priorSetsRaw) {
    if (!priorWorkoutBw.has(s.workoutId)) continue;
    const arr = historyByEx.get(s.exerciseId) ?? [];
    arr.push({
      weightKg: s.weightKg != null ? Number(s.weightKg) : null,
      reps: s.reps,
      durationSec: s.durationSec,
      tag: s.tag,
      bodyweightKg: priorWorkoutBw.get(s.workoutId) ?? null,
    });
    historyByEx.set(s.exerciseId, arr);
  }

  const prsHit: Array<{
    setId: string;
    exerciseName: string;
    weightKg: number | null;
    reps: number | null;
    durationSec: number | null;
    prTypes: string[];
  }> = [];

  let totalVolumeKg = 0;
  const prUpdates: Array<Promise<unknown>> = [];

  for (const s of currentSets) {
    const ex = exerciseMap.get(s.exerciseId);
    const exType = ex?.type ?? 'weighted';
    const wNum = s.weightKg != null ? Number(s.weightKg) : null;
    const hist = historyByEx.get(s.exerciseId) ?? [];

    const prTypes = evaluateSetPRs(
      {
        weightKg: wNum,
        reps: s.reps,
        durationSec: s.durationSec,
        tag: s.tag,
        bodyweightKg: bw,
      },
      hist,
      exType,
    );

    // Append current set to rolling history so only strictly better subsequent sets in same session also flag PR
    if (s.tag !== 'warmup') {
      const eff = computeEffectiveLoadKg(exType, wNum, bw);
      totalVolumeKg += eff * (s.reps ?? 0);
      hist.push({
        weightKg: wNum,
        reps: s.reps,
        durationSec: s.durationSec,
        tag: s.tag,
        bodyweightKg: bw,
      });
      historyByEx.set(s.exerciseId, hist);
    }

    if (prTypes.length > 0) {
      prUpdates.push(
        db
          .update(workoutSets)
          .set({ isPr: true, prTypes, updatedAt: now })
          .where(eq(workoutSets.id, s.id)),
      );
      prsHit.push({
        setId: s.id,
        exerciseName: ex?.name ?? 'Exercise',
        weightKg: wNum,
        reps: s.reps,
        durationSec: s.durationSec,
        prTypes,
      });
    }
  }

  const [[finished], workoutHabits] = await Promise.all([
    db
      .update(workouts)
      .set({
        status: 'completed',
        endedAt: now,
        durationMins,
        bodyweightKg: bw != null ? bw.toFixed(2) : null,
        notes: parsed.data.notes !== undefined ? parsed.data.notes : wk.notes,
        updatedAt: now,
      })
      .where(and(eq(workouts.id, id), eq(workouts.userId, userId)))
      .returning(),
    db
      .select()
      .from(habits)
      .where(
        and(eq(habits.userId, userId), eq(habits.active, true), eq(habits.autoSource, 'workout')),
      ),
    ...prUpdates,
  ]);

  if (workoutHabits.length > 0) {
    await Promise.all(
      workoutHabits.map((h) => {
        const target = Number(h.targetValue ?? 1);
        return db
          .insert(habitLogs)
          .values({
            userId,
            habitId: h.id,
            date: wk.date,
            value: target.toFixed(2),
            targetSnapshot: target.toFixed(2),
            completed: true,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [habitLogs.habitId, habitLogs.date],
            set: {
              value: sql`GREATEST(${habitLogs.value}, ${target.toFixed(2)}::numeric)`,
              targetSnapshot: target.toFixed(2),
              completed: true,
              updatedAt: now,
            },
          });
      }),
    );
  }

  return c.json({
    summary: {
      workoutId: finished!.id,
      date: finished!.date,
      durationMins,
      totalSets: currentSets.length,
      totalVolumeKg: Math.round(totalVolumeKg),
      prsHit,
    },
  });
});

workoutRoutes.delete('/workouts/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const db = getDb();
  const [deleted] = await db
    .delete(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.userId, userId)))
    .returning();
  if (!deleted) return c.json({ error: 'Workout not found' }, 404);
  return c.json({ ok: true });
});
