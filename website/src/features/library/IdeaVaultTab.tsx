import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, ExternalLink, Pin, Plus, Search, Trash2 } from 'lucide-react';
import { api, type ScratchpadMatchDto, type VaultNoteDto } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

interface IdeaVaultTabProps {
  onJumpToScratchpadDate: (date: string) => void;
}

function VaultNoteCard({
  note,
  onUpdate,
  onDelete,
}: {
  note: VaultNoteDto;
  onUpdate: (id: string, patch: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.contentMd);
  const [tagsRaw, setTagsRaw] = useState(note.tags.join(', '));

  const saveEdit = () => {
    const tags = tagsRaw
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);
    onUpdate(note.id, { title: title.trim() || note.title, contentMd: content, tags });
    setEditing(false);
  };

  return (
    <ObsidianTile
      variant={note.pinned ? 'raised' : 'default'}
      className="p-5 flex flex-col justify-between gap-4"
    >
      {editing ? (
        <div className="space-y-2.5 text-xs">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3 py-2 well well-interactive bg-transparent text-[13.5px] font-medium focus:outline-none"
          />
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full p-3 os-mono well well-interactive bg-transparent focus:outline-none resize-none"
          />
          <input
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="tags (comma separated)"
            className="w-full px-3 py-2 os-mono well well-interactive bg-transparent focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="os-snap px-3 py-1.5 well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveEdit}
              className="os-snap chrome-btn px-3.5 py-1.5 rounded-md font-semibold cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="os-display text-[15px] text-left hover:opacity-85 cursor-pointer leading-snug"
                style={{ color: 'var(--os-ink)' }}
              >
                {note.title}
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                {note.url && (
                  <a
                    href={note.url}
                    target="_blank"
                    rel="noreferrer"
                    className="os-snap p-1.5 rounded-md well well-interactive"
                    style={{ color: 'var(--os-ink-secondary)' }}
                    title="Open URL"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onUpdate(note.id, { pinned: !note.pinned })}
                  title={note.pinned ? 'Unpin' : 'Pin note'}
                  className="os-snap p-1.5 rounded-md well well-interactive cursor-pointer"
                  style={{
                    color: note.pinned ? 'var(--os-ink)' : 'var(--os-ink-dim)',
                    borderColor: note.pinned ? 'var(--os-border-strong)' : undefined,
                  }}
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {note.contentMd && (
              <p
                onClick={() => setEditing(true)}
                className="text-[12.5px] os-mono whitespace-pre-wrap leading-relaxed cursor-pointer line-clamp-5"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                {note.contentMd}
              </p>
            )}
          </div>

          <div
            className="pt-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ borderTop: '1px solid var(--os-border-subtle)' }}
          >
            <div className="flex flex-wrap gap-1.5">
              {note.tags.map((t) => (
                <span
                  key={t}
                  className="os-mono text-[11px] px-2 py-0.5 rounded-full well"
                  style={{ color: 'var(--os-ink-muted)' }}
                >
                  #{t}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onDelete(note.id)}
              className="os-snap p-1 rounded hover:bg-white/[0.06] cursor-pointer"
              style={{ color: 'var(--os-ink-dim)' }}
              aria-label="Delete note"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </>
      )}
    </ObsidianTile>
  );
}

export function IdeaVaultTab({ onJumpToScratchpadDate }: IdeaVaultTabProps) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [capturing, setCapturing] = useState(false);
  const [title, setTitle] = useState('');
  const [contentMd, setContentMd] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [url, setUrl] = useState('');

  // Fetch vault + recent scratchpads once and filter client-side for 0ms instant search
  const vaultQuery = useQuery({
    queryKey: ['vault'],
    queryFn: () => api.getVault(),
  });

  type VaultCache = {
    notes: VaultNoteDto[];
    scratchpads: ScratchpadMatchDto[];
    allTags: string[];
  };

  const recomputeTags = (notesList: VaultNoteDto[]) =>
    Array.from(new Set(notesList.flatMap((n) => n.tags.map((t) => t.toLowerCase())))).sort();

  const createMutation = useMutation({
    mutationFn: api.createVaultNote,
    onSuccess: (res) => {
      queryClient.setQueryData<VaultCache>(['vault'], (cur) => {
        if (!cur) return cur;
        const nextNotes = [res.note, ...cur.notes];
        return { ...cur, notes: nextNotes, allTags: recomputeTags(nextNotes) };
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateVaultNote(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: ['vault'] });
      const prev = queryClient.getQueryData<VaultCache>(['vault']);
      if (prev) {
        const nextNotes = prev.notes
          .map((n) => (n.id === id ? { ...n, ...patch } : n))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned));
        queryClient.setQueryData<VaultCache>(['vault'], {
          ...prev,
          notes: nextNotes,
          allTags: recomputeTags(nextNotes),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['vault'], ctx.prev);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteVaultNote,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['vault'] });
      const prev = queryClient.getQueryData<VaultCache>(['vault']);
      if (prev) {
        const nextNotes = prev.notes.filter((n) => n.id !== id);
        queryClient.setQueryData<VaultCache>(['vault'], {
          ...prev,
          notes: nextNotes,
          allTags: recomputeTags(nextNotes),
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['vault'], ctx.prev);
    },
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const tags = tagsInput
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);
    await createMutation.mutateAsync({
      title: title.trim(),
      contentMd: contentMd.trim(),
      tags,
      url: url.trim() || null,
      pinned: false,
    });
    setTitle('');
    setContentMd('');
    setTagsInput('');
    setUrl('');
    setCapturing(false);
  };

  const rawNotes = vaultQuery.data?.notes ?? [];
  const rawScratchpads = vaultQuery.data?.scratchpads ?? [];
  const allTags = vaultQuery.data?.allTags ?? [];

  const qLower = search.trim().toLowerCase();
  const tagLower = selectedTag.trim().toLowerCase();

  const notes = useMemo(
    () =>
      rawNotes.filter((n) => {
        if (tagLower && !n.tags.some((t) => t.toLowerCase() === tagLower)) return false;
        if (!qLower) return true;
        return (
          n.title.toLowerCase().includes(qLower) ||
          n.contentMd.toLowerCase().includes(qLower) ||
          Boolean(n.url && n.url.toLowerCase().includes(qLower)) ||
          n.tags.some((t) => t.toLowerCase().includes(qLower))
        );
      }),
    [rawNotes, qLower, tagLower],
  );

  const scratchpads = useMemo(
    () =>
      tagLower
        ? []
        : rawScratchpads.filter((s) => {
            if (!qLower) return true;
            return (
              s.date.includes(qLower) ||
              s.scratchpadMd.toLowerCase().includes(qLower) ||
              s.reflectionWin.toLowerCase().includes(qLower)
            );
          }),
    [rawScratchpads, qLower, tagLower],
  );

  return (
    <div className="space-y-5">
      {/* Unified Search + Capture Bar */}
      <div className="flex flex-wrap items-center gap-2.5 text-xs">
        <div className="flex-1 min-w-[220px] flex items-center gap-2.5 px-3.5 py-2.5 well well-interactive">
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Instant full-text search across Idea Vault & past Daily Scratchpads..."
            className="w-full bg-transparent text-[13.5px] focus:outline-none placeholder:text-[var(--os-ink-dim)]"
            style={{ color: 'var(--os-ink)' }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="os-mono text-[11px] cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Clear
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCapturing((v) => !v)}
          className="os-snap chrome-btn px-3.5 py-2.5 rounded-[10px] font-semibold cursor-pointer flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Note</span>
        </button>
      </div>

      {/* Tag Chips */}
      {allTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] os-mono">
          <button
            type="button"
            onClick={() => setSelectedTag('')}
            className={`os-snap px-3 py-1 rounded-full cursor-pointer ${
              !selectedTag ? 'shadow-item font-medium' : 'well well-interactive'
            }`}
            style={{
              background: !selectedTag ? 'var(--os-inset-active)' : undefined,
              color: !selectedTag ? 'var(--os-ink)' : 'var(--os-ink-muted)',
              borderColor: !selectedTag ? 'var(--os-border-strong)' : undefined,
            }}
          >
            All Tags
          </button>
          {allTags.map((t) => {
            const active = selectedTag === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setSelectedTag(active ? '' : t)}
                className={`os-snap px-3 py-1 rounded-full cursor-pointer ${
                  active ? 'shadow-item font-medium' : 'well well-interactive'
                }`}
                style={{
                  background: active ? 'var(--os-inset-active)' : undefined,
                  color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                  borderColor: active ? 'var(--os-border-strong)' : undefined,
                }}
              >
                #{t}
              </button>
            );
          })}
        </div>
      )}

      {/* Fast Capture Card */}
      {capturing && (
        <ObsidianTile variant="raised" className="p-5">
          <form onSubmit={handleCreate} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Idea / Note title..."
                className="sm:col-span-6 px-3 py-2 well well-interactive bg-transparent text-[13px] focus:outline-none"
                autoFocus
              />
              <input
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="#tags (e.g., startup, architecture)"
                className="sm:col-span-3 px-3 py-2 os-mono well well-interactive bg-transparent focus:outline-none"
              />
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Optional link URL"
                className="sm:col-span-3 px-3 py-2 well well-interactive bg-transparent focus:outline-none"
              />
            </div>
            <textarea
              rows={3}
              value={contentMd}
              onChange={(e) => setContentMd(e.target.value)}
              placeholder="Markdown content..."
              className="w-full p-3 os-mono well well-interactive bg-transparent focus:outline-none resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCapturing(false)}
                className="os-snap px-3 py-1.5 well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Cancel
              </button>
              <button type="submit" className="os-snap chrome-btn px-4 py-1.5 rounded-lg font-semibold cursor-pointer">
                Save to Vault
              </button>
            </div>
          </form>
        </ObsidianTile>
      )}

      {/* Vault Notes Grid */}
      <div className="space-y-3">
        <div className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
          Vault Notes ({notes.length})
        </div>
        {notes.length === 0 ? (
          <ObsidianTile variant="quiet" className="p-8 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
            No matching Vault notes.
          </ObsidianTile>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {notes.map((n) => (
              <VaultNoteCard
                key={n.id}
                note={n}
                onUpdate={(id, patch) => updateMutation.mutate({ id, patch })}
                onDelete={(id) => deleteMutation.mutate(id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Unified Past Daily Scratchpads Section */}
      {!selectedTag && (
        <div className="space-y-3 pt-2">
          <div className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
            Daily Scratchpad Archive ({scratchpads.length})
          </div>
          {scratchpads.length === 0 ? (
            <ObsidianTile variant="quiet" className="p-6 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
              No matching Daily Scratchpad entries.
            </ObsidianTile>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {scratchpads.map((s) => (
                <ObsidianTile key={s.date} variant="quiet" className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="os-mono font-semibold" style={{ color: 'var(--os-ink)' }}>
                      {s.date}
                    </span>
                    <button
                      type="button"
                      onClick={() => onJumpToScratchpadDate(s.date)}
                      className="os-snap px-2.5 py-1 well well-interactive cursor-pointer flex items-center gap-1"
                      style={{ color: 'var(--os-ink-muted)' }}
                    >
                      <span>Open Day</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="os-mono whitespace-pre-wrap leading-relaxed line-clamp-4" style={{ color: 'var(--os-ink-muted)' }}>
                    {s.scratchpadMd}
                  </p>
                </ObsidianTile>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
