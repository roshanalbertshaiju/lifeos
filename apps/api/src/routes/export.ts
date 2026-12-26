import { Hono } from 'hono';
import JSZip from 'jszip';
import { eq } from 'drizzle-orm';
import {
  dailyLogs,
  exercises,
  focusSessions,
  getLogicalDate,
  habitLogs,
  habits,
  libraryItems,
  projects,
  targets,
  tasks,
  userSettings,
  vaultNotes,
  weeklyResets,
  workouts,
  workoutSets,
  workoutTemplates,
} from '@daily-os/shared';
import { getDb } from '../db/client.js';
import type { AuthVariables } from '../middleware/auth.js';

export const exportRoutes = new Hono<{ Variables: AuthVariables }>();

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'untitled'
  );
}

function uniqueSlug(used: Set<string>, title: string, id: string): string {
  const base = slugify(title);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  const withId = `${base}-${id.slice(0, 8)}`;
  used.add(withId);
  return withId;
}

exportRoutes.get('/export', async (c) => {
  const userId = c.get('userId');
  const db = getDb();

  const [
    settingsRows,
    dailyLogRows,
    habitRows,
    habitLogRows,
    projectRows,
    taskRows,
    targetRows,
    focusRows,
    exerciseRows,
    templateRows,
    workoutRows,
    setRows,
    libraryRows,
    vaultRows,
    weeklyResetRows,
  ] = await Promise.all([
    db.select().from(userSettings).where(eq(userSettings.userId, userId)),
    db.select().from(dailyLogs).where(eq(dailyLogs.userId, userId)),
    db.select().from(habits).where(eq(habits.userId, userId)),
    db.select().from(habitLogs).where(eq(habitLogs.userId, userId)),
    db.select().from(projects).where(eq(projects.userId, userId)),
    db.select().from(tasks).where(eq(tasks.userId, userId)),
    db.select().from(targets).where(eq(targets.userId, userId)),
    db.select().from(focusSessions).where(eq(focusSessions.userId, userId)),
    db.select().from(exercises).where(eq(exercises.userId, userId)),
    db.select().from(workoutTemplates).where(eq(workoutTemplates.userId, userId)),
    db.select().from(workouts).where(eq(workouts.userId, userId)),
    db.select().from(workoutSets).where(eq(workoutSets.userId, userId)),
    db.select().from(libraryItems).where(eq(libraryItems.userId, userId)),
    db.select().from(vaultNotes).where(eq(vaultNotes.userId, userId)),
    db.select().from(weeklyResets).where(eq(weeklyResets.userId, userId)),
  ]);

  const exportedAt = new Date().toISOString();
  const dateStamp = getLogicalDate(new Date(), settingsRows[0]?.dayResetHour ?? 4);

  const zip = new JSZip();

  // 1. Complete normalized JSON snapshot
  zip.file(
    'data.json',
    JSON.stringify(
      {
        version: '1.0',
        exportedAt,
        tables: {
          user_settings: settingsRows,
          daily_logs: dailyLogRows,
          habits: habitRows,
          habit_logs: habitLogRows,
          projects: projectRows,
          tasks: taskRows,
          targets: targetRows,
          focus_sessions: focusRows,
          exercises: exerciseRows,
          workout_templates: templateRows,
          workouts: workoutRows,
          workout_sets: setRows,
          library_items: libraryRows,
          vault_notes: vaultRows,
          weekly_resets: weeklyResetRows,
        },
      },
      null,
      2,
    ),
  );

  // 2. Markdown archive folders (Obsidian / portable Markdown compatible)
  const scratchFolder = zip.folder('scratchpads')!;
  for (const log of dailyLogRows) {
    const md = [
      `# ${log.date}`,
      '',
      `- Sleep Quality: ${log.sleepQuality ?? '—'}/5`,
      `- Phone (manual): ${log.phoneMinsManual ?? '—'} mins`,
      `- Water: ${log.waterMl != null ? `${log.waterMl} ml` : '—'}`,
      `- Bodyweight: ${log.bodyweightKg ?? '—'} kg`,
      `- Shutdown Done: ${log.shutdownDone ? 'Yes' : 'No'}`,
      '',
      '## Scratchpad',
      log.scratchpadMd || '_Empty_',
      '',
      '## Micro-Reflection',
      `- **Win:** ${log.reflectionWin || '—'}`,
      `- **Blocker:** ${log.reflectionBlocker || '—'}`,
      `- **Next:** ${log.reflectionNext || '—'}`,
      '',
    ].join('\n');
    scratchFolder.file(`${log.date}.md`, md);
  }

  const projectsFolder = zip.folder('projects')!;
  const projectSlugs = new Set<string>();
  for (const p of projectRows) {
    const md = [
      `# ${p.title}`,
      '',
      `- Category: ${p.category}`,
      `- Status: ${p.status}`,
      `- Deadline: ${p.deadline ?? 'None'}`,
      '',
      p.notesMd || '',
      '',
    ].join('\n');
    projectsFolder.file(`${uniqueSlug(projectSlugs, p.title, p.id)}.md`, md);
  }

  const libraryFolder = zip.folder('library')!;
  const librarySlugs = new Set<string>();
  for (const item of libraryRows) {
    const md = [
      `# ${item.title}`,
      '',
      `- Author: ${item.author || '—'}`,
      `- Type: ${item.type}`,
      `- Status: ${item.status}`,
      `- Progress: ${item.progressCurrent}${item.progressTotal ? ` / ${item.progressTotal}` : ''} ${item.progressUnit}`,
      `- Rating: ${item.rating ? `${item.rating}/5` : '—'}`,
      item.url ? `- URL: ${item.url}` : null,
      '',
      item.notesMd || '',
      '',
    ]
      .filter((line) => line !== null)
      .join('\n');
    libraryFolder.file(`${uniqueSlug(librarySlugs, item.title, item.id)}.md`, md);
  }

  const vaultFolder = zip.folder('vault')!;
  const vaultSlugs = new Set<string>();
  for (const note of vaultRows) {
    const md = [
      `# ${note.title}`,
      '',
      note.tags.length > 0 ? `Tags: ${note.tags.map((t) => `#${t}`).join(' ')}` : null,
      note.url ? `URL: ${note.url}` : null,
      '',
      note.contentMd || '',
      '',
    ]
      .filter((line) => line !== null)
      .join('\n');
    vaultFolder.file(`${uniqueSlug(vaultSlugs, note.title, note.id)}.md`, md);
  }

  const buffer = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });

  return new Response(Buffer.from(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="daily-os-export-${dateStamp}.zip"`,
    },
  });
});
