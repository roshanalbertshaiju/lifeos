import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Check, ChevronDown, ChevronUp, Play, Plus, Trash2 } from 'lucide-react';
import { diffDays, type ProjectStatus } from '@daily-os/shared';
import { api, type ProjectDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { useFocusTimer } from '@/app/FocusTimerProvider';

interface ProjectsPaneProps {
  currentDate: string;
  projects: ProjectDto[];
}

export function ProjectsPane({ currentDate, projects }: ProjectsPaneProps) {
  const queryClient = useQueryClient();
  const { startFocus } = useFocusTimer();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Work');
  const [deadline, setDeadline] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(projects[0]?.id ?? null);
  const [subtaskDraft, setSubtaskDraft] = useState<Record<string, string>>({});
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['today'] });
  };

  const createProject = useMutation({ mutationFn: api.createProject, onSuccess: invalidateAll });
  const updateProject = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateProject(id, patch),
    onSuccess: invalidateAll,
  });
  const deleteProject = useMutation({ mutationFn: api.deleteProject, onSuccess: invalidateAll });
  const createTask = useMutation({ mutationFn: api.createTask, onSuccess: invalidateAll });
  const updateTask = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateTask(id, patch),
    onSuccess: invalidateAll,
  });

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const { project } = await createProject.mutateAsync({
      title: title.trim(),
      category: category.trim() || 'Personal',
      deadline: deadline || null,
    });
    setTitle('');
    setDeadline('');
    setCreating(false);
    setExpandedId(project.id);
  };

  const handleAddSubtask = async (e: React.FormEvent, project: ProjectDto) => {
    e.preventDefault();
    const text = (subtaskDraft[project.id] || '').trim();
    if (!text) return;
    await createTask.mutateAsync({
      title: text,
      listName: project.category || 'Inbox',
      projectId: project.id,
      scheduledDate: null,
    });
    setSubtaskDraft((d) => ({ ...d, [project.id]: '' }));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="os-display text-base">Projects</h2>
          <p className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
            Multi-step works with hard deadlines — schedule any step straight into Today.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="os-snap chrome-btn px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Project</span>
        </button>
      </div>

      {creating && (
        <ObsidianTile liveEdge className="p-4">
          <form onSubmit={handleCreateProject} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Project title (e.g., Launch Personal Daily OS)"
                className="sm:col-span-6 px-3 py-2 well bg-transparent focus:outline-none"
                autoFocus
              />
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category (Work, Studies...)"
                className="sm:col-span-3 px-3 py-2 well bg-transparent focus:outline-none"
              />
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="sm:col-span-3 px-3 py-2 well bg-transparent os-mono focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="px-3 py-1.5 well cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Cancel
              </button>
              <button type="submit" className="os-snap chrome-btn px-4 py-1.5 rounded-lg font-semibold cursor-pointer">
                Create Project
              </button>
            </div>
          </form>
        </ObsidianTile>
      )}

      <div className="space-y-3">
        {projects.map((p) => {
          const expanded = expandedId === p.id;
          const pct = p.totalTasks > 0 ? Math.round((p.doneTasks / p.totalTasks) * 100) : 0;
          const daysLeft = p.deadline ? diffDays(currentDate, p.deadline) : null;
          return (
            <ObsidianTile key={p.id} className="p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : p.id)}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="os-display text-sm">{p.title}</h3>
                    <span className="os-mono text-xs px-2 py-0.5 rounded-full well" style={{ color: 'var(--os-ink-muted)' }}>
                      {p.category}
                    </span>
                    {daysLeft !== null && (
                      <span
                        className="os-mono text-xs px-2 py-0.5 rounded-full well"
                        style={
                          daysLeft <= 5
                            ? { borderColor: 'var(--os-shine-rim)', color: 'var(--os-shine-bright)' }
                            : { color: 'var(--os-ink-muted)' }
                        }
                      >
                        {daysLeft < 0 ? `${Math.abs(daysLeft)}d overdue` : daysLeft === 0 ? 'Due today' : `${daysLeft}d left`}
                      </span>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1.5 text-xs">
                  <select
                    value={p.status}
                    onChange={(e) =>
                      updateProject.mutate({ id: p.id, patch: { status: e.target.value as ProjectStatus } })
                    }
                    className="os-mono px-2 py-1 well capitalize cursor-pointer"
                    style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
                  >
                    <option value="active">Active</option>
                    <option value="waiting">Waiting</option>
                    <option value="done">Done</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : p.id)}
                    className="p-1.5 well cursor-pointer"
                    style={{ color: 'var(--os-ink-muted)' }}
                  >
                    {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Completion Progress Bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
                  <span>
                    {p.doneTasks}/{p.totalTasks} steps complete
                  </span>
                  <span>{pct}%</span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--os-inset-bg)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      background: 'linear-gradient(90deg, rgba(255,255,255,0.45), var(--os-shine))',
                    }}
                  />
                </div>
              </div>

              {expanded && (
                <div className="pt-2 space-y-3 text-xs" style={{ borderTop: '1px solid var(--os-border)' }}>
                  {/* Linked Subtasks */}
                  <div className="space-y-1.5">
                    {p.tasks.map((t) => {
                      const done = t.status === 'done';
                      const scheduledToday = t.scheduledDate === currentDate;
                      return (
                        <div
                          key={t.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-2 well"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateTask.mutate({ id: t.id, patch: { status: done ? 'todo' : 'done' } })
                            }
                            className="os-snap flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <span
                              className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                                done ? 'chrome-btn font-bold' : ''
                              }`}
                              style={done ? undefined : { border: '1.5px solid var(--os-border-strong)' }}
                            >
                              {done && <Check className="w-2.5 h-2.5" strokeWidth={2.6} />}
                            </span>
                            <span className={`truncate ${done ? 'line-through opacity-50' : ''}`}>
                              {t.title}
                            </span>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!done && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateTask.mutate({
                                    id: t.id,
                                    patch: { scheduledDate: scheduledToday ? null : currentDate },
                                  })
                                }
                                className="os-snap os-mono px-2 py-0.5 rounded well cursor-pointer flex items-center gap-1"
                                style={
                                  scheduledToday
                                    ? { borderColor: 'var(--os-shine-rim)', color: 'var(--os-shine-bright)' }
                                    : { color: 'var(--os-ink-muted)' }
                                }
                                title="Schedule to Today"
                              >
                                <CalendarPlus className="w-3 h-3" />
                                <span>{scheduledToday ? 'Today ✓' : 'Today'}</span>
                              </button>
                            )}
                            {!done && (
                              <button
                                type="button"
                                onClick={() =>
                                  startFocus({ taskId: t.id, projectId: p.id, label: t.title })
                                }
                                className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
                                style={{ color: 'var(--os-ink-muted)' }}
                                title="Start Focus"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    <form
                      onSubmit={(e) => void handleAddSubtask(e, p)}
                      className="flex items-center gap-2 px-2.5 py-1.5 well"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
                      <input
                        value={subtaskDraft[p.id] || ''}
                        onChange={(e) => setSubtaskDraft((d) => ({ ...d, [p.id]: e.target.value }))}
                        placeholder="Add project step..."
                        className="w-full bg-transparent focus:outline-none"
                      />
                    </form>
                  </div>

                  {/* Project Markdown Notes */}
                  <div className="space-y-1">
                    <span className="os-mono uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
                      Project Notes (Markdown)
                    </span>
                    <textarea
                      rows={3}
                      value={notesDraft[p.id] ?? p.notesMd}
                      onChange={(e) => setNotesDraft((d) => ({ ...d, [p.id]: e.target.value }))}
                      onBlur={() => {
                        const next = notesDraft[p.id];
                        if (next !== undefined && next !== p.notesMd) {
                          updateProject.mutate({ id: p.id, patch: { notesMd: next } });
                        }
                      }}
                      placeholder="Specs, links, milestones..."
                      className="w-full p-2.5 os-mono well bg-transparent focus:outline-none resize-none"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <label className="flex items-center gap-2" style={{ color: 'var(--os-ink-muted)' }}>
                      <span>Deadline:</span>
                      <input
                        type="date"
                        value={p.deadline || ''}
                        onChange={(e) =>
                          updateProject.mutate({ id: p.id, patch: { deadline: e.target.value || null } })
                        }
                        className="os-mono px-2 py-1 well bg-transparent"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => deleteProject.mutate(p.id)}
                      className="os-snap px-2 py-1 well cursor-pointer flex items-center gap-1"
                      style={{ color: 'var(--os-ink-dim)' }}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              )}
            </ObsidianTile>
          );
        })}
      </div>
    </div>
  );
}
