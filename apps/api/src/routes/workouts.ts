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
import { isPgErrorCode, parseJsonBody, parseUuidParam } from '../lib/http.js';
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

  const [allExerciseRows, templateRows, activeWorkoutRows, completedRows, latestBwRows] =
    await Promise.all([
      db
        .select()
        .from(exercises)
        .where(eq(exercises.userId, userId))
        .orderBy(asc(exercises.muscleGroup), asc(exercises.name)),
      db
        .select()
        .from(workoutTemplates)
        .where(eq(workoutTemplates.userId, userId))
        .orderBy(asc(workoutTemplates.position), asc(workoutTemplates.createdAt)),
      db
        .select()
        .from(workouts)
        .where(and(eq(workouts.userId, userId), eq(workouts.status, 'in_progress')))
        .orderBy(desc(workouts.startedAt))
        .limit(1),
      db
        .select()
        .from(workouts)
        .where(and(eq(workouts.userId, userId), eq(workouts.status, 'completed')))
        .orderBy(desc(workouts.date), desc(workouts.startedAt))
        .limit(40),
      db
        .select({ bodyweightKg: dailyLogs.bodyweightKg })
        .from(dailyLogs)
        .where(and(eq(dailyLogs.userId, userId), isNotNull(dailyLogs.bodyweightKg)))
        .orderBy(desc(dailyLogs.date))
        .limit(1),
    ]);

  const exerciseRows = allExerciseRows.filter((e) => !e.archived);
  const activeRow = activeWorkoutRows[0] ?? null;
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
  const exerciseMap = new Map(allExerciseRows.map((e) => [e.id, e]));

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
  const parsed = await parseJsonBody(c, createExerciseSchema, {
    invalidMessage: 'Invalid exercise payload',
  });
  if (!parsed.ok) return parsed.response;
  const db = getDb();
  try {
    const [created] = await db
      .insert(exercises)
      .values({ ...parsed.data, userId })
      .returning();
    return c.json({ exercise: created }, 201);
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }
});

workoutRoutes.post('/workout-templates', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonBody(c, createWorkoutTemplateSchema, {
    invalidMessage: 'Invalid template payload',
  });
  if (!parsed.ok) return parsed.response;
  const db = getDb();

  const uniqueExIds = Array.from(new Set(parsed.data.exercisesJson.map((e) => e.exercise_id)));
  if (uniqueExIds.length > 0) {
    const ownedExercises = await db
      .select({ id: exercises.id })
      .from(exercises)
      .where(and(eq(exercises.userId, userId), inArray(exercises.id, uniqueExIds)));
    if (ownedExercises.length !== uniqueExIds.length) {
      return c.json({ error: 'Template references an invalid exercise_id' }, 400);
    }
  }

  let position = parsed.data.position;
  if (position === undefined) {
    const [row] = await db
      .select({ maxPos: sql<number>`COALESCE(MAX(${workoutTemplates.position}), 0)` })
      .from(workoutTemplates)
      .where(eq(workoutTemplates.userId, userId));
    position = Number(row?.maxPos ?? 0) + 1000;
  }

  try {
    const [created] = await db
      .insert(workoutTemplates)
      .values({
        ...parsed.data,
        userId,
        position,
      })
      .returning();
    return c.json({ template: created }, 201);
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }
});

