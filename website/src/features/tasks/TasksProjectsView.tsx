import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  FolderKanban,
  GripVertical,
  Inbox,
  List,
  Play,
  Plus,
  Repeat,
  Star,
  Trash2,
} from 'lucide-react';
import { parseQuickTaskInput } from '@daily-os/shared/domain';
import { api, type ProjectDto, type TaskDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { useFocusTimerActions } from '@/app/FocusTimerProvider';
import { TargetsBox } from './TargetsBox';
import { ProjectsPane } from './ProjectsPane';

interface TasksProjectsViewProps {
  currentDate: string;
}

type LeftFilter =
  | { kind: 'inbox' }
  | { kind: 'today' }
  | { kind: 'upcoming' }
  | { kind: 'list'; listName: string }
  | { kind: 'projects' };

const RECURRENCE_OPTIONS = [
  { value: '', label: 'No repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekdays', label: 'Weekdays (Mon–Fri)' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'weekly:1,3,5', label: 'Mon / Wed / Fri' },
  { value: 'every:7d', label: 'Every 7d after done' },
  { value: 'monthly', label: 'Monthly' },
];

interface SortableTaskRowProps {
  task: TaskDto;
  subtasks: TaskDto[];
  lists: string[];
  projects: ProjectDto[];
  currentDate: string;
  expanded: boolean;
  onToggleExpand: () => void;
  onUpdate: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDelete: (id: string) => void;
  onAddSubtask: (parentId: string, title: string, listName: string) => Promise<void>;
}

function SortableTaskRow({
  task,
  subtasks,
  lists,
  projects,
  currentDate,
  expanded,
  onToggleExpand,
  onUpdate,
  onDelete,
  onAddSubtask,
}: SortableTaskRowProps) {
  const { startFocus } = useFocusTimerActions();
  const [subDraft, setSubDraft] = useState('');
  const [notes, setNotes] = useState(task.notesMd);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  };

  const done = task.status === 'done';
  const doneSubs = subtasks.filter((s) => s.status === 'done').length;

  return (
    <div
      ref={setNodeRef}
      style={{
        ...style,
        borderColor: expanded ? 'var(--os-border-strong)' : undefined,
      }}
      className={done ? 'shadow-settled' : 'shadow-item'}
    >
      <div className="group flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2.5 gap-y-1.5 px-3 py-2.5">
        <div className="flex items-center gap-2.5 min-w-[140px] flex-1">
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label="Drag to reorder"
            className="cursor-grab active:cursor-grabbing p-0.5 shrink-0 opacity-40 group-hover:opacity-90 transition-opacity"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void onUpdate(task.id, { status: done ? 'todo' : 'done' })}
            className="os-snap flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
          >
            <span
              className="w-[17px] h-[17px] rounded-full flex items-center justify-center shrink-0 transition-colors"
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
                      boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.7)',
                    }
              }
            >
              {done && <Check className="w-2.5 h-2.5" strokeWidth={2.6} />}
            </span>
            <span
              className={`text-[13.5px] leading-snug truncate ${done ? 'line-through' : 'font-medium'}`}
              style={{ color: done ? 'var(--os-ink-dim)' : 'var(--os-ink)' }}
            >
              {task.title}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-xs">
          {subtasks.length > 0 && (
            <span className="os-mono text-[11px] px-2 py-0.5 rounded-full well" style={{ color: 'var(--os-ink-muted)' }}>
              {doneSubs}/{subtasks.length}
            </span>
          )}
          {task.recurrenceRule && (
            <span title={`Repeats: ${task.recurrenceRule}`} style={{ color: 'var(--os-ink-dim)' }}>
              <Repeat className="w-3.5 h-3.5" />
            </span>
          )}
          {task.scheduledDate && (
            <span className="os-mono text-[11px] hidden sm:inline" style={{ color: 'var(--os-ink-dim)' }}>
              {task.scheduledDate === currentDate ? 'Today' : task.scheduledDate.slice(5)}
            </span>
          )}
          {task.dueDate && (
            <span
              className="os-mono text-[11px] px-2 py-0.5 rounded-full well"
              style={{
                borderColor: 'var(--os-border-strong)',
                color: 'var(--os-ink-secondary)',
              }}
            >
              due {task.dueDate.slice(5)}
            </span>
          )}
          {!done && (
            <button
              type="button"
              onClick={() =>
                void onUpdate(task.id, {
                  isTop3: !task.isTop3,
                  scheduledDate: task.scheduledDate || currentDate,
                })
              }
              title={task.isTop3 ? 'Unpin from Daily Top 3' : 'Pin to Daily Top 3'}
              className={`os-snap p-1 rounded-md hover:bg-white/[0.06] cursor-pointer ${
                task.isTop3 ? 'opacity-100' : 'opacity-40 group-hover:opacity-100'
              }`}
              style={{ color: task.isTop3 ? 'var(--os-ink)' : 'var(--os-ink-muted)' }}
            >
              <Star className={`w-3.5 h-3.5 ${task.isTop3 ? 'fill-current' : ''}`} />
            </button>
          )}
          {!done && (
            <button
              type="button"
              onClick={() =>
                startFocus({ taskId: task.id, projectId: task.projectId, label: task.title })
              }
              title="Start Focus Timer"
              className="os-snap p-1 rounded-md opacity-45 group-hover:opacity-100 hover:bg-white/[0.06] cursor-pointer"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              <Play className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label="Toggle task details"
            className="os-snap p-1 rounded-md opacity-45 group-hover:opacity-100 hover:bg-white/[0.06] cursor-pointer"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div
          className="px-3.5 pb-3.5 pt-3 space-y-3.5 text-xs"
          style={{ borderTop: '1px solid var(--os-border-subtle)' }}
        >
          {/* Schedule / Deadline / List / Project / Recurrence controls */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <label className="space-y-1">
              <span className="block os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                Do Date
              </span>
              <input
                type="date"
                value={task.scheduledDate || ''}
                onChange={(e) => void onUpdate(task.id, { scheduledDate: e.target.value || null })}
                className="w-full px-2.5 py-1.5 well well-interactive bg-transparent os-mono focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="block os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                Deadline
              </span>
              <input
                type="date"
                value={task.dueDate || ''}
                onChange={(e) => void onUpdate(task.id, { dueDate: e.target.value || null })}
                className="w-full px-2.5 py-1.5 well well-interactive bg-transparent os-mono focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="block os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                List
              </span>
              <select
                value={task.listName}
                onChange={(e) => void onUpdate(task.id, { listName: e.target.value })}
                className="w-full px-2.5 py-1.5 well well-interactive focus:outline-none"
                style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
              >
                {lists.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                Project
              </span>
              <select
                value={task.projectId || ''}
                onChange={(e) => void onUpdate(task.id, { projectId: e.target.value || null })}
                className="w-full px-2.5 py-1.5 well well-interactive focus:outline-none"
                style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 col-span-2 sm:col-span-1">
              <span className="block os-mono text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--os-ink-dim)' }}>
                Repeat
              </span>
              <select
                value={task.recurrenceRule || ''}
                onChange={(e) => void onUpdate(task.id, { recurrenceRule: e.target.value || null })}
                className="w-full px-2.5 py-1.5 well well-interactive focus:outline-none"
                style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
              >
                {RECURRENCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
          </div>

          {/* Subtasks */}
          <div className="space-y-2">
            <span className="os-mono text-[10px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
              Subtasks ({doneSubs}/{subtasks.length})
            </span>
            {subtasks.map((s) => {
              const sDone = s.status === 'done';
              return (
                <div key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 well">
                  <button
                    type="button"
                    onClick={() => void onUpdate(s.id, { status: sDone ? 'todo' : 'done' })}
                    className="os-snap flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className="w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0"
                      style={
                        sDone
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
                      {sDone && <Check className="w-2.5 h-2.5" strokeWidth={2.7} />}
                    </span>
                    <span
                      className={`text-[13px] truncate ${sDone ? 'line-through' : ''}`}
                      style={{ color: sDone ? 'var(--os-ink-dim)' : 'var(--os-ink-secondary)' }}
                    >
                      {s.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(s.id)}
                    className="p-1 rounded hover:bg-white/[0.06] cursor-pointer"
                    style={{ color: 'var(--os-ink-dim)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!subDraft.trim()) return;
                await onAddSubtask(task.id, subDraft.trim(), task.listName);
                setSubDraft('');
              }}
              className="flex items-center gap-2 px-3 py-2 well well-interactive"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
              <input
                value={subDraft}
                onChange={(e) => setSubDraft(e.target.value)}
                placeholder="Add subtask..."
                className="w-full bg-transparent text-[13px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
              />
            </form>
          </div>

          {/* Notes + Delete */}
          <div className="space-y-2">
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                if (notes !== task.notesMd) void onUpdate(task.id, { notesMd: notes });
              }}
              placeholder="Markdown task notes..."
              className="w-full p-2.5 os-mono well well-interactive bg-transparent focus:outline-none resize-none placeholder:text-[var(--os-ink-dim)]"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onDelete(task.id)}
                className="os-snap px-3 py-1.5 well well-interactive cursor-pointer flex items-center gap-1.5"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete task</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function TasksProjectsView({ currentDate }: TasksProjectsViewProps) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<LeftFilter>({ kind: 'today' });
  const [quickTitle, setQuickTitle] = useState('');
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);
  const [customLists, setCustomLists] = useState<string[]>([]);
  const [addingList, setAddingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const tasksQuery = useQuery({ queryKey: ['tasks'], queryFn: api.getTasks });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: api.getProjects });

  const invalidateRelated = () => {
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    void queryClient.invalidateQueries({ queryKey: ['today'] });
  };

  type TasksCache = { tasks: TaskDto[]; lists: string[] };

  const createMutation = useMutation({
    mutationFn: api.createTask,
    onSuccess: (res) => {
      queryClient.setQueryData<TasksCache>(['tasks'], (cur) => {
        if (!cur) return cur;
        const lists = cur.lists.includes(res.task.listName)
          ? cur.lists
          : [...cur.lists, res.task.listName];
        return { tasks: [...cur.tasks, res.task], lists };
      });
      invalidateRelated();
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateTask(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: ['tasks'] });
      const prev = queryClient.getQueryData<TasksCache>(['tasks']);
      if (prev) {
        queryClient.setQueryData<TasksCache>(['tasks'], {
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['tasks'], ctx.prev);
    },
    onSuccess: (res) => {
      if (res.spawnedTask) {
        setFeedback(`Next recurring instance scheduled for ${res.spawnedTask.scheduledDate}`);
        window.setTimeout(() => setFeedback(null), 3000);
        queryClient.setQueryData<TasksCache>(['tasks'], (cur) =>
          cur ? { ...cur, tasks: [...cur.tasks, res.spawnedTask!] } : cur,
        );
      }
      invalidateRelated();
    },
  });

  const reorderMutation = useMutation({
    mutationFn: api.reorderTasks,
    onMutate: async ({ items }) => {
      await queryClient.cancelQueries({ queryKey: ['tasks'] });
      const prev = queryClient.getQueryData<TasksCache>(['tasks']);
      if (prev) {
        const posMap = new Map(items.map((i) => [i.id, i.position]));
        queryClient.setQueryData<TasksCache>(['tasks'], {
          ...prev,
          tasks: prev.tasks.map((t) =>
            posMap.has(t.id) ? { ...t, position: posMap.get(t.id)! } : t,
          ),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['tasks'], ctx.prev);
    },
    onSuccess: invalidateRelated,
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteTask,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['tasks'] });
      const prev = queryClient.getQueryData<TasksCache>(['tasks']);
      if (prev) {
        queryClient.setQueryData<TasksCache>(['tasks'], {
          ...prev,
          tasks: prev.tasks.filter((t) => t.id !== id && t.parentId !== id),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['tasks'], ctx.prev);
    },
    onSuccess: invalidateRelated,
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const allTasks = tasksQuery.data?.tasks ?? [];
  const allLists = useMemo(
    () => Array.from(new Set([...(tasksQuery.data?.lists ?? ['Inbox', 'Work', 'Studies', 'Personal']), ...customLists])),
    [tasksQuery.data?.lists, customLists],
  );
  const projects = projectsQuery.data?.projects ?? [];

  const subtasksByParent = useMemo(() => {
    const map = new Map<string, TaskDto[]>();
    for (const t of allTasks) {
      if (!t.parentId) continue;
      const arr = map.get(t.parentId) ?? [];
      arr.push(t);
      map.set(t.parentId, arr);
    }
    return map;
  }, [allTasks]);

  const topLevelTasks = useMemo(() => allTasks.filter((t) => !t.parentId), [allTasks]);

  const filteredTasks = useMemo(() => {
    const byView = topLevelTasks.filter((t) => {
      if (!showCompleted && t.status === 'done') return false;
      if (filter.kind === 'inbox') return t.listName === 'Inbox' && !t.scheduledDate;
      if (filter.kind === 'today') {
        return t.scheduledDate === currentDate || Boolean(t.scheduledDate && t.scheduledDate < currentDate && t.status === 'todo');
      }
      if (filter.kind === 'upcoming') {
        return Boolean(t.scheduledDate && t.scheduledDate > currentDate);
      }
      if (filter.kind === 'list') return t.listName === filter.listName;
      return false;
    });
    return byView.sort((a, b) => a.position - b.position);
  }, [topLevelTasks, filter, currentDate, showCompleted]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = filteredTasks.findIndex((t) => t.id === active.id);
    const newIdx = filteredTasks.findIndex((t) => t.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;

    const moved = arrayMove(filteredTasks, oldIdx, newIdx);
    const items = moved.map((t, index) => ({ id: t.id, position: (index + 1) * 1000 }));
    reorderMutation.mutate({ items });
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    const parsed = parseQuickTaskInput(quickTitle, currentDate);
    const defaultList = filter.kind === 'list' ? filter.listName : parsed.listName;
    const defaultDate =
      parsed.scheduledDate ?? (filter.kind === 'today' ? currentDate : null);

    try {
      await createMutation.mutateAsync({
        title: parsed.title,
        listName: defaultList,
        scheduledDate: defaultDate,
        isTop3: parsed.isTop3,
      });
      setQuickTitle('');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create task');
    }
  };

  const viewTitle =
    filter.kind === 'inbox'
      ? 'Inbox'
      : filter.kind === 'today'
        ? 'Today'
        : filter.kind === 'upcoming'
          ? 'Upcoming'
          : filter.kind === 'projects'
            ? 'Projects'
            : filter.listName;

  return (
    <div className="p-4 sm:p-6 lg:p-7 max-w-7xl mx-auto">
      <div className="grid grid-cols-1 md:grid-cols-[252px_minmax(0,1fr)] gap-5 items-start">
        {/* Left Navigation + Weekly/Monthly Targets Rail (Quiet Plane 2B) */}
        <div className="space-y-4">
          <ObsidianTile variant="quiet" className="p-3.5 space-y-3 text-[13px]">
            <div className="space-y-1">
              {(
                [
                  { kind: 'inbox' as const, label: 'Inbox', icon: Inbox },
                  { kind: 'today' as const, label: 'Today', icon: Calendar },
                  { kind: 'upcoming' as const, label: 'Upcoming', icon: Calendar },
                  { kind: 'projects' as const, label: 'Projects', icon: FolderKanban },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = filter.kind === item.kind;
                return (
                  <button
                    key={item.kind}
                    type="button"
                    onClick={() => setFilter({ kind: item.kind })}
                    className={`os-snap relative w-full flex items-center justify-between px-3 py-2 rounded-[9px] cursor-pointer ${
                      active ? 'shadow-item' : 'hover:bg-white/[0.03]'
                    }`}
                    style={{
                      background: active ? 'var(--os-inset-active)' : undefined,
                      border: active ? '1px solid var(--os-border)' : '1px solid transparent',
                      color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    {active && (
                      <span
                        className="absolute left-0 top-1/2 -translate-y-1/2 w-[2px] h-3.5 rounded-r-full"
                        style={{ background: 'var(--os-signal)' }}
                      />
                    )}
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" strokeWidth={active ? 1.9 : 1.55} />
                      <span>{item.label}</span>
                    </span>
                    {item.kind === 'projects' && (
                      <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
                        {projects.filter((p) => p.status !== 'done').length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="pt-3 space-y-1" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
              <div className="flex items-center justify-between px-2.5 py-1">
                <span className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Lists
                </span>
                <button
                  type="button"
                  onClick={() => setAddingList((v) => !v)}
                  className="p-0.5 rounded hover:bg-white/[0.06] cursor-pointer"
                  style={{ color: 'var(--os-ink-muted)' }}
                  title="New List"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {addingList && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = newListName.trim();
                    if (!clean) return;
                    setCustomLists((prev) => [...prev, clean]);
                    setFilter({ kind: 'list', listName: clean });
                    setNewListName('');
                    setAddingList(false);
                  }}
                  className="px-1 pb-1.5"
                >
                  <input
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="List name + Enter"
                    className="w-full px-2.5 py-1.5 text-xs well well-interactive bg-transparent focus:outline-none"
                    autoFocus
                  />
                </form>
              )}

              {allLists.map((listName) => {
                const active = filter.kind === 'list' && filter.listName === listName;
                const count = topLevelTasks.filter((t) => t.listName === listName && t.status === 'todo').length;
                return (
                  <button
                    key={listName}
                    type="button"
                    onClick={() => setFilter({ kind: 'list', listName })}
                    className={`os-snap relative w-full flex items-center justify-between px-3 py-2 rounded-[9px] cursor-pointer ${
                      active ? 'shadow-item' : 'hover:bg-white/[0.03]'
                    }`}
                    style={{
                      background: active ? 'var(--os-inset-active)' : undefined,
                      border: active ? '1px solid var(--os-border)' : '1px solid transparent',
                      color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    {active && (
                      <span
                        className="absolute left-0 top-1/2 -translate-y-1/2 w-[2px] h-3.5 rounded-r-full"
                        style={{ background: 'var(--os-signal)' }}
                      />
                    )}
                    <span className="flex items-center gap-2.5 truncate">
                      <List className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{listName}</span>
                    </span>
                    <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </ObsidianTile>

          <TargetsBox currentDate={currentDate} />
        </div>

        {/* Right Pane: Tasks OR Projects */}
        <div className="min-w-0">
          {filter.kind === 'projects' ? (
            <ProjectsPane currentDate={currentDate} projects={projects} />
          ) : (
            <ObsidianTile className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Works to Do · Drag to prioritize
                  </p>
                  <h1 className="os-display text-xl mt-0.5" style={{ color: 'var(--os-ink)' }}>
                    {viewTitle}
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCompleted((v) => !v)}
                  className="os-snap px-3 py-1.5 well well-interactive text-xs cursor-pointer"
                  style={{
                    color: showCompleted ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    borderColor: showCompleted ? 'var(--os-border-strong)' : undefined,
                  }}
                >
                  {showCompleted ? 'Hide Completed' : 'Show Completed'}
                </button>
              </div>

              {feedback && (
                <div
                  className="text-xs px-3.5 py-2 well"
                  style={{ borderColor: 'var(--os-border-strong)', color: 'var(--os-ink)' }}
                >
                  {feedback}
                </div>
              )}

              <form onSubmit={handleQuickAdd} className="flex items-center gap-2.5 px-3.5 py-2.5 well well-interactive">
                <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
                <input
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  placeholder={`Add task to ${viewTitle} (#work @tomorrow !top3)...`}
                  className="w-full bg-transparent text-[13.5px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
                  style={{ color: 'var(--os-ink)' }}
                />
              </form>

              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext
                  items={filteredTasks.map((t) => t.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-2">
                    {filteredTasks.length === 0 && (
                      <div className="py-10 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
                        No tasks in {viewTitle}. Press Enter above or ⌘K to capture one.
                      </div>
                    )}
                    {filteredTasks.map((task) => (
                      <SortableTaskRow
                        key={task.id}
                        task={task}
                        subtasks={subtasksByParent.get(task.id) ?? []}
                        lists={allLists}
                        projects={projects}
                        currentDate={currentDate}
                        expanded={expandedTaskId === task.id}
                        onToggleExpand={() =>
                          setExpandedTaskId((curr) => (curr === task.id ? null : task.id))
                        }
                        onUpdate={async (id, patch) => {
                          try {
                            await updateMutation.mutateAsync({ id, patch });
                          } catch (err) {
                            setFeedback(err instanceof Error ? err.message : 'Update failed');
                          }
                        }}
                        onDelete={(id) => deleteMutation.mutate(id)}
                        onAddSubtask={async (parentId, title, listName) => {
                          await createMutation.mutateAsync({
                            title,
                            listName,
                            parentId,
                          });
                        }}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            </ObsidianTile>
          )}
        </div>
      </div>
    </div>
  );
}
