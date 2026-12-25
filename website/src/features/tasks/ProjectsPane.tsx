import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Check, ChevronDown, ChevronUp, Play, Plus, Trash2 } from 'lucide-react';
import { diffDays } from '@daily-os/shared/domain';
import type { ProjectStatus } from '@daily-os/shared';
import { api, type ProjectDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { useFocusTimerActions } from '@/app/FocusTimerProvider';

interface ProjectsPaneProps {
  currentDate: string;
  projects: ProjectDto[];
}

export function ProjectsPane({ currentDate, projects }: ProjectsPaneProps) {
  const queryClient = useQueryClient();
  const { startFocus } = useFocusTimerActions();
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

  type ProjectsCache = { projects: ProjectDto[] };

  const createProject = useMutation({ mutationFn: api.createProject, onSuccess: invalidateAll });
  const updateProject = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateProject(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: ['projects'] });
      const prev = queryClient.getQueryData<ProjectsCache>(['projects']);
      if (prev) {
        queryClient.setQueryData<ProjectsCache>(['projects'], {
          projects: prev.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['projects'], ctx.prev);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });
  const deleteProject = useMutation({
    mutationFn: api.deleteProject,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['projects'] });
      const prev = queryClient.getQueryData<ProjectsCache>(['projects']);
      if (prev) {
        queryClient.setQueryData<ProjectsCache>(['projects'], {
          projects: prev.projects.filter((p) => p.id !== id),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['projects'], ctx.prev);
    },
    onSuccess: invalidateAll,
  });
  const createTask = useMutation({ mutationFn: api.createTask, onSuccess: invalidateAll });
  const updateTask = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateTask(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: ['projects'] });
      const prev = queryClient.getQueryData<ProjectsCache>(['projects']);
      if (prev) {
        queryClient.setQueryData<ProjectsCache>(['projects'], {
          projects: prev.projects.map((p) => {
            if (!p.tasks.some((t) => t.id === id)) return p;
            const nextTasks = p.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
            return {
              ...p,
              tasks: nextTasks,
              doneTasks: nextTasks.filter((t) => t.status === 'done').length,
            };
          }),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['projects'], ctx.prev);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="os-display text-xl" style={{ color: 'var(--os-ink)' }}>
            Projects
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--os-ink-muted)' }}>
            Multi-step works with hard deadlines — schedule any step straight into Today.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="os-snap chrome-btn px-3.5 py-2 rounded-[10px] text-xs font-semibold cursor-pointer flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Project</span>
        </button>
      </div>

      {creating && (
        <ObsidianTile variant="raised" className="p-5">
          <form onSubmit={handleCreateProject} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Project title (e.g., Launch Personal Daily OS)"
                className="sm:col-span-6 px-3 py-2 well well-interactive bg-transparent text-[13px] focus:outline-none"
                autoFocus
              />
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Category (Work, Studies...)"
                className="sm:col-span-3 px-3 py-2 well well-interactive bg-transparent text-[13px] focus:outline-none"
              />
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="sm:col-span-3 px-3 py-2 well well-interactive bg-transparent os-mono focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="os-snap px-3 py-1.5 well well-interactive cursor-pointer"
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

      <div className="space-y-4">
        {projects.map((p) => {
          const expanded = expandedId === p.id;
          const pct = p.totalTasks > 0 ? Math.round((p.doneTasks / p.totalTasks) * 100) : 0;
          const daysLeft = p.deadline ? diffDays(currentDate, p.deadline) : null;
          return (
            <ObsidianTile key={p.id} variant={expanded ? 'raised' : 'default'} className="p-5 space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : p.id)}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
                      {p.title}
                    </h3>
                    <span className="os-mono text-[11px] px-2.5 py-0.5 rounded-full well" style={{ color: 'var(--os-ink-muted)' }}>
                      {p.category}
                    </span>
                    {daysLeft !== null && (
                      <span
                        className="os-mono text-[11px] px-2.5 py-0.5 rounded-full well"
                        style={
                          daysLeft <= 5
                            ? { borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }
                            : { color: 'var(--os-ink-muted)' }
                        }
                      >
                        {daysLeft < 0 ? `${Math.abs(daysLeft)}d overdue` : daysLeft === 0 ? 'Due today' : `${daysLeft}d left`}
                      </span>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-2 text-xs">
                  <select
                    value={p.status}
                    onChange={(e) =>
                      updateProject.mutate({ id: p.id, patch: { status: e.target.value as ProjectStatus } })
                    }
                    className="os-mono text-[11px] px-2.5 py-1 well well-interactive capitalize cursor-pointer focus:outline-none"
                    style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
                  >
                    <option value="active">Active</option>
                    <option value="waiting">Waiting</option>
                    <option value="done">Done</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : p.id)}
                    className="os-snap p-1.5 well well-interactive cursor-pointer"
                    style={{ color: 'var(--os-ink-muted)' }}
                  >
                    {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Carved Completion Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
                  <span>
                    {p.doneTasks}/{p.totalTasks} steps complete
                  </span>
                  <span style={{ color: 'var(--os-ink-secondary)' }}>{pct}%</span>
                </div>
                <div className="h-1.5 w-full progress-track">
                  <div className="h-full progress-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>

              {expanded && (
                <div className="pt-3.5 space-y-3.5 text-xs" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
                  {/* Linked Subtasks */}
                  <div className="space-y-2">
                    {p.tasks.map((t) => {
                      const done = t.status === 'done';
                      const scheduledToday = t.scheduledDate === currentDate;
                      return (
                        <div
                          key={t.id}
                          className={`group flex items-center justify-between gap-2.5 px-3 py-2.5 ${
                            done ? 'shadow-settled' : 'shadow-item'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateTask.mutate({ id: t.id, patch: { status: done ? 'todo' : 'done' } })
                            }
                            className="os-snap flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <span
                              className="w-[17px] h-[17px] rounded-full flex items-center justify-center shrink-0"
                              style={
                                done
                                  ? {
                                      background: 'var(--os-inset-active)',
                                      border: '1px solid var(--os-border-strong)',
                                      color: 'var(--os-ink)',
                                    }
                                  : {
                                      background: 'var(--os-well-bg)',
                                      border: '1.5px solid var(--os-border-strong)',
                                    }
                              }
                            >
                              {done && <Check className="w-2.5 h-2.5" strokeWidth={2.6} />}
                            </span>
                            <span
                              className={`text-[13.5px] truncate ${done ? 'line-through' : ''}`}
                              style={{ color: done ? 'var(--os-ink-dim)' : 'var(--os-ink)' }}
                            >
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
                                className="os-snap os-mono text-[11px] px-2.5 py-1 well well-interactive cursor-pointer flex items-center gap-1"
                                style={
                                  scheduledToday
                                    ? { borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }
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
                                className="os-snap p-1 rounded-md opacity-50 group-hover:opacity-100 hover:bg-white/[0.06] cursor-pointer"
                                style={{ color: 'var(--os-ink-secondary)' }}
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
                      className="flex items-center gap-2.5 px-3 py-2 well well-interactive"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
                      <input
                        value={subtaskDraft[p.id] || ''}
                        onChange={(e) => setSubtaskDraft((d) => ({ ...d, [p.id]: e.target.value }))}
                        placeholder="Add project step..."
                        className="w-full bg-transparent text-[13px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
                      />
                    </form>
                  </div>

                  {/* Project Markdown Notes */}
                  <div className="space-y-1.5">
                    <span className="os-mono text-[10px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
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
                      className="w-full p-3 os-mono well well-interactive bg-transparent focus:outline-none resize-none placeholder:text-[var(--os-ink-dim)]"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <label className="flex items-center gap-2" style={{ color: 'var(--os-ink-muted)' }}>
                      <span className="os-mono text-[11px]">Deadline</span>
                      <input
                        type="date"
                        value={p.deadline || ''}
                        onChange={(e) =>
                          updateProject.mutate({ id: p.id, patch: { deadline: e.target.value || null } })
                        }
                        className="os-mono px-2.5 py-1 well well-interactive bg-transparent focus:outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => deleteProject.mutate(p.id)}
                      className="os-snap px-3 py-1.5 well well-interactive cursor-pointer flex items-center gap-1.5"
                      style={{ color: 'var(--os-ink-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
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