workoutRoutes.delete('/workout-templates/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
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
  const parsed = await parseJsonBody(c, startWorkoutSchema, {
    invalidMessage: 'Invalid start workout payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const settings = await getOrCreateSettings(userId);
  const date = parsed.data.date || getLogicalDate(new Date(), settings.dayResetHour);

  // Verify template ownership & exercise references before creating workout
  let templateRow: typeof workoutTemplates.$inferSelect | null = null;
  if (parsed.data.templateId) {
    const [tpl] = await db
      .select()
      .from(workoutTemplates)
      .where(
        and(eq(workoutTemplates.id, parsed.data.templateId), eq(workoutTemplates.userId, userId)),
      );
    if (!tpl) {
      return c.json({ error: 'Invalid templateId' }, 400);
    }
    const uniqueExIds = Array.from(new Set(tpl.exercisesJson.map((e) => e.exercise_id)));
    if (uniqueExIds.length > 0) {
      const owned = await db
        .select({ id: exercises.id })
        .from(exercises)
        .where(and(eq(exercises.userId, userId), inArray(exercises.id, uniqueExIds)));
      if (owned.length !== uniqueExIds.length) {
        return c.json({ error: 'Template references unavailable exercise' }, 400);
      }
    }
    templateRow = tpl;
  }

  // Auto-prefill bodyweight from latest non-null daily_logs if omitted
  let bw = parsed.data.bodyweightKg ?? null;
  if (bw === null) {
    const [latestBw] = await db
      .select({ bodyweightKg: dailyLogs.bodyweightKg })
      .from(dailyLogs)
      .where(and(eq(dailyLogs.userId, userId), isNotNull(dailyLogs.bodyweightKg)))
      .orderBy(desc(dailyLogs.date))
      .limit(1);
    if (latestBw?.bodyweightKg != null) bw = Number(latestBw.bodyweightKg);
  }

  let created: typeof workouts.$inferSelect;
  try {
    created = await db.transaction(async (tx) => {
      const [wk] = await tx
        .insert(workouts)
        .values({
          id: parsed.data.id,
          userId,
          date,
          templateId: templateRow?.id ?? null,
          status: 'in_progress',
          startedAt: new Date(),
          bodyweightKg: bw != null ? bw.toFixed(2) : null,
          notes: parsed.data.notes,
        })
        .returning();

      if (templateRow && templateRow.exercisesJson.length > 0) {
        const toInsert: Array<typeof workoutSets.$inferInsert> = [];
        templateRow.exercisesJson.forEach((entry, exIdx) => {
          for (let sNo = 1; sNo <= entry.default_sets; sNo++) {
            toInsert.push({
              userId,
              workoutId: wk!.id,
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
          await tx.insert(workoutSets).values(toInsert);
        }
      }
      return wk!;
    });
  } catch (err) {
    if (isPgErrorCode(err, '23505')) {
      return c.json({ error: 'Resource with this id already exists' }, 409);
    }
    throw err;
  }

  const [formatted, ghosts] = await Promise.all([
    formatWorkoutWithSets(userId, created),
    buildExerciseGhosts(userId, created.id),
  ]);
  return c.json({ workout: formatted, ghosts }, 201);
});

workoutRoutes.patch('/workouts/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const parsed = await parseJsonBody(c, updateWorkoutSchema, {
    invalidMessage: 'Invalid workout update payload',
  });
  if (!parsed.ok) return parsed.response;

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
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const workoutId = idRes.id;
  const parsed = await parseJsonBody(c, upsertWorkoutSetSchema, {
    invalidMessage: 'Invalid workout set payload',
  });
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const d = parsed.data;
  const [wkRows, exRows] = await Promise.all([
    db
      .select({ id: workouts.id })
      .from(workouts)
      .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId))),
    db
      .select({ id: exercises.id })
      .from(exercises)
      .where(and(eq(exercises.id, d.exerciseId), eq(exercises.userId, userId))),
  ]);
  if (!wkRows[0]) return c.json({ error: 'Workout not found' }, 404);
  if (!exRows[0]) return c.json({ error: 'Invalid exerciseId' }, 400);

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
        setWhere: and(eq(workoutSets.userId, userId), eq(workoutSets.workoutId, workoutId)),
      })
      .returning();
    if (!saved) {
      return c.json({ error: 'Workout set not found' }, 404);
    }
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
  const workoutRes = parseUuidParam(c, 'id');
  if (!workoutRes.ok) return workoutRes.response;
  const setRes = parseUuidParam(c, 'setId');
  if (!setRes.ok) return setRes.response;
  const workoutId = workoutRes.id;
  const setId = setRes.id;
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
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const parsed = await parseJsonBody(c, finishWorkoutSchema, {
    allowEmpty: true,
    invalidMessage: 'Invalid finish payload',
  });
  if (!parsed.ok) return parsed.response;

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

  const summary = await db.transaction(async (tx) => {
    // Delete uncompleted placeholder sets before finalizing
    await tx
      .delete(workoutSets)
      .where(
        and(
          eq(workoutSets.workoutId, id),
          eq(workoutSets.userId, userId),
          eq(workoutSets.completed, false),
        ),
      );

    // Clear stale PR flags if re-finishing an already completed workout
    if (wk.status === 'completed') {
      await tx
        .update(workoutSets)
        .set({ isPr: false, prTypes: null, updatedAt: now })
        .where(and(eq(workoutSets.workoutId, id), eq(workoutSets.userId, userId)));
    }

    const [currentSets, allPriorWorkouts, exerciseRows] = await Promise.all([
      tx
        .select()
        .from(workoutSets)
        .where(and(eq(workoutSets.workoutId, id), eq(workoutSets.userId, userId)))
        .orderBy(asc(workoutSets.exerciseOrder), asc(workoutSets.setNo)),
      tx
        .select({ id: workouts.id, bodyweightKg: workouts.bodyweightKg })
        .from(workouts)
        .where(
          and(eq(workouts.userId, userId), eq(workouts.status, 'completed'), ne(workouts.id, id)),
        ),
      tx.select().from(exercises).where(eq(exercises.userId, userId)),
    ]);

    const exerciseMap = new Map(exerciseRows.map((e) => [e.id, e]));
    const priorWorkoutBw = new Map(
      allPriorWorkouts.map((w) => [w.id, w.bodyweightKg != null ? Number(w.bodyweightKg) : null]),
    );

    const priorSetsRaw =
      allPriorWorkouts.length > 0
        ? await tx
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
        await tx
          .update(workoutSets)
          .set({ isPr: true, prTypes, updatedAt: now })
          .where(and(eq(workoutSets.id, s.id), eq(workoutSets.userId, userId)));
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

    const [finished] = await tx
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
      .returning();

    const workoutHabits = await tx
      .select()
      .from(habits)
      .where(
        and(eq(habits.userId, userId), eq(habits.active, true), eq(habits.autoSource, 'workout')),
      );

    for (const h of workoutHabits) {
      const target = Number(h.targetValue ?? 1);
      await tx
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
          setWhere: eq(habitLogs.userId, userId),
        });
    }

    return {
      workoutId: finished!.id,
      date: finished!.date,
      durationMins,
      totalSets: currentSets.length,
      totalVolumeKg: Math.round(totalVolumeKg),
      prsHit,
    };
  });

  return c.json({ summary });
});

workoutRoutes.delete('/workouts/:id', async (c) => {
  const userId = c.get('userId');
  const idRes = parseUuidParam(c, 'id');
  if (!idRes.ok) return idRes.response;
  const id = idRes.id;
  const db = getDb();
  const [deleted] = await db
    .delete(workouts)
    .where(and(eq(workouts.id, id), eq(workouts.userId, userId)))
    .returning();
  if (!deleted) return c.json({ error: 'Workout not found' }, 404);
  return c.json({ ok: true });
});
