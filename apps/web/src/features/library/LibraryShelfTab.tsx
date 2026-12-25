import { useState } from 'react';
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

  const pct =
    item.progressTotal && item.progressTotal > 0
      ? Math.min(100, Math.round((item.progressCurrent / item.progressTotal) * 100))
      : null;

  return (
    <ObsidianTile liveEdge={item.status === 'reading'} className="p-4 flex flex-col justify-between gap-3">
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="os-mono text-xs uppercase px-1.5 py-0.5 rounded well" style={{ color: 'var(--os-ink-muted)' }}>
                {item.type}
              </span>
              {item.url && (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="os-snap p-1 rounded well inline-flex items-center gap-1 text-xs"
                  style={{ color: 'var(--os-shine-bright)', borderColor: 'var(--os-shine-rim)' }}
                  title="Open source link"
                >
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <h3 className="os-display text-sm mt-1.5 leading-snug">{item.title}</h3>
            {item.author && (
              <p className="text-xs truncate" style={{ color: 'var(--os-ink-muted)' }}>
                {item.author}
              </p>
            )}
          </div>

          <select
            value={item.status}
            onChange={(e) => onUpdate(item.id, { status: e.target.value as LibraryItemStatus })}
            className="os-mono text-xs px-2 py-1 well capitalize cursor-pointer shrink-0"
            style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
          >
            <option value="reading">Reading</option>
            <option value="completed">Completed</option>
            <option value="queued">Queued</option>
            <option value="dropped">Dropped</option>
          </select>
        </div>

        {/* Progress Bar + Steppers */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs os-mono">
            <span style={{ color: 'var(--os-ink)' }}>
              {item.progressCurrent}
              {item.progressTotal ? ` / ${item.progressTotal}` : ''}{' '}
              <span style={{ color: 'var(--os-ink-muted)' }}>{item.progressUnit}</span>
            </span>
            {pct !== null && (
              <span style={{ color: 'var(--os-shine-bright)' }}>{pct}%</span>
            )}
          </div>
          {pct !== null && (
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--os-inset-bg)' }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${pct}%`,
                  background: 'linear-gradient(90deg, rgba(255,255,255,0.45), var(--os-shine))',
                }}
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1 text-xs os-mono">
              <button
                type="button"
                onClick={() => onProgress(item.id, { delta: 1, date: currentDate })}
                className="os-snap chrome-btn px-2.5 py-1 rounded-md font-semibold cursor-pointer"
              >
                +1
              </button>
              <button
                type="button"
                onClick={() => onProgress(item.id, { delta: 10, date: currentDate })}
                className="os-snap px-2 py-1 well cursor-pointer"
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
                className="w-16 px-2 py-1 well bg-transparent os-mono text-right focus:outline-none"
              />
            </form>
          </div>
        </div>
      </div>

      {/* Rating & Notes Toggle */}
      <div className="pt-2.5 space-y-2" style={{ borderTop: '1px solid var(--os-border)' }}>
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
                  style={{ color: active ? 'var(--os-shine-bright)' : 'var(--os-ink-dim)' }}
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
              className="w-full p-2.5 os-mono well bg-transparent focus:outline-none resize-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onDelete(item.id)}
                className="os-snap px-2 py-1 well cursor-pointer flex items-center gap-1"
                style={{ color: 'var(--os-ink-dim)' }}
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

  const libraryQuery = useQuery({
    queryKey: ['library', statusFilter, typeFilter],
    queryFn: () => api.getLibrary({ status: statusFilter, type: typeFilter }),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['library'] });
    void queryClient.invalidateQueries({ queryKey: ['today'] });
  };

  const createMutation = useMutation({ mutationFn: api.createLibraryItem, onSuccess: invalidate });
  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateLibraryItem(id, patch),
    onSuccess: invalidate,
  });
  const progressMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { delta?: number; progressCurrent?: number; date: string } }) =>
      api.updateLibraryProgress(id, payload),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({ mutationFn: api.deleteLibraryItem, onSuccess: invalidate });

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

  const items = libraryQuery.data?.items ?? [];

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap p-0.5 well">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                onClick={() => setStatusFilter(f.value)}
                className={`os-snap px-2.5 py-1 rounded-md cursor-pointer ${
                  statusFilter === f.value ? 'chrome-btn font-semibold' : ''
                }`}
                style={statusFilter === f.value ? undefined : { color: 'var(--os-ink-muted)' }}
              >
                {f.label}
              </button>
            ))}
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="os-mono px-2.5 py-1.5 well cursor-pointer"
            style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
          >
            {TYPE_FILTERS.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="os-snap chrome-btn px-3.5 py-1.5 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Item</span>
        </button>
      </div>

      {/* Add Library Item Form */}
      {adding && (
        <ObsidianTile liveEdge className="p-4">
          <form onSubmit={handleCreate} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title (book, webnovel, article, video...)"
                className="sm:col-span-5 px-3 py-2 well bg-transparent focus:outline-none"
                autoFocus
              />
              <input
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Author / Source"
                className="sm:col-span-3 px-3 py-2 well bg-transparent focus:outline-none"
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
                className="sm:col-span-2 px-2.5 py-2 well"
                style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
              >
                <option value="book">Book</option>
                <option value="webnovel">Webnovel</option>
                <option value="article">Article</option>
                <option value="media">Media</option>
              </select>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as LibraryItemStatus)}
                className="sm:col-span-2 px-2.5 py-2 well"
                style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
              >
                <option value="reading">Reading</option>
                <option value="queued">Queued</option>
                <option value="completed">Completed</option>
                <option value="dropped">Dropped</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="number"
                min={1}
                value={progressTotal}
                onChange={(e) => setProgressTotal(e.target.value)}
                placeholder="Total (e.g., 420)"
                className="sm:col-span-3 px-3 py-2 well bg-transparent os-mono focus:outline-none"
              />
              <select
                value={progressUnit}
                onChange={(e) => setProgressUnit(e.target.value as ProgressUnit)}
                className="sm:col-span-3 px-2.5 py-2 well"
                style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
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
                className="sm:col-span-6 px-3 py-2 well bg-transparent focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="px-3 py-1.5 well cursor-pointer"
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
        <ObsidianTile className="p-8 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
          No items match these filters yet.
        </ObsidianTile>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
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
