import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.PGLITE_DATA_DIR = 'memory';
process.env.DEV_AUTH_BYPASS = 'true';
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_URL;

import { app } from './app.js';
import { resetTestDb } from './db/client.js';
import { seedUser } from './db/seed.js';
import { DEV_USER_ID } from './middleware/auth.js';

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
});
