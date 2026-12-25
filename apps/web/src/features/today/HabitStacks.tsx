import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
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
}

export function HabitStacks({ date, habits, onLogHabit, onCreateHabit }: HabitStacksProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [groupName, setGroupName] = useState('Daily');
  const [type, setType] = useState<'binary' | 'numeric'>('binary');
  const [targetValue, setTargetValue] = useState('1');
  const [unit, setUnit] = useState('');

  const grouped = useMemo(() => {
    const map = new Map<string, HabitWithLogDto[]>();
    for (const h of habits) {
      const list = map.get(h.groupName) ?? [];
      list.push(h);
      map.set(h.groupName, list);
    }
    return Array.from(map.entries());
  }, [habits]);

  const scheduledHabits = habits.filter((h) => h.isScheduledToday);
  const completedCount = scheduledHabits.filter((h) => h.log?.completed).length;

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
    <ObsidianTile className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="os-display text-sm">Habit Stacks</h2>
          <span className="os-mono text-xs px-2 py-0.5 rounded-full well" style={{ color: 'var(--os-ink)' }}>
            {completedCount}/{scheduledHabits.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="os-snap text-xs px-2 py-1 well cursor-pointer flex items-center gap-1"
          style={{ color: 'var(--os-ink-muted)' }}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
      </div>

      {adding && (
        <form onSubmit={handleCreate} className="p-3 well space-y-2 text-xs">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Habit name (e.g., Cold shower, Meditate)"
            className="w-full px-2.5 py-1.5 well bg-transparent focus:outline-none"
            autoFocus
          />
          <div className="grid grid-cols-2 gap-1.5">
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group (Morning)"
              className="px-2.5 py-1.5 well bg-transparent focus:outline-none"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as 'binary' | 'numeric')}
              className="px-2 py-1.5 well focus:outline-none"
              style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
            >
              <option value="binary">1-Tap Check</option>
              <option value="numeric">Numeric Counter</option>
            </select>
          </div>
          {type === 'numeric' && (
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder="Target (e.g., 60)"
                className="px-2.5 py-1.5 well bg-transparent focus:outline-none os-mono"
              />
              <input
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="Unit (m, L, pages)"
                className="px-2.5 py-1.5 well bg-transparent focus:outline-none"
              />
            </div>
          )}
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="px-2.5 py-1 well cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Cancel
            </button>
            <button type="submit" className="os-snap chrome-btn px-3 py-1 rounded-md font-semibold cursor-pointer">
              Save
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {grouped.map(([group, items]) => {
          const isCollapsed = collapsed[group] ?? false;
          return (
            <div key={group} className="space-y-1.5">
              <button
                type="button"
                onClick={() => setCollapsed((prev) => ({ ...prev, [group]: !prev[group] }))}
                className="flex items-center gap-1 os-mono text-xs uppercase tracking-wider cursor-pointer"
                style={{ color: 'var(--os-ink-dim)' }}
              >
                {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                <span>{group}</span>
              </button>

              {!isCollapsed && (
                <div className="grid grid-cols-2 gap-1.5">
                  {items.map((h) => {
                    const isDone = Boolean(h.log?.completed);
                    const val = h.log?.value ?? 0;
                    const restDay = !h.isScheduledToday && !isDone;
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => handleHabitTap(h)}
                        className="os-snap p-2.5 text-left text-xs cursor-pointer flex flex-col justify-between gap-1.5"
                        style={{
                          background: isDone ? 'var(--os-done-bg)' : 'var(--os-inset-bg)',
                          border: `1px solid ${isDone ? 'var(--os-done-border)' : 'var(--os-border)'}`,
                          borderRadius: 'var(--os-radius-sm)',
                          opacity: restDay ? 0.5 : 1,
                          boxShadow: isDone ? 'inset 0 1px 0 rgba(214,234,255,0.22)' : 'none',
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-medium truncate">{h.name}</span>
                          <span
                            className="os-mono shrink-0"
                            style={{ color: isDone ? 'var(--os-ink)' : 'var(--os-ink-dim)' }}
                          >
                            {isDone ? '✓' : '+'}
                          </span>
                        </div>
                        <div className="os-mono text-xs truncate" style={{ color: 'var(--os-ink-muted)' }}>
                          {h.type === 'numeric'
                            ? `${val}/${h.targetValue}${h.unit}`
                            : restDay
                              ? 'rest day'
                              : h.autoSource !== 'manual'
                                ? `auto · ${h.autoSource.replace('_mins', '')}`
                                : isDone
                                  ? 'Logged'
                                  : '1-tap'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </ObsidianTile>
  );
}
