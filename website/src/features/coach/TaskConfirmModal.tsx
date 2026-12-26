import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';

export type MutatingTaskTool =
  | 'create_task'
  | 'update_task'
  | 'delete_task'
  | 'create_habit'
  | 'log_habit'
  | 'delete_habit'
  | 'create_target'
  | 'seal_day_shutdown';

export interface PendingTaskConfirmation {
  id: string;
  tool: MutatingTaskTool;
  args: Record<string, unknown>;
}

interface TaskConfirmModalProps {
  pending: PendingTaskConfirmation | null;
  currentDate: string;
  onConfirm: (editedArgs: Record<string, unknown>) => void;
  onReject: () => void;
}

const LIST_OPTIONS = ['Inbox', 'Work', 'Studies', 'Personal'];
const HABIT_GROUPS = ['Supplements', 'Morning', 'Core', 'Daily'];

function strVal(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function TaskConfirmModal({
  pending,
  currentDate,
  onConfirm,
  onReject,
}: TaskConfirmModalProps) {
  const [title, setTitle] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [listName, setListName] = useState('Inbox');
  const [scheduledDate, setScheduledDate] = useState('');
  const [status, setStatus] = useState<string>('');
  const [isTop3, setIsTop3] = useState<'keep' | 'true' | 'false'>('keep');
  const [habitName, setHabitName] = useState('');
  const [habitGroup, setHabitGroup] = useState('Supplements');
  const [habitType, setHabitType] = useState<'binary' | 'numeric'>('binary');
  const [habitTarget, setHabitTarget] = useState('1');
  const [habitUnit, setHabitUnit] = useState('');
  const [habitCompleted, setHabitCompleted] = useState(true);
  const [targetPeriodType, setTargetPeriodType] = useState<'weekly' | 'monthly'>('weekly');
  const [reflectionWin, setReflectionWin] = useState('');
  const [reflectionBlocker, setReflectionBlocker] = useState('');
  const [reflectionNext, setReflectionNext] = useState('');

  useEffect(() => {
    if (!pending) return;
    const a = pending.args;
    setTitle(strVal(a.title));
    setTaskTitle(strVal(a.taskTitle));
    setNewTitle(strVal(a.newTitle));
    setListName(strVal(a.listName) || (pending.tool === 'create_task' ? 'Inbox' : ''));
    setScheduledDate(
      strVal(a.scheduledDate) || (pending.tool === 'create_task' ? 'today' : ''),
    );
    setStatus(strVal(a.status));
    if (typeof a.isTop3 === 'boolean') {
      setIsTop3(a.isTop3 ? 'true' : 'false');
    } else {
      setIsTop3(pending.tool === 'create_task' ? 'false' : 'keep');
    }
    setHabitName(strVal(a.habitName) || strVal(a.name));
    setHabitGroup(strVal(a.groupName) || 'Supplements');
    setHabitType(a.type === 'numeric' ? 'numeric' : 'binary');
    setHabitTarget(typeof a.targetValue === 'number' ? String(a.targetValue) : '1');
    setHabitUnit(strVal(a.unit));
    setHabitCompleted(a.completed !== false);
    setTargetPeriodType(a.periodType === 'monthly' ? 'monthly' : 'weekly');
    setReflectionWin(strVal(a.reflectionWin));
    setReflectionBlocker(strVal(a.reflectionBlocker));
    setReflectionNext(strVal(a.reflectionNext));
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onReject();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onReject, pending]);

  if (!pending) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextArgs: Record<string, unknown> = { ...pending.args };

    if (pending.tool === 'create_task') {
      const cleanTitle = title.trim();
      if (!cleanTitle) return;
      nextArgs.title = cleanTitle;
      nextArgs.listName = listName.trim() || 'Inbox';
      nextArgs.scheduledDate = scheduledDate.trim() || 'today';
      nextArgs.isTop3 = isTop3 === 'true';
    } else if (pending.tool === 'update_task') {
      if (taskTitle.trim()) {
        if (taskTitle.trim() !== String(pending.args.taskTitle ?? '').trim()) {
          delete nextArgs.taskId;
        }
        nextArgs.taskTitle = taskTitle.trim();
      }
      if (newTitle.trim()) nextArgs.newTitle = newTitle.trim();
      else delete nextArgs.newTitle;

      if (status) nextArgs.status = status;
      else delete nextArgs.status;

      if (scheduledDate.trim()) nextArgs.scheduledDate = scheduledDate.trim();
      else delete nextArgs.scheduledDate;

      if (listName.trim()) nextArgs.listName = listName.trim();
      else delete nextArgs.listName;

      if (isTop3 === 'true') nextArgs.isTop3 = true;
      else if (isTop3 === 'false') nextArgs.isTop3 = false;
      else delete nextArgs.isTop3;
    } else if (pending.tool === 'delete_task') {
      if (taskTitle.trim()) {
        if (taskTitle.trim() !== String(pending.args.taskTitle ?? '').trim()) {
          delete nextArgs.taskId;
        }
        nextArgs.taskTitle = taskTitle.trim();
      }
    } else if (pending.tool === 'create_habit') {
      const cleanName = habitName.trim();
      if (!cleanName) return;
      nextArgs.name = cleanName;
      nextArgs.groupName = habitGroup.trim() || 'Supplements';
      nextArgs.type = habitType;
      if (habitType === 'numeric') {
        nextArgs.targetValue = Math.max(1, Number(habitTarget) || 1);
        nextArgs.unit = habitUnit.trim();
      }
    } else if (pending.tool === 'log_habit') {
      const cleanName = habitName.trim();
      if (!cleanName) return;
      if (cleanName !== String(pending.args.habitName ?? '').trim()) {
        delete nextArgs.habitId;
      }
      nextArgs.habitName = cleanName;
      nextArgs.completed = habitCompleted;
      if (!habitCompleted) delete nextArgs.value;
    } else if (pending.tool === 'delete_habit') {
      const cleanName = habitName.trim();
      if (!cleanName) return;
      if (cleanName !== String(pending.args.habitName ?? '').trim()) {
        delete nextArgs.habitId;
      }
      nextArgs.habitName = cleanName;
    } else if (pending.tool === 'create_target') {
      const cleanTitle = title.trim();
      if (!cleanTitle) return;
      nextArgs.title = cleanTitle;
      nextArgs.periodType = targetPeriodType;
    } else if (pending.tool === 'seal_day_shutdown') {
      nextArgs.date = strVal(pending.args.date) || 'today';
      if (reflectionWin.trim()) nextArgs.reflectionWin = reflectionWin.trim();
      if (reflectionBlocker.trim()) nextArgs.reflectionBlocker = reflectionBlocker.trim();
      if (reflectionNext.trim()) nextArgs.reflectionNext = reflectionNext.trim();
    }

    onConfirm(nextArgs);
  };

  const badgeLabel =
    pending.tool === 'create_task'
      ? 'Create Task'
      : pending.tool === 'update_task'
        ? 'Modify Task'
        : pending.tool === 'delete_task'
          ? 'Delete Task'
          : pending.tool === 'create_habit'
            ? 'Add Habit'
            : pending.tool === 'log_habit'
              ? 'Log Habit'
              : pending.tool === 'delete_habit'
                ? 'Remove Habit'
                : pending.tool === 'create_target'
                  ? 'Add Target'
                  : 'Seal Shutdown';

  const BadgeIcon =
    pending.tool === 'create_task' ||
    pending.tool === 'create_habit' ||
    pending.tool === 'create_target'
      ? Plus
      : pending.tool === 'update_task'
        ? Pencil
        : pending.tool === 'log_habit' || pending.tool === 'seal_day_shutdown'
          ? Check
          : Trash2;

  const modal = (
    <div
      className="os-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(4, 4, 6, 0.84)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Confirm AI task action"
    >
      <form
        onSubmit={handleSubmit}
        className="os-modal-panel obsidian-tile obsidian-tile-raised live-shine-edge w-full max-w-md p-5 space-y-4"
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 pb-3"
          style={{ borderBottom: '1px solid var(--os-border-subtle)' }}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span
                className="os-mono text-[10.5px] uppercase tracking-[0.08em] px-2 py-0.5 well flex items-center gap-1"
                style={{ color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
              >
                <BadgeIcon className="w-3 h-3" />
                <span>{badgeLabel}</span>
              </span>
              <span className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-dim)' }}>
                Voice Action
              </span>
            </div>
            <h3 className="os-display text-[15.5px]" style={{ color: 'var(--os-ink)' }}>
              Confirm what Coach heard
            </h3>
            <p className="text-[12px]" style={{ color: 'var(--os-ink-muted)' }}>
              Review or tweak any misheard text before applying it to Daily OS ({currentDate}).
            </p>
          </div>
          <button
            type="button"
            onClick={onReject}
            className="os-snap p-1.5 well well-interactive cursor-pointer shrink-0"
            style={{ color: 'var(--os-ink-muted)' }}
            aria-label="Reject task change"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3 text-xs">
          {pending.tool === 'create_task' && (
            <>
              <div className="space-y-1.5">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Task Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  autoFocus
                  required
                  className="w-full bg-transparent px-3 py-2 text-[13.5px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                    List
                  </label>
                  <select
                    value={LIST_OPTIONS.includes(listName) ? listName : 'Inbox'}
                    onChange={(e) => setListName(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs well well-interactive focus:outline-none cursor-pointer"
                    style={{ color: 'var(--os-ink)' }}
                  >
                    {LIST_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} style={{ background: '#0E0E11', color: '#F2F2F5' }}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Schedule
                  </label>
                  <input
                    type="text"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    placeholder="today, tomorrow, backlog"
                    className="w-full bg-transparent px-2.5 py-2 text-xs os-mono well well-interactive focus:outline-none"
                    style={{ color: 'var(--os-ink)' }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5">
                  {(['today', 'tomorrow', 'backlog'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setScheduledDate(preset)}
                      className="os-snap px-2 py-1 text-[11px] os-mono well well-interactive cursor-pointer"
                      style={{
                        color: scheduledDate.toLowerCase() === preset ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                        borderColor: scheduledDate.toLowerCase() === preset ? 'var(--os-border-strong)' : undefined,
                      }}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setIsTop3((cur) => (cur === 'true' ? 'false' : 'true'))}
                  className="os-snap px-2.5 py-1 text-[11px] well well-interactive cursor-pointer flex items-center gap-1.5"
                  style={{
                    color: isTop3 === 'true' ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    borderColor: isTop3 === 'true' ? 'var(--os-border-strong)' : undefined,
                  }}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{isTop3 === 'true' ? 'Daily Top 3: On' : 'Pin to Top 3'}</span>
                </button>
              </div>
            </>
          )}

          {pending.tool === 'update_task' && (
            <>
              <div className="space-y-1.5">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Target Task
                </label>
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder={strVal(pending.args.taskId) || 'Task name'}
                  autoFocus
                  className="w-full bg-transparent px-3 py-2 text-[13px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>

              {(newTitle || pending.args.newTitle !== undefined) && (
                <div className="space-y-1.5">
                  <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Rename To
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    className="w-full bg-transparent px-3 py-2 text-[13px] well well-interactive focus:outline-none"
                    style={{ color: 'var(--os-ink)' }}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs well well-interactive focus:outline-none cursor-pointer"
                    style={{ color: 'var(--os-ink)' }}
                  >
                    <option value="" style={{ background: '#0E0E11', color: '#F2F2F5' }}>No change</option>
                    <option value="done" style={{ background: '#0E0E11', color: '#F2F2F5' }}>Mark Done</option>
                    <option value="todo" style={{ background: '#0E0E11', color: '#F2F2F5' }}>Mark To Do</option>
                    <option value="dropped" style={{ background: '#0E0E11', color: '#F2F2F5' }}>Drop Task</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Schedule
                  </label>
                  <input
                    type="text"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    placeholder="No change"
                    className="w-full bg-transparent px-2.5 py-2 text-xs os-mono well well-interactive focus:outline-none"
                    style={{ color: 'var(--os-ink)' }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="os-mono text-[10.5px] uppercase mr-1" style={{ color: 'var(--os-ink-dim)' }}>
                  Top 3:
                </span>
                {(
                  [
                    { val: 'keep', label: 'No change' },
                    { val: 'true', label: 'Pin Top 3' },
                    { val: 'false', label: 'Unpin' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => setIsTop3(opt.val)}
                    className="os-snap px-2 py-1 text-[11px] well well-interactive cursor-pointer"
                    style={{
                      color: isTop3 === opt.val ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      borderColor: isTop3 === opt.val ? 'var(--os-border-strong)' : undefined,
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {pending.tool === 'delete_task' && (
            <div className="space-y-2.5">
              <div className="space-y-1.5">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Task To Permanently Delete
                </label>
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder={strVal(pending.args.taskId) || 'Task name'}
                  autoFocus
                  className="w-full bg-transparent px-3 py-2 text-[13.5px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>
              <p className="text-[11.5px] px-3 py-2 well" style={{ color: 'var(--os-ink-muted)' }}>
                This permanently removes the task from Daily OS. Reject if Coach misheard you.
              </p>
            </div>
          )}

          {pending.tool === 'create_habit' && (
            <>
              <div className="space-y-1.5">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Habit / Supplement Name
                </label>
                <input
                  type="text"
                  value={habitName}
                  onChange={(e) => setHabitName(e.target.value)}
                  autoFocus
                  required
                  className="w-full bg-transparent px-3 py-2 text-[13.5px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {HABIT_GROUPS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setHabitGroup(g)}
                    className="os-snap px-2 py-1 text-[11px] os-mono well well-interactive cursor-pointer"
                    style={{
                      color: habitGroup.toLowerCase() === g.toLowerCase() ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      borderColor: habitGroup.toLowerCase() === g.toLowerCase() ? 'var(--os-border-strong)' : undefined,
                    }}
                  >
                    {g}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Group
                  </label>
                  <input
                    type="text"
                    value={habitGroup}
                    onChange={(e) => setHabitGroup(e.target.value)}
                    className="w-full bg-transparent px-2.5 py-2 text-xs well well-interactive focus:outline-none"
                    style={{ color: 'var(--os-ink)' }}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                    Type
                  </label>
                  <select
                    value={habitType}
                    onChange={(e) => setHabitType(e.target.value as 'binary' | 'numeric')}
                    className="w-full px-2.5 py-2 text-xs well well-interactive focus:outline-none cursor-pointer"
                    style={{ color: 'var(--os-ink)' }}
                  >
                    <option value="binary" style={{ background: '#0E0E11', color: '#F2F2F5' }}>1-Tap Check</option>
                    <option value="numeric" style={{ background: '#0E0E11', color: '#F2F2F5' }}>Numeric Counter</option>
                  </select>
                </div>
              </div>

              {habitType === 'numeric' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    value={habitTarget}
                    onChange={(e) => setHabitTarget(e.target.value)}
                    placeholder="Target (e.g. 2)"
                    className="w-full bg-transparent px-2.5 py-2 text-xs os-mono well well-interactive focus:outline-none"
                    style={{ color: 'var(--os-ink)' }}
                  />
                  <input
                    type="text"
                    value={habitUnit}
                    onChange={(e) => setHabitUnit(e.target.value)}
                    placeholder="Unit (caps, g, m)"
                    className="w-full bg-transparent px-2.5 py-2 text-xs well well-interactive focus:outline-none"
                    style={{ color: 'var(--os-ink)' }}
                  />
                </div>
              )}
            </>
          )}

          {pending.tool === 'log_habit' && (
            <>
              <div className="space-y-1.5">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Habit / Supplement
                </label>
                <input
                  type="text"
                  value={habitName}
                  onChange={(e) => setHabitName(e.target.value)}
                  autoFocus
                  required
                  className="w-full bg-transparent px-3 py-2 text-[13.5px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHabitCompleted(true)}
                  className="os-snap flex-1 py-2 text-xs well well-interactive cursor-pointer"
                  style={{
                    color: habitCompleted ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    borderColor: habitCompleted ? 'var(--os-border-strong)' : undefined,
                  }}
                >
                  Check Off (Done)
                </button>
                <button
                  type="button"
                  onClick={() => setHabitCompleted(false)}
                  className="os-snap flex-1 py-2 text-xs well well-interactive cursor-pointer"
                  style={{
                    color: !habitCompleted ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    borderColor: !habitCompleted ? 'var(--os-border-strong)' : undefined,
                  }}
                >
                  Uncheck
                </button>
              </div>
            </>
          )}

          {pending.tool === 'delete_habit' && (
            <div className="space-y-2.5">
              <div className="space-y-1.5">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Habit / Supplement To Remove
                </label>
                <input
                  type="text"
                  value={habitName}
                  onChange={(e) => setHabitName(e.target.value)}
                  autoFocus
                  required
                  className="w-full bg-transparent px-3 py-2 text-[13.5px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>
              <p className="text-[11.5px] px-3 py-2 well" style={{ color: 'var(--os-ink-muted)' }}>
                Removes this item from Habit Stacks while keeping your past completion history intact.
              </p>
            </div>
          )}

          {pending.tool === 'create_target' && (
            <>
              <div className="space-y-1.5">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Target Outcome
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  autoFocus
                  required
                  className="w-full bg-transparent px-3 py-2 text-[13.5px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>
              <div className="flex items-center gap-2">
                {(['weekly', 'monthly'] as const).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setTargetPeriodType(pt)}
                    className="os-snap flex-1 py-2 text-xs capitalize well well-interactive cursor-pointer"
                    style={{
                      color: targetPeriodType === pt ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      borderColor: targetPeriodType === pt ? 'var(--os-border-strong)' : undefined,
                    }}
                  >
                    {pt}
                  </button>
                ))}
              </div>
            </>
          )}

          {pending.tool === 'seal_day_shutdown' && (
            <div className="space-y-2.5">
              <div className="space-y-1">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Today&apos;s Win
                </label>
                <input
                  type="text"
                  value={reflectionWin}
                  onChange={(e) => setReflectionWin(e.target.value)}
                  placeholder="Optional 1-line win"
                  className="w-full bg-transparent px-3 py-2 text-[13px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>
              <div className="space-y-1">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Main Blocker
                </label>
                <input
                  type="text"
                  value={reflectionBlocker}
                  onChange={(e) => setReflectionBlocker(e.target.value)}
                  placeholder="Optional friction note"
                  className="w-full bg-transparent px-3 py-2 text-[13px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>
              <div className="space-y-1">
                <label className="os-mono text-[10.5px] uppercase tracking-[0.07em]" style={{ color: 'var(--os-ink-dim)' }}>
                  Tomorrow&apos;s First Move
                </label>
                <input
                  type="text"
                  value={reflectionNext}
                  onChange={(e) => setReflectionNext(e.target.value)}
                  placeholder="Optional #1 opener for tomorrow"
                  className="w-full bg-transparent px-3 py-2 text-[13px] well well-interactive focus:outline-none"
                  style={{ color: 'var(--os-ink)' }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          className="flex items-center justify-end gap-2 pt-3"
          style={{ borderTop: '1px solid var(--os-border-subtle)' }}
        >
          <button
            type="button"
            onClick={onReject}
            className="os-snap px-3.5 py-2 text-xs well well-interactive cursor-pointer flex items-center gap-1.5"
            style={{ color: 'var(--os-ink-secondary)' }}
          >
            <X className="w-3.5 h-3.5" />
            <span>Reject</span>
          </button>
          <button
            type="submit"
            disabled={
              ((pending.tool === 'create_task' || pending.tool === 'create_target') && !title.trim()) ||
              ((pending.tool === 'create_habit' ||
                pending.tool === 'log_habit' ||
                pending.tool === 'delete_habit') &&
                !habitName.trim())
            }
            className="os-snap chrome-btn px-4 py-2 text-xs font-semibold cursor-pointer flex items-center gap-1.5 disabled:opacity-45"
            style={{ borderRadius: 'var(--os-radius-sm)' }}
          >
            <Check className="w-3.5 h-3.5" />
            <span>
              {pending.tool === 'delete_task'
                ? 'Confirm Delete'
                : pending.tool === 'delete_habit'
                  ? 'Confirm Remove'
                  : 'Confirm & Apply'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );

  return createPortal(modal, document.body);
}
