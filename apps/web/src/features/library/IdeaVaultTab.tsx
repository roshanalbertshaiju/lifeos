import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, ExternalLink, Pin, Plus, Search, Trash2 } from 'lucide-react';
import { api, type VaultNoteDto } from '@/lib/api';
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
    <ObsidianTile liveEdge={note.pinned} className="p-4 flex flex-col justify-between gap-3">
      {editing ? (
        <div className="space-y-2 text-xs">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-2.5 py-1.5 well bg-transparent font-medium focus:outline-none"
          />
          <textarea
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full p-2.5 os-mono well bg-transparent focus:outline-none resize-none"
          />
          <input
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="tags (comma separated)"
            className="w-full px-2.5 py-1.5 os-mono well bg-transparent focus:outline-none"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-2.5 py-1 well cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveEdit}
              className="os-snap chrome-btn px-3 py-1 rounded-md font-semibold cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="os-display text-sm text-left hover:opacity-85 cursor-pointer"
              >
                {note.title}
              </button>
              <div className="flex items-center gap-1 shrink-0">
                {note.url && (
                  <a
                    href={note.url}
                    target="_blank"
                    rel="noreferrer"
                    className="os-snap p-1 rounded well"
                    style={{ color: 'var(--os-shine-bright)', borderColor: 'var(--os-shine-rim)' }}
                    title="Open URL"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onUpdate(note.id, { pinned: !note.pinned })}
                  title={note.pinned ? 'Unpin' : 'Pin note'}
                  className="os-snap p-1 rounded well cursor-pointer"
                  style={{
                    color: note.pinned ? 'var(--os-shine-bright)' : 'var(--os-ink-dim)',
                    borderColor: note.pinned ? 'var(--os-shine-rim)' : 'var(--os-border)',
                  }}
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {note.contentMd && (
              <p
                onClick={() => setEditing(true)}
                className="text-xs os-mono whitespace-pre-wrap leading-relaxed cursor-pointer line-clamp-5"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                {note.contentMd}
              </p>
            )}
          </div>

          <div
            className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ borderTop: '1px solid var(--os-border)' }}
          >
            <div className="flex flex-wrap gap-1">
              {note.tags.map((t) => (
                <span key={t} className="os-mono px-1.5 py-0.5 rounded well" style={{ color: 'var(--os-ink-muted)' }}>
                  #{t}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onDelete(note.id)}
              className="os-snap p-1 cursor-pointer"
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

  const vaultQuery = useQuery({
    queryKey: ['vault', search, selectedTag],
    queryFn: () => api.getVault({ q: search.trim() || undefined, tag: selectedTag || undefined }),
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['vault'] });

  const createMutation = useMutation({ mutationFn: api.createVaultNote, onSuccess: invalidate });
  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) =>
      api.updateVaultNote(id, patch),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({ mutationFn: api.deleteVaultNote, onSuccess: invalidate });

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

  const notes = vaultQuery.data?.notes ?? [];
  const scratchpads = vaultQuery.data?.scratchpads ?? [];
  const allTags = vaultQuery.data?.allTags ?? [];

  return (
    <div className="space-y-4">
      {/* Unified Search + Capture Bar */}
      <div className="flex flex-wrap items-center gap-2.5 text-xs">
        <div className="flex-1 min-w-[220px] flex items-center gap-2 px-3 py-2 well">
          <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--os-ink-dim)' }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Instant full-text search across Idea Vault & past Daily Scratchpads..."
            className="w-full bg-transparent focus:outline-none"
            style={{ color: 'var(--os-ink)' }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="os-mono cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Clear
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCapturing((v) => !v)}
          className="os-snap chrome-btn px-3.5 py-2 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Note</span>
        </button>
      </div>

      {/* Tag Chips */}
      {allTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs os-mono">
          <button
            type="button"
            onClick={() => setSelectedTag('')}
            className={`os-snap px-2.5 py-1 rounded-full cursor-pointer ${
              !selectedTag ? 'chrome-btn font-semibold' : 'well'
            }`}
            style={selectedTag ? { color: 'var(--os-ink-muted)' } : undefined}
          >
            All Tags
          </button>
          {allTags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setSelectedTag(selectedTag === t ? '' : t)}
              className={`os-snap px-2.5 py-1 rounded-full cursor-pointer ${
                selectedTag === t ? 'chrome-btn font-semibold' : 'well'
              }`}
              style={selectedTag === t ? undefined : { color: 'var(--os-ink-muted)' }}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      {/* Fast Capture Card */}
      {capturing && (
        <ObsidianTile liveEdge className="p-4">
          <form onSubmit={handleCreate} className="space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Idea / Note title..."
                className="sm:col-span-6 px-3 py-2 well bg-transparent focus:outline-none"
                autoFocus
              />
              <input
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="#tags (e.g., startup, architecture)"
                className="sm:col-span-3 px-3 py-2 os-mono well bg-transparent focus:outline-none"
              />
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Optional link URL"
                className="sm:col-span-3 px-3 py-2 well bg-transparent focus:outline-none"
              />
            </div>
            <textarea
              rows={3}
              value={contentMd}
              onChange={(e) => setContentMd(e.target.value)}
              placeholder="Markdown content..."
              className="w-full p-2.5 os-mono well bg-transparent focus:outline-none resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCapturing(false)}
                className="px-3 py-1.5 well cursor-pointer"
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
      <div className="space-y-2">
        <div className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
          Vault Notes ({notes.length})
        </div>
        {notes.length === 0 ? (
          <ObsidianTile className="p-6 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
            No matching Vault notes.
          </ObsidianTile>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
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
        <div className="space-y-2 pt-2">
          <div className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
            Daily Scratchpad Archive ({scratchpads.length})
          </div>
          {scratchpads.length === 0 ? (
            <ObsidianTile className="p-5 text-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
              No matching Daily Scratchpad entries.
            </ObsidianTile>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {scratchpads.map((s) => (
                <ObsidianTile key={s.date} className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="os-mono font-semibold" style={{ color: 'var(--os-shine-bright)' }}>
                      {s.date}
                    </span>
                    <button
                      type="button"
                      onClick={() => onJumpToScratchpadDate(s.date)}
                      className="os-snap px-2 py-0.5 well cursor-pointer flex items-center gap-1"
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
