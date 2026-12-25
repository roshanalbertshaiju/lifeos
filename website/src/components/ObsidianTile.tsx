import type { HTMLAttributes } from 'react';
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
  children,
  ...props
}: ObsidianTileProps) {
  return (
    <div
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
