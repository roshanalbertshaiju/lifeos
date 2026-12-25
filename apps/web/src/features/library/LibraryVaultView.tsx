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
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
            Knowledge & Media
          </p>
          <h1 className="os-display text-xl mt-0.5">Library & Idea Vault</h1>
        </div>

        <div className="inline-flex p-1 well text-xs">
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`os-snap px-3.5 py-1.5 rounded-lg cursor-pointer flex items-center gap-1.5 ${
              tab === 'library' ? 'chrome-btn font-semibold' : ''
            }`}
            style={tab === 'library' ? undefined : { color: 'var(--os-ink-muted)' }}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Library</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('vault')}
            className={`os-snap px-3.5 py-1.5 rounded-lg cursor-pointer flex items-center gap-1.5 ${
              tab === 'vault' ? 'chrome-btn font-semibold' : ''
            }`}
            style={tab === 'vault' ? undefined : { color: 'var(--os-ink-muted)' }}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Idea & Link Vault</span>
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
