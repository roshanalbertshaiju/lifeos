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
import { parseQuickTaskInput } from '@daily-os/shared';
import { api, type ProjectDto, type TaskDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { useFocusTimer } from '@/app/FocusTimerProvider';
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
  const { startFocus } = useFocusTimer();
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
        background: done ? 'transparent' : 'var(--os-inset-bg)',
        border: `1px solid ${expanded ? 'var(--os-shine-rim)' : done ? 'transparent' : 'var(--os-border)'}`,
        borderRadius: 'var(--os-radius-sm)',
      }}
      className="transition-colors"
    >
      <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label="Drag to reorder"
            className="cursor-grab active:cursor-grabbing p-0.5 shrink-0"
            style={{ color: 'var(--os-ink-dim)' }}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void onUpdate(task.id, { status: done ? 'todo' : 'done' })}
            className="os-snap flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
          >
            <span
              className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                done ? 'chrome-btn font-bold' : ''
              }`}
              style={done ? undefined : { border: '1.5px solid var(--os-border-strong)' }}
            >
              {done && <Check className="w-2.5 h-2.5" strokeWidth={2.6} />}
            </span>
            <span className={`truncate ${done ? 'line-through opacity-45' : 'font-medium'}`}>
              {task.title}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {subtasks.length > 0 && (
            <span className="os-mono px-1.5 py-0.5 rounded well" style={{ color: 'var(--os-ink-muted)' }}>
              {doneSubs}/{subtasks.length}
            </span>
          )}
          {task.recurrenceRule && (
            <span title={`Repeats: ${task.recurrenceRule}`} style={{ color: 'var(--os-ink-muted)' }}>
              <Repeat className="w-3 h-3" />
            </span>
          )}
          {task.scheduledDate && (
            <span className="os-mono hidden sm:inline" style={{ color: 'var(--os-ink-dim)' }}>
              {task.scheduledDate === currentDate ? 'Today' : task.scheduledDate.slice(5)}
            </span>
          )}
          {task.dueDate && (
            <span
              className="os-mono px-1.5 py-0.5 rounded"
              style={{
                border: '1px solid var(--os-shine-rim)',
                color: 'var(--os-shine-bright)',
                background: 'var(--os-shine-soft)',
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
              className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
              style={{ color: task.isTop3 ? 'var(--os-shine-bright)' : 'var(--os-ink-dim)' }}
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
              className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <Play className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            aria-label="Toggle task details"
            className="os-snap p-1 rounded hover:bg-white/10 cursor-pointer"
            style={{ color: 'var(--os-ink-dim)' }}
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="px-3 pb-3 pt-2 space-y-3 text-xs" style={{ borderTop: '1px solid var(--os-border)' }}>
          {/* Schedule / Deadline / List / Project / Recurrence controls */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <label className="space-y-1">
              <span className="block os-mono" style={{ color: 'var(--os-ink-dim)' }}>Do Date</span>
              <input
                type="date"
                value={task.scheduledDate || ''}
                onChange={(e) => void onUpdate(task.id, { scheduledDate: e.target.value || null })}
                className="w-full px-2 py-1 well bg-transparent os-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="block os-mono" style={{ color: 'var(--os-ink-dim)' }}>Deadline</span>
              <input
                type="date"
                value={task.dueDate || ''}
                onChange={(e) => void onUpdate(task.id, { dueDate: e.target.value || null })}
                className="w-full px-2 py-1 well bg-transparent os-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="block os-mono" style={{ color: 'var(--os-ink-dim)' }}>List</span>
              <select
                value={task.listName}
                onChange={(e) => void onUpdate(task.id, { listName: e.target.value })}
                className="w-full px-2 py-1 well"
                style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
              >
                {lists.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block os-mono" style={{ color: 'var(--os-ink-dim)' }}>Project</span>
              <select
                value={task.projectId || ''}
                onChange={(e) => void onUpdate(task.id, { projectId: e.target.value || null })}
                className="w-full px-2 py-1 well"
                style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
              >
                <option value="">None</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 col-span-2 sm:col-span-1">
              <span className="block os-mono" style={{ color: 'var(--os-ink-dim)' }}>Repeat</span>
              <select
                value={task.recurrenceRule || ''}
                onChange={(e) => void onUpdate(task.id, { recurrenceRule: e.target.value || null })}
                className="w-full px-2 py-1 well"
                style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
              >
                {RECURRENCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
          </div>

          {/* Subtasks */}
          <div className="space-y-1.5">
            <span className="os-mono uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
              Subtasks ({doneSubs}/{subtasks.length})
            </span>
            {subtasks.map((s) => {
              const sDone = s.status === 'done';
              return (
                <div key={s.id} className="flex items-center justify-between gap-2 px-2 py-1.5 well">
                  <button
                    type="button"
                    onClick={() => void onUpdate(s.id, { status: sDone ? 'todo' : 'done' })}
                    className="os-snap flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 ${
                        sDone ? 'chrome-btn font-bold' : ''
                      }`}
                      style={sDone ? undefined : { border: '1.5px solid var(--os-border-strong)' }}
                    >
                      {sDone && <Check className="w-2.5 h-2.5" strokeWidth={2.8} />}
                    </span>
                    <span className={`truncate ${sDone ? 'line-through opacity-45' : ''}`}>
                      {s.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(s.id)}
                    className="p-0.5 cursor-pointer"
                    style={{ color: 'var(--os-ink-dim)' }}
                  >
                    <Trash2 className="w-3 h-3" />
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
              className="flex items-center gap-2 px-2 py-1.5 well"
            >
              <Plus className="w-3 h-3 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
              <input
                value={subDraft}
                onChange={(e) => setSubDraft(e.target.value)}
                placeholder="Add subtask..."
                className="w-full bg-transparent focus:outline-none"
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
              className="w-full p-2 os-mono well bg-transparent focus:outline-none resize-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onDelete(task.id)}
                className="os-snap px-2.5 py-1 well cursor-pointer flex items-center gap-1"
                style={{ color: 'var(--os-ink-dim)' }}
              >
                <Trash2 className="w-3 h-3" />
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

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
    void queryClient.invalidateQueries({ queryKey: ['today'] });
  };

  const createMutation = useMutation({ mutationFn: api.createTask, onSuccess: invalidateAll });
  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateTask(id, patch),
    onSuccess: (res) => {
      if (res.spawnedTask) {
        setFeedback(`Next recurring instance scheduled for ${res.spawnedTask.scheduledDate}`);
        window.setTimeout(() => setFeedback(null), 3000);
      }
      invalidateAll();
    },
  });
  const reorderMutation = useMutation({ mutationFn: api.reorderTasks, onSuccess: invalidateAll });
  const deleteMutation = useMutation({ mutationFn: api.deleteTask, onSuccess: invalidateAll });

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
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <div className="grid grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)] gap-4 items-start">
        {/* Left Navigation + Weekly/Monthly Targets Rail */}
        <div className="space-y-3">
          <ObsidianTile className="p-3 space-y-2 text-xs">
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
                    className="os-snap w-full flex items-center justify-between px-2.5 py-2 rounded-lg cursor-pointer"
                    style={{
                      background: active ? 'var(--os-inset-active)' : 'transparent',
                      border: active ? '1px solid var(--os-border-strong)' : '1px solid transparent',
                      color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="w-3.5 h-3.5" />
                      <span>{item.label}</span>
                    </span>
                    {item.kind === 'projects' && (
                      <span className="os-mono" style={{ color: 'var(--os-ink-dim)' }}>
                        {projects.filter((p) => p.status !== 'done').length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 space-y-1" style={{ borderTop: '1px solid var(--os-border)' }}>
              <div className="flex items-center justify-between px-2 py-1">
                <span className="os-mono uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
                  Lists
                </span>
                <button
                  type="button"
                  onClick={() => setAddingList((v) => !v)}
                  className="cursor-pointer"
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
                  className="px-2 pb-1"
                >
                  <input
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="List name + Enter"
                    className="w-full px-2 py-1 well bg-transparent focus:outline-none"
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
                    className="os-snap w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer"
                    style={{
                      background: active ? 'var(--os-inset-active)' : 'transparent',
                      border: active ? '1px solid var(--os-border-strong)' : '1px solid transparent',
                      color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <List className="w-3.5 h-3.5" />
                      <span>{listName}</span>
                    </span>
                    <span className="os-mono" style={{ color: 'var(--os-ink-dim)' }}>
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
            <ObsidianTile className="p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
                    Works to Do · Drag to prioritize
                  </p>
                  <h1 className="os-display text-lg">{viewTitle}</h1>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCompleted((v) => !v)}
                  className="os-snap px-2.5 py-1 well text-xs cursor-pointer"
                  style={{ color: showCompleted ? 'var(--os-shine-bright)' : 'var(--os-ink-muted)' }}
                >
                  {showCompleted ? 'Hide Completed' : 'Show Completed'}
                </button>
              </div>

              {feedback && (
                <div
                  className="text-xs px-3 py-2 well"
                  style={{ borderColor: 'var(--os-shine-rim)', color: 'var(--os-shine-bright)' }}
                >
                  {feedback}
                </div>
              )}

              <form onSubmit={handleQuickAdd} className="flex items-center gap-2 px-3 py-2.5 well">
                <Plus className="w-4 h-4 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
                <input
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  placeholder={`Add task to ${viewTitle} (supports #work @tomorrow !top3)...`}
                  className="w-full bg-transparent text-xs focus:outline-none"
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
                      <div className="py-8 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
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
