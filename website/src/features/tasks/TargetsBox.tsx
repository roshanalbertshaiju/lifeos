import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Trash2 } from 'lucide-react';
import { getIsoWeekKey, getMonthKey } from '@daily-os/shared/domain';
import { api, type TargetDto } from '@/lib/api';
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

  const targetsKey = ['targets', weekKey, monthKey] as const;

  const targetsQuery = useQuery({
    queryKey: targetsKey,
    queryFn: () => api.getTargets(weekKey, monthKey),
  });

  type TargetsCache = {
    weekKey: string;
    monthKey: string;
    weekly: TargetDto[];
    monthly: TargetDto[];
  };

  const createMutation = useMutation({
    mutationFn: api.createTarget,
    onSuccess: (res) => {
      queryClient.setQueryData<TargetsCache>(targetsKey, (cur) => {
        if (!cur) return cur;
        return res.target.periodType === 'weekly'
          ? { ...cur, weekly: [...cur.weekly, res.target] }
          : { ...cur, monthly: [...cur.monthly, res.target] };
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, completed }: { id: string; completed: boolean }) =>
      api.updateTarget(id, { completed }),
    onMutate: async ({ id, completed }) => {
      await queryClient.cancelQueries({ queryKey: targetsKey });
      const prev = queryClient.getQueryData<TargetsCache>(targetsKey);
      if (prev) {
        queryClient.setQueryData<TargetsCache>(targetsKey, {
          ...prev,
          weekly: prev.weekly.map((t) => (t.id === id ? { ...t, completed } : t)),
          monthly: prev.monthly.map((t) => (t.id === id ? { ...t, completed } : t)),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(targetsKey, ctx.prev);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteTarget,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: targetsKey });
      const prev = queryClient.getQueryData<TargetsCache>(targetsKey);
      if (prev) {
        queryClient.setQueryData<TargetsCache>(targetsKey, {
          ...prev,
          weekly: prev.weekly.filter((t) => t.id !== id),
          monthly: prev.monthly.filter((t) => t.id !== id),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(targetsKey, ctx.prev);
    },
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
    <ObsidianTile variant="quiet" className="p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span
          className="os-mono text-[11px] uppercase tracking-[0.09em]"
          style={{ color: 'var(--os-ink-muted)' }}
        >
          Targets
        </span>
        <div className="inline-flex p-0.5 well os-mono text-[11px]">
          <button
            type="button"
            onClick={() => setPeriodTab('weekly')}
            className={`os-snap px-2 py-0.5 rounded-[7px] cursor-pointer ${
              periodTab === 'weekly' ? 'shadow-item font-medium' : ''
            }`}
            style={{
              background: periodTab === 'weekly' ? 'var(--os-inset-active)' : 'transparent',
              color: periodTab === 'weekly' ? 'var(--os-ink)' : 'var(--os-ink-muted)',
              border: periodTab === 'weekly' ? '1px solid var(--os-border-strong)' : '1px solid transparent',
            }}
          >
            {weekKey.slice(5)}
          </button>
          <button
            type="button"
            onClick={() => setPeriodTab('monthly')}
            className={`os-snap px-2 py-0.5 rounded-[7px] cursor-pointer ${
              periodTab === 'monthly' ? 'shadow-item font-medium' : ''
            }`}
            style={{
              background: periodTab === 'monthly' ? 'var(--os-inset-active)' : 'transparent',
              color: periodTab === 'monthly' ? 'var(--os-ink)' : 'var(--os-ink-muted)',
              border: periodTab === 'monthly' ? '1px solid var(--os-border-strong)' : '1px solid transparent',
            }}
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
            className={`group flex items-center justify-between gap-2 px-2.5 py-2 ${
              t.completed ? 'shadow-settled' : 'shadow-item'
            }`}
          >
            <button
              type="button"
              onClick={() => updateMutation.mutate({ id: t.id, completed: !t.completed })}
              className="os-snap flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <span
                className="w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0"
                style={
                  t.completed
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
                {t.completed && <Check className="w-2.5 h-2.5" strokeWidth={2.7} />}
              </span>
              <span
                className={`text-[13px] truncate ${t.completed ? 'line-through' : ''}`}
                style={{ color: t.completed ? 'var(--os-ink-dim)' : 'var(--os-ink-secondary)' }}
              >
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
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      <form onSubmit={handleAdd} className="flex items-center gap-2 px-2.5 py-2 well well-interactive">
        <Plus className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Add ${periodTab} target...`}
          className="w-full bg-transparent text-[13px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
          style={{ color: 'var(--os-ink)' }}
        />
      </form>
    </ObsidianTile>
  );
}
