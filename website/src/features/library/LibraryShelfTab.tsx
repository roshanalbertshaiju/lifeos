import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, ExternalLink, Plus, Star, Trash2 } from 'lucide-react';
import type { LibraryItemStatus, LibraryItemType, ProgressUnit } from '@daily-os/shared';
import { api, type LibraryItemDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface LibraryShelfTabProps {
  currentDate: string;
}

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'reading', label: 'Reading' },
  { value: 'completed', label: 'Completed' },
  { value: 'queued', label: 'Queued' },
  { value: 'dropped', label: 'Dropped' },
];

const TYPE_FILTERS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All Types' },
  { value: 'book', label: 'Book' },
  { value: 'webnovel', label: 'Webnovel' },
  { value: 'article', label: 'Article' },
  { value: 'media', label: 'Media' },
];

function LibraryCard({
  item,
  currentDate,
  onProgress,
  onUpdate,
  onDelete,
}: {
  item: LibraryItemDto;
  currentDate: string;
  onProgress: (id: string, payload: { delta?: number; progressCurrent?: number; date: string }) => void;
  onUpdate: (id: string, patch: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [notes, setNotes] = useState(item.notesMd);
  const [jumpVal, setJumpVal] = useState(String(item.progressCurrent));

  useEffect(() => {
    setJumpVal(String(item.progressCurrent));
  }, [item.progressCurrent]);

  const pct =
    item.progressTotal && item.progressTotal > 0
      ? Math.min(100, Math.round((item.progressCurrent / item.progressTotal) * 100))
      : null;

  return (
    <ObsidianTile
      variant={item.status === 'reading' ? 'raised' : item.status === 'completed' ? 'quiet' : 'default'}
      className="p-5 flex flex-col justify-between gap-4"
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span
                className="os-mono text-[10px] uppercase tracking-[0.08em] px-2 py-0.5 rounded-full well"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                {item.type}
              </span>
              {item.url && (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="os-snap p-1 rounded-md well well-interactive inline-flex items-center text-xs"
                  style={{ color: 'var(--os-ink-secondary)' }}
                  title="Open source link"
                >
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <h3 className="os-display text-[15px] mt-2 leading-snug" style={{ color: 'var(--os-ink)' }}>
              {item.title}
            </h3>
            {item.author && (
              <p className="text-xs truncate mt-0.5" style={{ color: 'var(--os-ink-muted)' }}>
                {item.author}
              </p>
            )}
          </div>

          <select
            value={item.status}
            onChange={(e) => onUpdate(item.id, { status: e.target.value as LibraryItemStatus })}
            className="os-mono text-[11px] px-2.5 py-1 well well-interactive capitalize cursor-pointer shrink-0 focus:outline-none"
            style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink-secondary)' }}
          >
            <option value="reading">Reading</option>
            <option value="completed">Completed</option>
            <option value="queued">Queued</option>
            <option value="dropped">Dropped</option>
          </select>
        </div>

        {/* Carved Progress Track + Restrained Steppers */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs os-mono">
            <span style={{ color: 'var(--os-ink)' }}>
              {item.progressCurrent}
              {item.progressTotal ? ` / ${item.progressTotal}` : ''}{' '}
              <span style={{ color: 'var(--os-ink-dim)' }}>{item.progressUnit}</span>
            </span>
            {pct !== null && (
              <span className="text-[11px]" style={{ color: 'var(--os-ink-secondary)' }}>
                {pct}%
              </span>
            )}
          </div>
          {pct !== null && (
            <div className="h-1.5 w-full progress-track">
              <div className="h-full progress-fill" style={{ width: `${pct}%` }} />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 text-xs os-mono">
              <button
                type="button"
                onClick={() => onProgress(item.id, { delta: 1, date: currentDate })}
                className="os-snap shadow-item px-3 py-1 font-semibold cursor-pointer"
                style={{ color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
              >
                +1
              </button>
              <button
                type="button"
                onClick={() => onProgress(item.id, { delta: 10, date: currentDate })}
                className="os-snap px-2.5 py-1 well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                +10
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = Number.parseInt(jumpVal, 10);
                if (!Number.isNaN(parsed) && parsed >= 0) {
                  onProgress(item.id, { progressCurrent: parsed, date: currentDate });
                }
              }}
              className="flex items-center gap-1 text-xs"
            >
              <input
                type="number"
                min={0}
                value={jumpVal}
                onChange={(e) => setJumpVal(e.target.value)}
                onBlur={() => {
                  const parsed = Number.parseInt(jumpVal, 10);
                  if (!Number.isNaN(parsed) && parsed !== item.progressCurrent) {
                    onProgress(item.id, { progressCurrent: parsed, date: currentDate });
                  }
                }}
                aria-label="Jump to progress"
                className="w-16 px-2.5 py-1 well well-interactive bg-transparent os-mono text-right focus:outline-none"
                style={{ color: 'var(--os-ink)' }}
              />
            </form>
          </div>
        </div>
      </div>

      {/* Rating & Notes Toggle */}
      <div className="pt-3 space-y-2.5" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((star) => {
              const active = (item.rating ?? 0) >= star;
              return (
                <button
                  key={star}
                  type="button"
                  onClick={() => onUpdate(item.id, { rating: item.rating === star ? null : star })}
                  aria-label={`Rate ${star}`}
                  className="os-snap p-0.5 cursor-pointer"
                  style={{ color: active ? 'var(--os-signal)' : 'var(--os-ink-dim)' }}
                >
                  <Star className={`w-3.5 h-3.5 ${active ? 'fill-current' : ''}`} />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="os-snap text-xs flex items-center gap-1 cursor-pointer"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <span>Notes</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {expanded && (
          <div className="space-y-2 text-xs">
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => {
                if (notes !== item.notesMd) onUpdate(item.id, { notesMd: notes });
              }}
              placeholder="Quotes, key ideas, takeaways (Markdown)..."
              className="w-full p-2.5 os-mono well well-interactive bg-transparent focus:outline-none resize-none placeholder:text-[var(--os-ink-dim)]"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onDelete(item.id)}
                className="os-snap px-2.5 py-1 well well-interactive cursor-pointer flex items-center gap-1"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                <Trash2 className="w-3 h-3" />
                <span>Remove</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ObsidianTile>
  );
}

export function LibraryShelfTab({ currentDate }: LibraryShelfTabProps) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [adding, setAdding] = useState(false);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [type, setType] = useState<LibraryItemType>('book');
  const [status, setStatus] = useState<LibraryItemStatus>('reading');
  const [progressTotal, setProgressTotal] = useState('');
  const [progressUnit, setProgressUnit] = useState<ProgressUnit>('pages');
  const [url, setUrl] = useState('');

  // Fetch full shelf once and filter client-side for 0ms instant tab/type switching
  const libraryQuery = useQuery({
    queryKey: ['library'],
    queryFn: () => api.getLibrary(),
  });

  type LibraryCache = { items: LibraryItemDto[] };

  const createMutation = useMutation({
    mutationFn: api.createLibraryItem,
    onSuccess: (res) => {
      queryClient.setQueryData<LibraryCache>(['library'], (cur) =>
        cur ? { items: [res.item, ...cur.items] } : { items: [res.item] },
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateLibraryItem(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: ['library'] });
      const prev = queryClient.getQueryData<LibraryCache>(['library']);
      if (prev) {
        queryClient.setQueryData<LibraryCache>(['library'], {
          items: prev.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['library'], ctx.prev);
    },
    onSuccess: (res) => {
      queryClient.setQueryData<LibraryCache>(['library'], (cur) =>
        cur ? { items: cur.items.map((i) => (i.id === res.item.id ? res.item : i)) } : cur,
      );
    },
  });

  const progressMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { delta?: number; progressCurrent?: number; date: string } }) =>
      api.updateLibraryProgress(id, payload),
    onMutate: async ({ id, payload }) => {
      await queryClient.cancelQueries({ queryKey: ['library'] });
      const prev = queryClient.getQueryData<LibraryCache>(['library']);
      if (prev) {
        queryClient.setQueryData<LibraryCache>(['library'], {
          items: prev.items.map((item) => {
            if (item.id !== id) return item;
            const raw =
              payload.progressCurrent !== undefined
                ? payload.progressCurrent
                : item.progressCurrent + (payload.delta ?? 1);
            const nextVal = Math.max(
              0,
              item.progressTotal ? Math.min(item.progressTotal, raw) : raw,
            );
            const reachedEnd = Boolean(item.progressTotal && nextVal >= item.progressTotal);
            const nextStatus = reachedEnd
              ? 'completed'
              : item.status === 'queued' && nextVal > 0
                ? 'reading'
                : item.status;
            return { ...item, progressCurrent: nextVal, status: nextStatus };
          }),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['library'], ctx.prev);
    },
    onSuccess: (res) => {
      queryClient.setQueryData<LibraryCache>(['library'], (cur) =>
        cur ? { items: cur.items.map((i) => (i.id === res.item.id ? res.item : i)) } : cur,
      );
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteLibraryItem,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['library'] });
      const prev = queryClient.getQueryData<LibraryCache>(['library']);
      if (prev) {
        queryClient.setQueryData<LibraryCache>(['library'], {
          items: prev.items.filter((i) => i.id !== id),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['library'], ctx.prev);
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const totalNum = progressTotal.trim() ? Number.parseInt(progressTotal.trim(), 10) : null;
    await createMutation.mutateAsync({
      title: title.trim(),
      author: author.trim(),
      type,
      status,
      progressTotal: totalNum && totalNum > 0 ? totalNum : null,
      progressUnit,
      url: url.trim() || null,
    });
    setTitle('');
    setAuthor('');
    setProgressTotal('');
    setUrl('');
    setAdding(false);
  };

  const allItems = libraryQuery.data?.items ?? [];
  const items = useMemo(
    () =>
      allItems.filter((item) => {
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (typeFilter !== 'all' && item.type !== typeFilter) return false;
        return true;
      }),
    [allItems, statusFilter, typeFilter],
  );

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap p-1 well gap-1">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setStatusFilter(f.value)}
                className={`os-snap px-2.5 py-1 rounded-[7px] cursor-pointer ${
                  statusFilter === f.value ? 'shadow-item font-medium' : 'hover:bg-white/[0.04]'
                }`}
                style={{
                  background: statusFilter === f.value ? 'var(--os-inset-active)' : 'transparent',
                  color: statusFilter === f.value ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                  border: statusFilter === f.value ? '1px solid var(--os-border-strong)' : '1px solid transparent',
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="os-mono text-[11px] px-3 py-2 well well-interactive cursor-pointer focus:outline-none"
            style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
          >
            {TYPE_FILTERS.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="os-snap chrome-btn px-3.5 py-2 rounded-[10px] font-semibold cursor-pointer flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Item</span>
        </button>
      </div>

      {/* Add Library Item Form */}
      {adding && (
        <ObsidianTile variant="raised" className="p-5">
          <form onSubmit={handleCreate} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title (book, webnovel, article, video...)"
                className="sm:col-span-5 px-3 py-2 well well-interactive bg-transparent text-[13px] focus:outline-none"
                autoFocus
              />
              <input
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Author / Source"
                className="sm:col-span-3 px-3 py-2 well well-interactive bg-transparent text-[13px] focus:outline-none"
              />
              <select
                value={type}
                onChange={(e) => {
                  const next = e.target.value as LibraryItemType;
                  setType(next);
                  if (next === 'webnovel') setProgressUnit('chapters');
                  else if (next === 'article') setProgressUnit('percent');
                  else if (next === 'media') setProgressUnit('episodes');
                  else setProgressUnit('pages');
                }}
                className="sm:col-span-2 px-2.5 py-2 well well-interactive focus:outline-none"
                style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
              >
                <option value="book">Book</option>
                <option value="webnovel">Webnovel</option>
                <option value="article">Article</option>
                <option value="media">Media</option>
              </select>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as LibraryItemStatus)}
                className="sm:col-span-2 px-2.5 py-2 well well-interactive focus:outline-none"
                style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
              >
                <option value="reading">Reading</option>
                <option value="queued">Queued</option>
                <option value="completed">Completed</option>
                <option value="dropped">Dropped</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="number"
                min={1}
                value={progressTotal}
                onChange={(e) => setProgressTotal(e.target.value)}
                placeholder="Total (e.g., 420)"
                className="sm:col-span-3 px-3 py-2 well well-interactive bg-transparent os-mono focus:outline-none"
              />
              <select
                value={progressUnit}
                onChange={(e) => setProgressUnit(e.target.value as ProgressUnit)}
                className="sm:col-span-3 px-2.5 py-2 well well-interactive focus:outline-none"
                style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
              >
                <option value="pages">Pages</option>
                <option value="chapters">Chapters</option>
                <option value="episodes">Episodes</option>
                <option value="mins">Minutes</option>
                <option value="percent">Percent</option>
              </select>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Optional URL (resume webnovel/article in 1 click)"
                className="sm:col-span-6 px-3 py-2 well well-interactive bg-transparent text-[13px] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="os-snap px-3 py-1.5 well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Cancel
              </button>
              <button type="submit" className="os-snap chrome-btn px-4 py-1.5 rounded-lg font-semibold cursor-pointer">
                Save to Library
              </button>
            </div>
          </form>
        </ObsidianTile>
      )}

      {/* Media Cards Grid */}
      {items.length === 0 ? (
        <ObsidianTile variant="quiet" className="p-10 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
          No items match these filters yet.
        </ObsidianTile>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((item) => (
            <LibraryCard
              key={item.id}
              item={item}
              currentDate={currentDate}
              onProgress={(id, payload) => progressMutation.mutate({ id, payload })}
              onUpdate={(id, patch) => updateMutation.mutate({ id, patch })}
              onDelete={(id) => deleteMutation.mutate(id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
