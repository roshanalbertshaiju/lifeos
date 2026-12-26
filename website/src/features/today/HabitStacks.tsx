import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Flame, Plus, Settings2, Trash2, X } from 'lucide-react';
import type { HabitWithLogDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface HabitStacksProps {
  date: string;
  habits: HabitWithLogDto[];
  onLogHabit: (habitId: string, payload: { date: string; value?: number; completed?: boolean }) => void;
  onCreateHabit: (payload: {
    name: string;
    groupName: string;
    type: 'binary' | 'numeric';
    targetValue: number;
    unit: string;
  }) => Promise<void>;
  onDeleteHabit?: (habitId: string) => void;
}

const DEFAULT_GROUPS = ['Morning', 'Supplements', 'Core', 'Daily'];

export function HabitStacks({
  date,
  habits,
  onLogHabit,
  onCreateHabit,
  onDeleteHabit,
}: HabitStacksProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [showRestDays, setShowRestDays] = useState(false);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [groupName, setGroupName] = useState('Supplements');
  const [type, setType] = useState<'binary' | 'numeric'>('binary');
  const [targetValue, setTargetValue] = useState('1');
  const [unit, setUnit] = useState('');

  const quickGroups = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const h of habits) {
      const g = h.groupName.trim();
      if (g && !seen.has(g)) {
        seen.add(g);
        out.push(g);
      }
    }
    for (const g of DEFAULT_GROUPS) {
      if (!seen.has(g)) {
        seen.add(g);
        out.push(g);
      }
    }
    return out;
  }, [habits]);

  // Zero-scan sorting: only active/scheduled (or completed) habits in main stack; open ones floated first
  const { grouped, restHabits } = useMemo(() => {
    const map = new Map<string, HabitWithLogDto[]>();
    const rest: HabitWithLogDto[] = [];
    for (const h of habits) {
      const isRestDay = !h.isScheduledToday && !h.log?.completed;
      if (isRestDay) {
        rest.push(h);
        continue;
      }
      const list = map.get(h.groupName) ?? [];
      list.push(h);
      map.set(h.groupName, list);
    }
    const entries = Array.from(map.entries()).map(([group, items]) => {
      const sorted = [...items].sort((a, b) => {
        const aDone = a.log?.completed ? 1 : 0;
        const bDone = b.log?.completed ? 1 : 0;
        return aDone - bDone;
      });
      return [group, sorted] as const;
    });
    return { grouped: entries, restHabits: rest };
  }, [habits]);

  const scheduledHabits = habits.filter((h) => h.isScheduledToday);
  const completedCount = scheduledHabits.filter((h) => h.log?.completed).length;
  const overallPct =
    scheduledHabits.length > 0 ? Math.round((completedCount / scheduledHabits.length) * 100) : 0;

  const handleHabitTap = (h: HabitWithLogDto) => {
    if (h.type === 'binary') {
      const next = !h.log?.completed;
      onLogHabit(h.id, { date, completed: next, value: next ? h.targetValue : 0 });
    } else {
      const step = h.targetValue >= 30 ? 15 : 1;
      const current = h.log?.value ?? 0;
      const next = current >= h.targetValue ? 0 : Math.min(h.targetValue * 2, current + step);
      onLogHabit(h.id, { date, value: next, completed: next >= h.targetValue });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateHabit({
      name: name.trim(),
      groupName: groupName.trim() || 'Daily',
      type,
      targetValue: Math.max(1, Number(targetValue) || 1),
      unit: unit.trim(),
    });
    setName('');
    setAdding(false);
  };

  return (
    <ObsidianTile className="p-5 space-y-4">
      {/* Header + Minimal Progress Bar */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
              Habit Stacks
            </h2>
            <span
              className="os-mono text-[11px] px-2 py-0.5 rounded-full well"
              style={{ color: 'var(--os-ink-secondary)' }}
            >
              {completedCount}/{scheduledHabits.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {onDeleteHabit && habits.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setManaging((v) => !v);
                  setConfirmDeleteId(null);
                }}
                className="os-snap text-xs px-2 py-1 well well-interactive cursor-pointer flex items-center gap-1"
                style={{
                  color: managing ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                  borderColor: managing ? 'var(--os-border-strong)' : undefined,
                }}
                title={managing ? 'Done managing habits' : 'Remove habits'}
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{managing ? 'Done' : 'Edit'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="os-snap text-xs px-2.5 py-1 well well-interactive cursor-pointer flex items-center gap-1"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>

        <div className="h-1.5 w-full progress-track">
          <div className="h-full progress-fill" style={{ width: `${overallPct}%` }} />
        </div>
      </div>

      {adding && (
        <form onSubmit={handleCreate} className="p-3.5 well space-y-2.5 text-xs">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Habit or supplement (e.g., Omega-3, Magnesium)"
            className="w-full px-3 py-2 well well-interactive bg-transparent focus:outline-none text-[13px]"
            autoFocus
          />
          {/* Quick-pick existing stack groups */}
          <div className="flex flex-wrap items-center gap-1.5">
            {quickGroups.map((g) => {
              const selected = groupName.trim().toLowerCase() === g.toLowerCase();
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroupName(g)}
                  className="os-snap px-2 py-1 text-[11px] os-mono well well-interactive cursor-pointer"
                  style={{
                    color: selected ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    borderColor: selected ? 'var(--os-border-strong)' : undefined,
                    background: selected ? 'var(--os-inset-active)' : undefined,
                  }}
                >
                  {g}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Or type custom group"
              className="px-3 py-2 well well-interactive bg-transparent focus:outline-none"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as 'binary' | 'numeric')}
              className="px-2.5 py-2 well focus:outline-none"
              style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
            >
              <option value="binary">1-Tap Check</option>
              <option value="numeric">Numeric Counter</option>
            </select>
          </div>
          {type === 'numeric' && (
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder="Target (e.g., 60)"
                className="px-3 py-2 well well-interactive bg-transparent focus:outline-none os-mono"
              />
              <input
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="Unit (m, L, pages)"
                className="px-3 py-2 well well-interactive bg-transparent focus:outline-none"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="os-snap px-3 py-1.5 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="os-snap chrome-btn px-3.5 py-1.5 rounded-md font-semibold cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Grouped Habit Quests */}
      <div className="space-y-4">
        {grouped.map(([group, items]) => {
          const isCollapsed = collapsed[group] ?? false;
          const groupScheduled = items.filter((h) => h.isScheduledToday);
          const groupDone = groupScheduled.filter((h) => h.log?.completed).length;

          return (
            <div key={group} className="space-y-2">
              <button
                type="button"
                onClick={() => setCollapsed((prev) => ({ ...prev, [group]: !prev[group] }))}
                className="w-full flex items-center justify-between os-mono text-[11px] uppercase tracking-[0.09em] cursor-pointer"
                style={{ color: 'var(--os-ink-dim)' }}
              >
                <span className="flex items-center gap-1.5">
                  {isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>{group}</span>
                </span>
                <span>
                  {groupDone}/{groupScheduled.length}
                </span>
              </button>

              {!isCollapsed && (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2">
                  {items.map((h) => {
                    const isDone = Boolean(h.log?.completed);
                    const val = h.log?.value ?? 0;
                    const restDay = !h.isScheduledToday && !isDone;
                    const progressPct =
                      h.type === 'numeric'
                        ? Math.min(100, Math.round((val / Math.max(1, h.targetValue)) * 100))
                        : isDone
                          ? 100
                          : 0;

                    const isConfirmingDelete = confirmDeleteId === h.id;

                    return (
                      <div
                        key={h.id}
                        className={`group relative overflow-hidden flex flex-col gap-2 ${
                          isDone ? 'shadow-settled' : 'shadow-item'
                        }`}
                        style={{
                          opacity: restDay ? 0.45 : 1,
                        }}
                      >
                        {/* Subtle recessed luminance wash for active numeric progress */}
                        {!isDone && progressPct > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 pointer-events-none transition-all duration-300"
                            style={{
                              width: `${progressPct}%`,
                              background: 'var(--os-signal-soft)',
                            }}
                          />
                        )}

                        <div className="relative z-10 flex items-center justify-between gap-2 px-3.5 py-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (isConfirmingDelete) return;
                              handleHabitTap(h);
                            }}
                            className="os-snap flex-1 flex items-center justify-between gap-2.5 min-w-0 text-left cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0 transition-colors"
                                style={
                                  isDone
                                    ? {
                                        background: 'var(--os-inset-active)',
                                        border: '1px solid var(--os-border-strong)',
                                        color: 'var(--os-ink)',
                                      }
                                    : {
                                        background: 'var(--os-well-bg)',
                                        border: '1.5px solid var(--os-border-strong)',
                                        boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.75)',
                                      }
                                }
                              >
                                {isDone && <Check className="w-2.5 h-2.5" strokeWidth={2.7} />}
                              </span>
                              <span
                                className={`text-[13.5px] leading-snug truncate ${
                                  isDone ? '' : 'font-medium'
                                }`}
                                style={{ color: isDone ? 'var(--os-ink-muted)' : 'var(--os-ink)' }}
                              >
                                {h.name}
                              </span>
                            </div>

                            {!isConfirmingDelete && (
                              <div className="flex items-center gap-2 shrink-0">
                                {(h.streak ?? 0) >= 2 && (
                                  <span
                                    className="os-mono text-[10px] px-1.5 py-0.5 rounded-full well inline-flex items-center gap-0.5"
                                    style={{
                                      color: isDone ? 'var(--os-ink-secondary)' : 'var(--os-ink-muted)',
                                    }}
                                    title={`${h.streak}-day scheduled streak`}
                                  >
                                    <Flame className="w-2.5 h-2.5" />
                                    <span>{h.streak}d</span>
                                  </span>
                                )}
                                <span
                                  className="os-mono text-[11px]"
                                  style={{
                                    color: isDone
                                      ? 'var(--os-ink-dim)'
                                      : progressPct > 0
                                        ? 'var(--os-ink-secondary)'
                                        : 'var(--os-ink-muted)',
                                  }}
                                >
                                  {h.type === 'numeric'
                                    ? `${val}/${h.targetValue}${h.unit}`
                                    : restDay
                                      ? 'rest'
                                      : h.autoSource !== 'manual'
                                        ? h.autoSource.replace('_mins', '')
                                        : isDone
                                          ? 'done'
                                          : '+'}
                                </span>
                              </div>
                            )}
                          </button>

                          {onDeleteHabit && (
                            isConfirmingDelete ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    onDeleteHabit(h.id);
                                  }}
                                  className="os-snap chrome-btn px-2 py-0.5 text-[10.5px] font-semibold rounded cursor-pointer"
                                >
                                  Remove
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="os-snap p-1 well well-interactive cursor-pointer"
                                  style={{ color: 'var(--os-ink-muted)' }}
                                  aria-label="Cancel remove"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(h.id)}
                                className={`os-snap p-1 rounded cursor-pointer shrink-0 transition-opacity ${
                                  managing
                                    ? 'opacity-100'
                                    : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                                }`}
                                style={{ color: 'var(--os-ink-muted)' }}
                                aria-label={`Remove ${h.name}`}
                                title={`Remove ${h.name} (preserves history)`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>

                        {/* Crisp Bottom Progress Hairline for Numeric Habits */}
                        {h.type === 'numeric' && (
                          <div className="relative z-10 px-3.5 pb-2.5 -mt-1">
                            <div className="h-1 w-full progress-track">
                              <div
                                className="h-full progress-fill"
                                style={{
                                  width: `${progressPct}%`,
                                  opacity: isDone ? 0.45 : 1,
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* Quiet Collapsed Rest-Day Disclosure */}
        {restHabits.length > 0 && (
          <div className="pt-2 space-y-2" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
            <button
              type="button"
              onClick={() => setShowRestDays((v) => !v)}
              className="w-full flex items-center justify-between os-mono text-[10.5px] uppercase tracking-[0.08em] cursor-pointer"
              style={{ color: 'var(--os-ink-dim)' }}
            >
              <span className="flex items-center gap-1.5">
                {showRestDays ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                <span>{restHabits.length} rest {restHabits.length === 1 ? 'habit' : 'habits'} today</span>
              </span>
              <span>optional</span>
            </button>
            {showRestDays && (
              <div className="space-y-1.5">
                {restHabits.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => handleHabitTap(h)}
                    className="os-snap w-full px-3 py-2 well well-interactive flex items-center justify-between text-xs cursor-pointer opacity-70 hover:opacity-100"
                  >
                    <span className="truncate" style={{ color: 'var(--os-ink-secondary)' }}>
                      {h.name}
                    </span>
                    <span className="os-mono text-[10.5px]" style={{ color: 'var(--os-ink-dim)' }}>
                      + bonus
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </ObsidianTile>
  );
}
