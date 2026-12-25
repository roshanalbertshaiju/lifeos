import type { HTMLAttributes, PointerEvent } from 'react';
import { cn } from '@/lib/cn';

export type ObsidianTileVariant = 'default' | 'raised' | 'quiet';

interface ObsidianTileProps extends HTMLAttributes<HTMLDivElement> {
  liveEdge?: boolean;
  variant?: ObsidianTileVariant;
}

export function ObsidianTile({
  className,
  liveEdge = false,
  variant = 'default',
  onPointerMove,
  children,
  ...props
}: ObsidianTileProps) {
  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
    onPointerMove?.(e);
  };

  return (
    <div
      onPointerMove={handlePointerMove}
      className={cn(
        'obsidian-tile',
        variant === 'raised' && 'obsidian-tile-raised',
        variant === 'quiet' && 'obsidian-tile-quiet',
        liveEdge && 'live-shine-edge',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
