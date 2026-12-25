import { useState } from 'react';
import { BookOpen, Sparkles } from 'lucide-react';
import { LibraryShelfTab } from './LibraryShelfTab';
import { IdeaVaultTab } from './IdeaVaultTab';

interface LibraryVaultViewProps {
  currentDate: string;
  onJumpToDate: (date: string) => void;
}

export function LibraryVaultView({ currentDate, onJumpToDate }: LibraryVaultViewProps) {
  const [tab, setTab] = useState<'library' | 'vault'>('library');

  return (
    <div className="p-4 sm:p-6 lg:p-7 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
            Knowledge &amp; Media
          </p>
          <h1 className="os-display text-xl mt-0.5" style={{ color: 'var(--os-ink)' }}>
            Library &amp; Idea Vault
          </h1>
        </div>

        <div className="inline-flex p-1 well text-xs gap-1">
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`os-snap px-3.5 py-1.5 rounded-[7px] cursor-pointer flex items-center gap-1.5 ${
              tab === 'library' ? 'shadow-item font-medium' : 'hover:bg-white/[0.04]'
            }`}
            style={{
              background: tab === 'library' ? 'var(--os-inset-active)' : 'transparent',
              color: tab === 'library' ? 'var(--os-ink)' : 'var(--os-ink-muted)',
              border: tab === 'library' ? '1px solid var(--os-border-strong)' : '1px solid transparent',
            }}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Library</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('vault')}
            className={`os-snap px-3.5 py-1.5 rounded-[7px] cursor-pointer flex items-center gap-1.5 ${
              tab === 'vault' ? 'shadow-item font-medium' : 'hover:bg-white/[0.04]'
            }`}
            style={{
              background: tab === 'vault' ? 'var(--os-inset-active)' : 'transparent',
              color: tab === 'vault' ? 'var(--os-ink)' : 'var(--os-ink-muted)',
              border: tab === 'vault' ? '1px solid var(--os-border-strong)' : '1px solid transparent',
            }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Idea &amp; Link Vault</span>
          </button>
        </div>
      </div>

      {tab === 'library' ? (
        <LibraryShelfTab currentDate={currentDate} />
      ) : (
        <IdeaVaultTab onJumpToScratchpadDate={onJumpToDate} />
      )}
    </div>
  );
}
