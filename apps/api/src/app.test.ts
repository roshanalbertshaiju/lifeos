import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import JSZip from 'jszip';

process.env.PGLITE_DATA_DIR = 'memory';
process.env.DEV_AUTH_BYPASS = 'true';
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_URL;

import { app } from './app.js';
import { resetTestDb } from './db/client.js';
import { seedUser } from './db/seed.js';
import { DEV_USER_ID } from './middleware/auth.js';
import {
  setCoachLiveTokenRunnerForTesting,
  setCoachModelRunnerForTesting,
} from './services/geminiCoach.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const readJson = (res: Response) => res.json() as Promise<any>;

describe('Daily OS Milestone 1 API', () => {
  beforeAll(async () => {
    await seedUser(DEV_USER_ID, false);
  });

  afterAll(async () => {
    await resetTestDb();
  });

  it('returns health status with pglite driver in local dev mode', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const data = await readJson(res);
    expect(data.ok).toBe(true);
    expect(data.driver).toBe('pglite');
    expect(data.authMode).toBe('dev-bypass');
  });

  it('aggregates Today payload with seeded habits, top3, tasks, and deadlines', async () => {
    const res = await app.request('/api/today?date=2026-12-25');
    expect(res.status).toBe(200);
    const data = await readJson(res);
    expect(data.date).toBe('2026-12-25');
    expect(data.habits.length).toBeGreaterThanOrEqual(5);
    expect(data.deadlines.length).toBeGreaterThanOrEqual(1);
  });

  it('upserts daily logs (sleep, phone, energy, scratchpad, reflection)', async () => {
    const putRes = await app.request('/api/daily-logs/2026-12-25', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sleepStart: '2026-12-24T23:30:00.000Z',
        sleepEnd: '2026-12-25T07:15:00.000Z',
        sleepQuality: 5,
        phoneMinsManual: 38,
        energyScore: 5,
        bodyweightKg: 74.1,
        scratchpadMd: '- Verify Milestone 1 API',
        reflectionWin: 'All tests passing',
      }),
    });
    expect(putRes.status).toBe(200);
    const { dailyLog } = await readJson(putRes);
    expect(dailyLog.phoneMinsManual).toBe(38);
    expect(dailyLog.energyScore).toBe(5);
    expect(dailyLog.bodyweightKg).toBe(74.1);
    expect(dailyLog.scratchpadMd).toContain('Verify Milestone 1');
  });

  it('logs binary and numeric habits cleanly', async () => {
    const habitsRes = await app.request('/api/habits');
    const { habits } = await readJson(habitsRes);
    const binaryHabit = habits.find((h: { type: string }) => h.type === 'binary');
    expect(binaryHabit).toBeTruthy();

    const logRes = await app.request(`/api/habits/${binaryHabit.id}/log`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-25', completed: true }),
    });
    expect(logRes.status).toBe(200);
    const { log } = await readJson(logRes);
    expect(log.completed).toBe(true);
    expect(log.value).toBe(1);
  });

  it('enforces Daily Top 3 cap and executes 60s Shutdown Ritual rollover', async () => {
    const date = '2026-12-27';
    const tomorrow = '2026-12-28';

    // Create 3 Top 3 tasks for date
    const createdIds: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const res = await app.request('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Top task ${i}`,
          scheduledDate: date,
          isTop3: true,
        }),
      });
      expect(res.status).toBe(201);
      const { task } = await readJson(res);
      createdIds.push(task.id);
    }

    // 4th Top 3 should be rejected with 409
    const fourth = await app.request('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Overflow task',
        scheduledDate: date,
        isTop3: true,
      }),
    });
    expect(fourth.status).toBe(409);

    // Run Shutdown Ritual: move task 1 -> tomorrow, task 2 -> backlog, task 3 -> drop
    const shutRes = await app.request('/api/shutdown', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date,
        tomorrowDate: tomorrow,
        triage: [
          { taskId: createdIds[0], action: 'tomorrow' },
          { taskId: createdIds[1], action: 'backlog' },
          { taskId: createdIds[2], action: 'drop' },
        ],
        dailyLogPatch: { phoneMinsManual: 50, energyScore: 4 },
        tomorrowTop3Ids: [createdIds[0]],
        tomorrowNewTop3Titles: ['Start Milestone 2'],
      }),
    });
    expect(shutRes.status).toBe(200);

    // Verify today marked shutdownDone and tomorrow has 2 Top 3 tasks (including rolled over task with rolloverCount=1)
    const todayCheck = await app.request(`/api/today?date=${date}`);
    const todayJson = await readJson(todayCheck);
    expect(todayJson.dailyLog.shutdownDone).toBe(true);
    expect(todayJson.dailyLog.phoneMinsManual).toBe(50);

    const tomorrowCheck = await app.request(`/api/today?date=${tomorrow}`);
    const tomorrowJson = await readJson(tomorrowCheck);
    expect(tomorrowJson.top3.length).toBe(2);
    const rolled = tomorrowJson.top3.find((t: { id: string }) => t.id === createdIds[0]);
    expect(rolled.rolloverCount).toBe(1);
  });

  it('logs a focus session and auto-updates focus_mins linked habit', async () => {
    const res = await app.request('/api/focus-sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startedAt: '2026-12-25T10:00:00.000Z',
        durationMins: 50,
        mode: 'pomodoro',
        note: 'Deep backend work',
      }),
    });
    expect(res.status).toBe(201);

    const todayRes = await app.request('/api/today?date=2026-12-25');
    const todayData = await readJson(todayRes);
    expect(todayData.todayFocusMins).toBeGreaterThanOrEqual(50);
    const deepWorkHabit = todayData.habits.find((h: { autoSource: string }) => h.autoSource === 'focus_mins');
    expect(deepWorkHabit.log.value).toBeGreaterThanOrEqual(50);
  });

  it('supports projects CRUD, weekly/monthly targets, task reorder, and recurring task spawning', async () => {
    // Create project
    const projRes = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Milestone 2 Launch',
        category: 'Work',
        deadline: '2026-12-31',
      }),
    });
    expect(projRes.status).toBe(201);
    const { project } = await readJson(projRes);

    // Create recurring task linked to project
    const tRes = await app.request('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Weekly review checklist',
        listName: 'Work',
        projectId: project.id,
        scheduledDate: '2026-12-25',
        recurrenceRule: 'weekly',
      }),
    });
    expect(tRes.status).toBe(201);
    const { task } = await readJson(tRes);

    // Complete recurring task -> should spawn next occurrence for 2027-01-01
    const doneRes = await app.request(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    });
    expect(doneRes.status).toBe(200);
    const { spawnedTask } = await readJson(doneRes);
    expect(spawnedTask).toBeTruthy();
    expect(spawnedTask.scheduledDate).toBe('2027-01-01');
    expect(spawnedTask.status).toBe('todo');

    // Reorder tasks
    const reorderRes = await app.request('/api/tasks/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ id: spawnedTask.id, position: 250 }] }),
    });
    expect(reorderRes.status).toBe(200);

    // Targets CRUD
    const targetRes = await app.request('/api/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Ship Milestone 2',
        periodType: 'weekly',
        periodKey: '2026-W52',
      }),
    });
    expect(targetRes.status).toBe(201);
    const { target } = await readJson(targetRes);

    const listTargets = await app.request('/api/targets?weekKey=2026-W52&monthKey=2026-12');
    const targetsData = await readJson(listTargets);
    expect(targetsData.weekly.some((x: { id: string }) => x.id === target.id)).toBe(true);
  });

  it('tracks Library progress, auto-fulfills reading habit, and searches Vault + Scratchpads', async () => {
    const createLib = await app.request('/api/library', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'The Pragmatic Programmer',
        author: 'Hunt & Thomas',
        type: 'book',
        status: 'reading',
        progressCurrent: 10,
        progressTotal: 350,
        progressUnit: 'pages',
      }),
    });
    expect(createLib.status).toBe(201);
    const { item } = await readJson(createLib);

    const progRes = await app.request(`/api/library/${item.id}/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: 15, date: '2026-12-25' }),
    });
    expect(progRes.status).toBe(200);
    const { item: updatedItem } = await readJson(progRes);
    expect(updatedItem.progressCurrent).toBe(25);

    // Verify reading auto-linked habit was auto-completed on 2026-12-25
    const todayRes = await app.request('/api/today?date=2026-12-25');
    const todayData = await readJson(todayRes);
    const readHabit = todayData.habits.find((h: { autoSource: string }) => h.autoSource === 'reading');
    expect(readHabit.log?.completed).toBe(true);

    // Create Vault note & search across both Vault notes and Daily Scratchpads
    const vRes = await app.request('/api/vault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Unique Milestone Two Signal',
        contentMd: 'Searchable knowledge artifact',
        tags: ['knowledge', 'm2'],
        pinned: true,
      }),
    });
    expect(vRes.status).toBe(201);

    const searchVault = await app.request('/api/vault?q=Milestone');
    const searchData = await readJson(searchVault);
    expect(searchData.notes.some((n: { title: string }) => n.title.includes('Unique Milestone Two'))).toBe(true);
    expect(searchData.scratchpads.some((s: { scratchpadMd: string }) => s.scratchpadMd.includes('Milestone'))).toBe(true);
  });

  it('logs a workout from template, detects PRs excluding warmups, auto-syncs workout habit, and serves Insights + Export ZIP', async () => {
    const overviewRes = await app.request('/api/workouts/overview');
    expect(overviewRes.status).toBe(200);
    const overview = await readJson(overviewRes);
    const pushTpl = overview.templates.find((t: { name: string }) => t.name === 'Push A');
    const bench = overview.exercises.find((e: { name: string }) => e.name === 'Bench Press');
    expect(pushTpl).toBeTruthy();
    expect(bench).toBeTruthy();

    // Baseline workout 1 (so workout 2 can break a PR against it)
    const start1 = await app.request('/api/workouts/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-20', templateId: pushTpl.id }),
    });
    expect(start1.status).toBe(201);
    const w1 = (await readJson(start1)).workout;

    await app.request(`/api/workouts/${w1.id}/sets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exerciseId: bench.id,
        exerciseOrder: 0,
        setNo: 1,
        weightKg: 80,
        reps: 8,
        tag: 'working',
        completed: true,
      }),
    });
    const fin1 = await app.request(`/api/workouts/${w1.id}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationMins: 45 }),
    });
    expect(fin1.status).toBe(200);

    // Workout 2: verify ghost history returns 80kg x 8, then beat it with 85kg x 8 (PR!)
    const start2 = await app.request('/api/workouts/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-25', templateId: pushTpl.id }),
    });
    expect(start2.status).toBe(201);
    const start2Data = await readJson(start2);
    expect(start2Data.ghosts[bench.id][0].weightKg).toBe(80);

    // Warmup set at 90kg should NOT trigger PR, working set at 85kg x 8 SHOULD trigger PR
    await app.request(`/api/workouts/${start2Data.workout.id}/sets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exerciseId: bench.id,
        exerciseOrder: 0,
        setNo: 1,
        weightKg: 90,
        reps: 5,
        tag: 'warmup',
        completed: true,
      }),
    });
    await app.request(`/api/workouts/${start2Data.workout.id}/sets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exerciseId: bench.id,
        exerciseOrder: 0,
        setNo: 2,
        weightKg: 85,
        reps: 8,
        tag: 'working',
        completed: true,
      }),
    });

    const fin2 = await app.request(`/api/workouts/${start2Data.workout.id}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationMins: 50 }),
    });
    expect(fin2.status).toBe(200);
    const { summary } = await readJson(fin2);
    expect(summary.prsHit.length).toBe(1);
    expect(summary.prsHit[0].weightKg).toBe(85);
    expect(summary.prsHit[0].prTypes).toContain('weight');

    // Verify auto-linked Train habit was checked off on 2026-12-25
    const todayRes = await app.request('/api/today?date=2026-12-25');
    const todayData = await readJson(todayRes);
    const trainHabit = todayData.habits.find((h: { autoSource: string }) => h.autoSource === 'workout');
    expect(trainHabit.log?.completed).toBe(true);

    // Insights endpoint check
    const insightsRes = await app.request(`/api/insights?range=30d&exerciseId=${bench.id}`);
    expect(insightsRes.status).toBe(200);
    const insights = await readJson(insightsRes);
    expect(insights.sleep.series.length).toBe(30);
    expect(insights.phoneVsFocus.source).toBe('manual');
    expect(insights.strength.series.length).toBeGreaterThanOrEqual(2);
    expect(insights.weeklyReview.workoutsCompleted).toBeGreaterThanOrEqual(1);

    // Export ZIP endpoint check
    const exportRes = await app.request('/api/export');
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('Content-Type')).toContain('application/zip');
    const buf = new Uint8Array(await exportRes.arrayBuffer());
    // ZIP magic bytes: PK\x03\x04
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  });

  it('tracks active bedtime across Today & Shutdown and clears it on morning wake check-in', async () => {
    const nightDate = '2026-12-29';
    const morningDate = '2026-12-30';

    // Commit shutdown while marking "Going to sleep" at 23:15 for morningDate
    const shutRes = await app.request('/api/shutdown', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: nightDate,
        tomorrowDate: morningDate,
        triage: [],
        tomorrowTop3Ids: [],
        tomorrowNewTop3Titles: [],
        sleepStart: '2026-12-29T23:15:00.000Z',
        sleepTargetDate: morningDate,
      }),
    });
    expect(shutRes.status).toBe(200);

    // Viewing nightDate immediately exposes activeSleep
    const nightTodayRes = await app.request(`/api/today?date=${nightDate}`);
    const nightToday = await readJson(nightTodayRes);
    expect(nightToday.activeSleep).toEqual({
      date: morningDate,
      sleepStart: '2026-12-29T23:15:00.000Z',
    });

    // Next morning on morningDate also exposes activeSleep until wake-up is logged
    const morningBeforeRes = await app.request(`/api/today?date=${morningDate}`);
    const morningBefore = await readJson(morningBeforeRes);
    expect(morningBefore.activeSleep).toEqual({
      date: morningDate,
      sleepStart: '2026-12-29T23:15:00.000Z',
    });

    // Morning wake-up check-in saves sleepEnd + sleepQuality + waterMl
    const wakeRes = await app.request(`/api/daily-logs/${morningDate}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sleepStart: '2026-12-29T23:15:00.000Z',
        sleepEnd: '2026-12-30T07:05:00.000Z',
        sleepQuality: 4,
        waterMl: 2500,
      }),
    });
    expect(wakeRes.status).toBe(200);

    const morningAfterRes = await app.request(`/api/today?date=${morningDate}`);
    const morningAfter = await readJson(morningAfterRes);
    expect(morningAfter.activeSleep).toBeNull();
    expect(morningAfter.dailyLog.sleepQuality).toBe(4);
    expect(morningAfter.dailyLog.sleepEnd).toBe('2026-12-30T07:05:00.000Z');
    expect(morningAfter.dailyLog.waterMl).toBe(2500);
    expect(morningAfter.settings.waterTargetMl).toBe(2500);
  });

  it('serves Gemini Coach status and context-grounded multi-turn chat', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    setCoachModelRunnerForTesting(null);

    try {
      // Unconfigured check
      const unconfStatus = await app.request('/api/coach/status');
      expect(unconfStatus.status).toBe(200);
      const unconfData = await readJson(unconfStatus);
      expect(unconfData.configured).toBe(false);
      expect(unconfData.mode).toBe('unconfigured');

      const unconfChat = await app.request('/api/coach/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Plan my day', date: '2026-12-25' }),
      });
      expect(unconfChat.status).toBe(503);

      // Configured with mock runner to verify Daily OS context injection + stateful continuity
      let capturedSystemPrompt = '';
      let capturedPrevId: string | null | undefined = null;
      setCoachModelRunnerForTesting(async (params) => {
        capturedSystemPrompt = params.systemInstruction;
        capturedPrevId = params.previousInteractionId;
        return {
          text: `Grounded plan for: ${params.message}`,
          interactionId: params.previousInteractionId ? 'v1_turn_2' : 'v1_turn_1',
          usage: {
            requests: 1,
            inputTokens: 20000,
            outputTokens: 5000,
            totalTokens: 25000,
          },
        };
      });

      const statusRes = await app.request('/api/coach/status?date=2026-12-25');
      expect(statusRes.status).toBe(200);
      const statusData = await readJson(statusRes);
      expect(statusData.configured).toBe(true);
      expect(statusData.model).toBe('gemini-4-hydrogen');
      expect(statusData.usage).toBeDefined();
      expect(statusData.usage.requestsUsed).toBe(0);
      expect(statusData.usage.usedPercent).toBe(0);
      expect(statusData.usage.remainingPercent).toBe(100);
      expect(statusData.usage.status).toBe('ok');

      // Turn 1
      const turn1 = await app.request('/api/coach/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Plan my afternoon', date: '2026-12-25' }),
      });
      expect(turn1.status).toBe(200);
      const t1Data = await readJson(turn1);
      expect(t1Data.reply).toContain('Plan my afternoon');
      expect(t1Data.interactionId).toBe('v1_turn_1');
      expect(t1Data.contextDate).toBe('2026-12-25');
      expect(t1Data.contextSummary.todayFocusMins).toBeGreaterThanOrEqual(50);
      expect(t1Data.usage.requestsUsed).toBe(1);
      expect(t1Data.usage.totalTokens).toBe(25000);
      expect(t1Data.usage.usedPercent).toBe(10);
      expect(t1Data.usage.remainingPercent).toBe(90);
      expect(t1Data.usage.status).toBe('ok');
      expect(capturedSystemPrompt).toContain('LIVE DAILY OS SNAPSHOT');
      expect(capturedSystemPrompt).toContain('Unique Milestone Two Signal');
      expect(capturedSystemPrompt).toContain('The Pragmatic Programmer');

      // Turn 2 with previousInteractionId
      const turn2 = await app.request('/api/coach/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Which habit next?',
          date: '2026-12-25',
          previousInteractionId: t1Data.interactionId,
          history: [
            { role: 'user', content: 'Plan my afternoon' },
            { role: 'assistant', content: t1Data.reply },
          ],
        }),
      });
      expect(turn2.status).toBe(200);
      const t2Data = await readJson(turn2);
      expect(capturedPrevId).toBe('v1_turn_1');
      expect(t2Data.interactionId).toBe('v1_turn_2');
      expect(t2Data.suggestedFollowUps.length).toBeGreaterThan(0);
      expect(t2Data.usage.requestsUsed).toBe(2);
      expect(t2Data.usage.totalTokens).toBe(50000);
      expect(t2Data.usage.usedPercent).toBe(20);

      // Status persists accumulated daily usage
      const statusAfterRes = await app.request('/api/coach/status?date=2026-12-25');
      expect(statusAfterRes.status).toBe(200);
      const statusAfter = await readJson(statusAfterRes);
      expect(statusAfter.usage.requestsUsed).toBe(2);
      expect(statusAfter.usage.usedPercent).toBe(20);

      // 429 rate-limit marks usage as exhausted (100%)
      setCoachModelRunnerForTesting(async () => {
        const err = new Error('Quota exceeded') as Error & { status?: number };
        err.status = 429;
        throw err;
      });
      const rateLimitRes = await app.request('/api/coach/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Trigger limit', date: '2026-12-25' }),
      });
      expect(rateLimitRes.status).toBe(429);
      const statusLimitedRes = await app.request('/api/coach/status?date=2026-12-25');
      const statusLimited = await readJson(statusLimitedRes);
      expect(statusLimited.usage.rateLimited).toBe(true);
      expect(statusLimited.usage.usedPercent).toBe(100);
      expect(statusLimited.usage.status).toBe('exhausted');

      // Live Talk: status exposes liveModel + liveVoices
      expect(statusData.liveModel).toBe('gemini-4-live');
      expect(statusData.liveVoices).toContain('Kore');

      // Live Talk: unconfigured returns 503
      setCoachModelRunnerForTesting(null);
      setCoachLiveTokenRunnerForTesting(null);
      const unconfLive = await app.request('/api/coach/live/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: '2026-12-25', voice: 'Kore' }),
      });
      expect(unconfLive.status).toBe(503);

      // Live Talk: invalid voice rejected with 400
      let capturedLiveSystem = '';
      let capturedLiveVoice = '';
      let capturedLiveModel = '';
      setCoachLiveTokenRunnerForTesting(async (params) => {
        capturedLiveSystem = params.systemInstruction;
        capturedLiveVoice = params.voice;
        capturedLiveModel = params.model;
        return { token: 'auth_tokens/test-ephemeral-token' };
      });

      const badVoice = await app.request('/api/coach/live/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice: 'InvalidVoiceName' }),
      });
      expect(badVoice.status).toBe(400);

      // Live Talk: provisions constrained ephemeral token grounded in Daily OS + chat history
      const liveRes = await app.request('/api/coach/live/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: '2026-12-25',
          voice: 'Aoede',
          history: [{ role: 'user', content: 'Let us review my afternoon priorities.' }],
        }),
      });
      expect(liveRes.status).toBe(200);
      const liveData = await readJson(liveRes);
      expect(liveData.token).toBe('auth_tokens/test-ephemeral-token');
      expect(liveData.model).toBe('gemini-4-live');
      expect(liveData.voice).toBe('Aoede');
      expect(liveData.apiVersion).toBe('v1beta');
      expect(liveData.contextDate).toBe('2026-12-25');
      expect(liveData.contextSummary.todayFocusMins).toBeGreaterThanOrEqual(50);
      expect(capturedLiveModel).toBe('gemini-4-live');
      expect(capturedLiveVoice).toBe('Aoede');
      expect(capturedLiveSystem).toContain('LIVE DAILY OS SNAPSHOT');
      expect(capturedLiveSystem).toContain('LIVE VOICE MODE RULES');
      expect(capturedLiveSystem).toContain('end_call');
      expect(capturedLiveSystem).toContain('review my afternoon priorities');

      // Agentic Task Tools: create, list, update by title, complete, and delete
      const toolCreate = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'create_task',
          date: '2026-12-25',
          args: {
            title: 'AI Created Stretch Routine',
            listName: 'Personal',
            scheduledDate: 'today',
            isTop3: true,
          },
        }),
      });
      expect(toolCreate.status).toBe(200);
      const createdPayload = await readJson(toolCreate);
      expect(createdPayload.ok).toBe(true);
      expect(createdPayload.mutatedTasks).toBe(true);
      expect(createdPayload.result.task.title).toBe('AI Created Stretch Routine');
      expect(createdPayload.result.task.scheduledDate).toBe('2026-12-25');
      expect(createdPayload.result.task.isTop3).toBe(true);

      // Update by partial title (mark done & reschedule)
      const toolUpdate = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'update_task',
          date: '2026-12-25',
          args: {
            taskTitle: 'Stretch Routine',
            status: 'done',
            scheduledDate: 'tomorrow',
            isTop3: false,
          },
        }),
      });
      expect(toolUpdate.status).toBe(200);
      const updatedPayload = await readJson(toolUpdate);
      expect(updatedPayload.ok).toBe(true);
      expect(updatedPayload.mutatedTasks).toBe(true);
      expect(updatedPayload.result.task.status).toBe('done');
      expect(updatedPayload.result.task.scheduledDate).toBe('2026-12-26');

      // List tasks filtered by search
      const toolList = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'list_tasks',
          date: '2026-12-25',
          args: { search: 'Stretch Routine' },
        }),
      });
      expect(toolList.status).toBe(200);
      const listPayload = await readJson(toolList);
      expect(listPayload.ok).toBe(true);
      expect(listPayload.mutatedTasks).toBe(false);
      expect(listPayload.result.tasks.length).toBe(1);

      // Delete task by ID
      const toolDelete = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'delete_task',
          date: '2026-12-25',
          args: { taskId: createdPayload.result.task.id },
        }),
      });
      expect(toolDelete.status).toBe(200);
      const delPayload = await readJson(toolDelete);
      expect(delPayload.ok).toBe(true);
      expect(delPayload.mutatedTasks).toBe(true);

      // On-demand details tool fetches heavy sections (vault, library, workouts) lazily
      const toolDetails = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'get_daily_os_details',
          date: '2026-12-25',
          args: { section: 'all' },
        }),
      });
      expect(toolDetails.status).toBe(200);
      const detailsPayload = await readJson(toolDetails);
      expect(detailsPayload.ok).toBe(true);
      expect(detailsPayload.mutatedTasks).toBe(false);
      expect(Array.isArray(detailsPayload.result.vault)).toBe(true);
      expect(Array.isArray(detailsPayload.result.reading)).toBe(true);
      expect(Array.isArray(detailsPayload.result.workouts)).toBe(true);

      // Habit/Supplement Coach tools: create, check off, and remove
      const toolCreateHabit = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'create_habit',
          date: '2026-12-25',
          args: { name: 'Omega-3 2g', groupName: 'Supplements', type: 'binary' },
        }),
      });
      expect(toolCreateHabit.status).toBe(200);
      const createdHabitPayload = await readJson(toolCreateHabit);
      expect(createdHabitPayload.ok).toBe(true);
      expect(createdHabitPayload.mutatedTasks).toBe(true);
      expect(createdHabitPayload.result.habit.name).toBe('Omega-3 2g');
      expect(createdHabitPayload.result.habit.groupName).toBe('Supplements');

      const toolLogHabit = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'log_habit',
          date: '2026-12-25',
          args: { habitName: 'Omega-3', completed: true },
        }),
      });
      expect(toolLogHabit.status).toBe(200);
      const loggedHabitPayload = await readJson(toolLogHabit);
      expect(loggedHabitPayload.ok).toBe(true);
      expect(loggedHabitPayload.result.completed).toBe(true);

      const toolDeleteHabit = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'delete_habit',
          date: '2026-12-25',
          args: { habitName: 'Omega-3' },
        }),
      });
      expect(toolDeleteHabit.status).toBe(200);
      const deletedHabitPayload = await readJson(toolDeleteHabit);
      expect(deletedHabitPayload.ok).toBe(true);
      expect(deletedHabitPayload.mutatedTasks).toBe(true);

      // Unknown tool rejected with 400
      const badTool = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'drop_database', args: {} }),
      });
      expect(badTool.status).toBe(400);
    } finally {
      setCoachModelRunnerForTesting(null);
      setCoachLiveTokenRunnerForTesting(null);
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('serves Monthly Life Calendar, Day Dossier with yesterday-only grace window, and enriched Today momentum', async () => {
    const todayRes = await app.request('/api/today');
    expect(todayRes.status).toBe(200);
    const todayData = await readJson(todayRes);
    const logicalToday: string = todayData.date;
    const yesterday: string = todayData.yesterdayDate;
    expect(logicalToday).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todayData.dailyScore).toBeTruthy();
    expect(typeof todayData.dailyScore.score).toBe('number');
    expect(todayData.momentum).toBeTruthy();
    expect(typeof todayData.momentum.activeStreak).toBe('number');
    expect(typeof todayData.momentum.momentum14dPct).toBe('number');
    expect(Array.isArray(todayData.habits)).toBe(true);
    expect(typeof todayData.habits[0].streak).toBe('number');

    // Seed a reflectionNext on yesterday so Today surfaces yesterdayNext
    await app.request(`/api/daily-logs/${yesterday}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        waterMl: 2500,
        reflectionWin: 'Shipped calendar ledger',
        reflectionNext: 'Finalize Focus Zen Mode',
        shutdownDone: true,
      }),
    });

    const todayAfterRes = await app.request(`/api/today?date=${logicalToday}`);
    const todayAfter = await readJson(todayAfterRes);
    expect(todayAfter.yesterdayNext).toBe('Finalize Focus Zen Mode');
    expect(todayAfter.momentum.yesterdayShutdownDone).toBe(true);
    expect(todayAfter.momentum.activeStreak).toBeGreaterThanOrEqual(1);

    // Calendar month endpoint
    const monthKey = logicalToday.slice(0, 7);
    const calRes = await app.request(`/api/calendar?month=${monthKey}`);
    expect(calRes.status).toBe(200);
    const calData = await readJson(calRes);
    expect(calData.month).toBe(monthKey);
    expect(calData.today).toBe(logicalToday);
    expect(calData.yesterday).toBe(yesterday);
    expect(calData.days.length).toBeGreaterThanOrEqual(28);
    expect(calData.summary.activeStreak).toBeGreaterThanOrEqual(1);

    const yesterdayCell = calData.days.find((d: { date: string }) => d.date === yesterday);
    if (yesterdayCell) {
      expect(yesterdayCell.isGraceEditable).toBe(true);
      expect(yesterdayCell.waterHit).toBe(true);
      expect(yesterdayCell.shutdownDone).toBe(true);
    }

    // Day Dossier: yesterday allows grace edit, 2 days ago is sealed, tomorrow is rejected
    const yDossierRes = await app.request(`/api/day/${yesterday}`);
    expect(yDossierRes.status).toBe(200);
    const yDossier = await readJson(yDossierRes);
    expect(yDossier.canGraceEdit).toBe(true);
    expect(yDossier.dailyLog.reflectionWin).toBe('Shipped calendar ledger');

    const olderRes = await app.request('/api/day/2026-12-20');
    expect(olderRes.status).toBe(200);
    const olderDossier = await readJson(olderRes);
    expect(olderDossier.canGraceEdit).toBe(false);
    expect(olderDossier.workouts.length).toBeGreaterThanOrEqual(1);

    const futureRes = await app.request('/api/day/2099-01-01');
    expect(futureRes.status).toBe(400);
  });

  it('powers all 4 proactive pillars: friction signals, cached Morning Brief, Weekly Reset, and Voice Rituals', async () => {
    const targetDate = '2027-01-10';

    // Seed stuck task (rolloverCount >= 3) + high phone time + low 3-day sleep
    const stuckRes = await app.request('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Write Q1 Architecture Memo',
        listName: 'Work',
        scheduledDate: targetDate,
        isTop3: false,
      }),
    });
    expect(stuckRes.status).toBe(201);
    const stuckTask = (await readJson(stuckRes)).task;

    await app.request(`/api/tasks/${stuckTask.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rolloverCount: 4 }),
    });

    await app.request(`/api/daily-logs/${targetDate}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phoneMinsManual: 155,
        sleepStart: '2027-01-10T01:30:00.000Z',
        sleepEnd: '2027-01-10T07:00:00.000Z',
      }),
    });
    await app.request('/api/daily-logs/2027-01-09', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sleepStart: '2027-01-08T23:00:00.000Z',
        sleepEnd: '2027-01-09T04:30:00.000Z',
      }),
    });

    // 1. Friction Signals on GET /api/today
    const todayRes = await app.request(`/api/today?date=${targetDate}`);
    expect(todayRes.status).toBe(200);
    const todayData = await readJson(todayRes);
    const kinds = (todayData.signals as Array<{ kind: string }>).map((s) => s.kind);
    expect(kinds).toContain('phone_drift');
    expect(kinds).toContain('stuck_task');
    expect(kinds).toContain('sleep_drift');
    expect(todayData.sleepTrend.avg3dHours).toBe(5.5);

    // 2. Cached Morning Brief (AI JSON + cached read)
    let briefCalls = 0;
    setCoachModelRunnerForTesting(async () => {
      briefCalls++;
      return {
        text: JSON.stringify({
          headline: '5.5h sleep — keep Top 3 lean and finish memo first.',
          advice: 'Start with a 25-min sprint before checking messages.',
          suggestedTop3: [{ title: 'Write Q1 Architecture Memo' }],
        }),
        interactionId: null,
      };
    });

    try {
      const brief1Res = await app.request(`/api/coach/brief?date=${targetDate}`);
      expect(brief1Res.status).toBe(200);
      const brief1 = (await readJson(brief1Res)).brief;
      expect(brief1.source).toBe('ai');
      expect(brief1.headline).toContain('5.5h sleep');
      expect(brief1.suggestedTop3[0].taskId).toBe(stuckTask.id);
      expect(briefCalls).toBe(1);

      // Second read hits DB cache (0 additional LLM calls)
      const brief2Res = await app.request(`/api/coach/brief?date=${targetDate}`);
      expect(brief2Res.status).toBe(200);
      expect(briefCalls).toBe(1);

      // 3. Proactive Weekly Reset rollup + commit
      const weeklyRes = await app.request(`/api/weekly-reset?date=${targetDate}`);
      expect(weeklyRes.status).toBe(200);
      const weekly = await readJson(weeklyRes);
      expect(weekly.sealed).toBe(false);
      expect(weekly.stuckTasks.some((t: { id: string }) => t.id === stuckTask.id)).toBe(true);
      expect(weekly.aiSummary.length).toBeGreaterThan(10);

      const commitRes = await app.request('/api/weekly-reset/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weekKey: weekly.weekKey,
          nextWeekKey: weekly.nextWeekKey,
          topWin: 'Shipped proactive co-pilot',
          topBlocker: 'Late night phone drift',
          pruneTasks: [{ taskId: stuckTask.id, action: 'backlog' }],
          nextWeekTargets: ['Ship v2 mobile build', '4 strength sessions'],
        }),
      });
      expect(commitRes.status).toBe(200);
      const commitData = await readJson(commitRes);
      expect(commitData.createdTargets.length).toBe(2);

      const weeklyAfterRes = await app.request(`/api/weekly-reset?date=${targetDate}`);
      const weeklyAfter = await readJson(weeklyAfterRes);
      expect(weeklyAfter.sealed).toBe(true);
      expect(weeklyAfter.topWin).toBe('Shipped proactive co-pilot');

      // 4. Proactive Voice Rituals (ritualMode + seal_day_shutdown + create_target)
      let capturedRitualPrompt = '';
      setCoachLiveTokenRunnerForTesting(async (params) => {
        capturedRitualPrompt = params.systemInstruction;
        return { token: 'auth_tokens/ritual-token' };
      });
      const liveRitualRes = await app.request('/api/coach/live/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: targetDate,
          voice: 'Kore',
          ritualMode: 'evening_shutdown',
        }),
      });
      expect(liveRitualRes.status).toBe(200);
      const liveRitual = await readJson(liveRitualRes);
      expect(liveRitual.ritualMode).toBe('evening_shutdown');
      expect(capturedRitualPrompt).toContain('60-SECOND EVENING SHUTDOWN');
      expect(capturedRitualPrompt).toContain('seal_day_shutdown');

      const sealToolRes = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'seal_day_shutdown',
          date: targetDate,
          args: { reflectionWin: 'Voice sealed the day', reflectionNext: 'Deep work at 9am' },
        }),
      });
      expect(sealToolRes.status).toBe(200);
      expect((await readJson(sealToolRes)).ok).toBe(true);

      const targetToolRes = await app.request('/api/coach/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'create_target',
          date: targetDate,
          args: { title: 'Voice Weekly Target', periodType: 'weekly' },
        }),
      });
      expect(targetToolRes.status).toBe(200);
      expect((await readJson(targetToolRes)).ok).toBe(true);
    } finally {
      setCoachModelRunnerForTesting(null);
      setCoachLiveTokenRunnerForTesting(null);
    }
  });

  it('rejects malformed JSON, invalid UUIDs, and calendar-invalid dates with 400 (never 500)', async () => {
    const badJson = await app.request('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badJson.status).toBe(400);

    const badUuidPath = await app.request('/api/tasks/not-a-uuid', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test' }),
    });
    expect(badUuidPath.status).toBe(400);

    const badUuidQuery = await app.request('/api/tasks?projectId=not-a-uuid');
    expect(badUuidQuery.status).toBe(400);

    const badDateQuery = await app.request('/api/today?date=2026-02-31');
    expect(badDateQuery.status).toBe(400);

    const badMonthQuery = await app.request('/api/calendar?month=2026-13');
    expect(badMonthQuery.status).toBe(400);

    const badDossierDate = await app.request('/api/day/2026-02-31');
    expect(badDossierDate.status).toBe(400);
  });

  it('enforces PK immutability on PATCH, 409 on duplicate POST id, and Top-3 cap on reschedule', async () => {
    const fixedId = '99999999-1111-4111-8111-999999999999';
    const createdProject = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: fixedId, title: 'Immutability Test' }),
    });
    expect(createdProject.status).toBe(201);

    const dupProject = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: fixedId, title: 'Duplicate ID' }),
    });
    expect(dupProject.status).toBe(409);

    const otherId = '88888888-1111-4111-8111-888888888888';
    const patched = await app.request(`/api/projects/${fixedId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: otherId, title: 'Renamed Safely' }),
    });
    expect(patched.status).toBe(200);
    const patchedBody = await readJson(patched);
    expect(patchedBody.project.id).toBe(fixedId);
    expect(patchedBody.project.title).toBe('Renamed Safely');

    // Fill Top 3 on 2026-11-10
    for (let i = 1; i <= 3; i++) {
      const r = await app.request('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `Full Top3 #${i}`, scheduledDate: '2026-11-10', isTop3: true }),
      });
      expect(r.status).toBe(201);
    }

    // Create a Top 3 task on another day and attempt to reschedule it onto the full day
    const otherTop3Res = await app.request('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Mover Top3', scheduledDate: '2026-11-09', isTop3: true }),
    });
    expect(otherTop3Res.status).toBe(201);
    const otherTop3 = (await readJson(otherTop3Res)).task;

    const rescheduleRes = await app.request(`/api/tasks/${otherTop3.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduledDate: '2026-11-10' }),
    });
    expect(rescheduleRes.status).toBe(409);

    // Reject cross-user/non-existent FK on task creation
    const badFkTask = await app.request('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Bad FK Task',
        projectId: '77777777-1111-4111-8111-777777777777',
      }),
    });
    expect(badFkTask.status).toBe(400);
  });

  it('does not double-count focus sessions between 00:00Z and 04:00Z across adjacent days', async () => {
    const r = await app.request('/api/focus-sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        startedAt: '2026-10-15T02:15:00.000Z',
        durationMins: 35,
        mode: 'pomodoro',
        note: 'Late night sprint',
      }),
    });
    expect(r.status).toBe(201);

    const prevDay = await readJson(await app.request('/api/today?date=2026-10-14&hour=12'));
    const nextDay = await readJson(await app.request('/api/today?date=2026-10-15&hour=12'));
    expect(prevDay.todayFocusMins).toBe(35);
    expect(nextDay.todayFocusMins).toBe(0);
  });

  it('includes weekly_resets and deduplicates slug collisions in export ZIP', async () => {
    await app.request('/api/vault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Same Title', contentMd: 'First', tags: ['#Idea', 'idea'] }),
    });
    await app.request('/api/vault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Same Title', contentMd: 'Second', tags: ['#'] }),
    });

    const expRes = await app.request('/api/export');
    expect(expRes.status).toBe(200);
    const buf = Buffer.from(await expRes.arrayBuffer());
    const zip = await JSZip.loadAsync(buf);
    const vaultFiles = Object.keys(zip.files).filter((k) => k.startsWith('vault/') && k.endsWith('.md'));
    expect(vaultFiles.length).toBeGreaterThanOrEqual(2);
    const snapshot = JSON.parse(await zip.file('data.json')!.async('string'));
    expect(Array.isArray(snapshot.tables.weekly_resets)).toBe(true);
  });

  it('applies all drizzle SQL migrations including Supabase RLS policies cleanly', async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE ROLE authenticated;
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
          SELECT '00000000-0000-0000-0000-000000000000'::uuid;
        $$;
      `);

      const testDir = path.dirname(fileURLToPath(import.meta.url));
      const drizzleDir = path.resolve(testDir, '../../../drizzle');
      const sqlFiles = fs
        .readdirSync(drizzleDir)
        .filter((f) => /^\d+_.*\.sql$/.test(f))
        .sort();

      expect(sqlFiles.length).toBeGreaterThanOrEqual(7);

      for (const file of sqlFiles) {
        const content = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
        const statements = content
          .split('--> statement-breakpoint')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const stmt of statements) {
          await db.exec(stmt);
        }
      }

      const policies = await db.query<{ policyname: string }>(
        `SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_usage_daily' ORDER BY policyname;`,
      );
      expect(policies.rows.map((r) => r.policyname)).toEqual([
        'ai_usage_daily_delete_own',
        'ai_usage_daily_insert_own',
        'ai_usage_daily_select_own',
        'ai_usage_daily_update_own',
      ]);
    } finally {
      await db.close();
    }
  });
});
