import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Trash2 } from 'lucide-react';
import { getIsoWeekKey, getMonthKey } from '@daily-os/shared';
import { api } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface TargetsBoxProps {
  currentDate: string;
}

export function TargetsBox({ currentDate }: TargetsBoxProps) {
  const queryClient = useQueryClient();
  const [periodTab, setPeriodTab] = useState<'weekly' | 'monthly'>('weekly');
  const [draft, setDraft] = useState('');

  const weekKey = getIsoWeekKey(currentDate);
  const monthKey = getMonthKey(currentDate);

  const targetsQuery = useQuery({
    queryKey: ['targets', weekKey, monthKey],
    queryFn: () => api.getTargets(weekKey, monthKey),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['targets', weekKey, monthKey] });

  const createMutation = useMutation({
    mutationFn: api.createTarget,
    onSuccess: invalidate,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, completed }: { id: string; completed: boolean }) =>
      api.updateTarget(id, { completed }),
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteTarget,
    onSuccess: invalidate,
  });

  const items =
    periodTab === 'weekly'
      ? (targetsQuery.data?.weekly ?? [])
      : (targetsQuery.data?.monthly ?? []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = draft.trim();
    if (!title) return;
    await createMutation.mutateAsync({
      title,
      periodType: periodTab,
      periodKey: periodTab === 'weekly' ? weekKey : monthKey,
    });
    setDraft('');
  };

  return (
    <ObsidianTile className="p-3.5 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="os-display text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-muted)' }}>
          Targets
        </span>
        <div className="inline-flex p-0.5 well os-mono">
          <button
            type="button"
            onClick={() => setPeriodTab('weekly')}
            className={`os-snap px-2 py-0.5 rounded cursor-pointer ${
              periodTab === 'weekly' ? 'chrome-btn font-semibold' : ''
            }`}
            style={periodTab === 'weekly' ? undefined : { color: 'var(--os-ink-muted)' }}
          >
            {weekKey.slice(5)}
          </button>
          <button
            type="button"
            onClick={() => setPeriodTab('monthly')}
            className={`os-snap px-2 py-0.5 rounded cursor-pointer ${
              periodTab === 'monthly' ? 'chrome-btn font-semibold' : ''
            }`}
            style={periodTab === 'monthly' ? undefined : { color: 'var(--os-ink-muted)' }}
          >
            {monthKey}
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        {items.length === 0 && (
          <p className="py-1.5" style={{ color: 'var(--os-ink-dim)' }}>
            No {periodTab} targets pinned yet.
          </p>
        )}
        {items.map((t) => (
          <div
            key={t.id}
            className="group flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg"
            style={{
              background: t.completed ? 'var(--os-done-bg)' : 'var(--os-inset-bg)',
              border: `1px solid ${t.completed ? 'var(--os-done-border)' : 'var(--os-border)'}`,
            }}
          >
            <button
              type="button"
              onClick={() => updateMutation.mutate({ id: t.id, completed: !t.completed })}
              className="os-snap flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
            >
              <span
                className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 ${
                  t.completed ? 'chrome-btn font-bold' : ''
                }`}
                style={t.completed ? undefined : { border: '1.5px solid var(--os-border-strong)' }}
              >
                {t.completed && <Check className="w-2.5 h-2.5" strokeWidth={2.8} />}
              </span>
              <span className={`truncate ${t.completed ? 'line-through opacity-50' : ''}`}>
                {t.title}
              </span>
            </button>
            <button
              type="button"
              onClick={() => deleteMutation.mutate(t.id)}
              aria-label="Delete target"
              className="opacity-0 group-hover:opacity-100 p-0.5 cursor-pointer transition-opacity"
              style={{ color: 'var(--os-ink-dim)' }}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>

      <form onSubmit={handleAdd} className="flex items-center gap-1.5 px-2 py-1.5 well">
        <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Add ${periodTab} target...`}
          className="w-full bg-transparent focus:outline-none"
          style={{ color: 'var(--os-ink)' }}
        />
      </form>
    </ObsidianTile>
  );
}
