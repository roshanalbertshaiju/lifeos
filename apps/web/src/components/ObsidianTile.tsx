import type { HTMLAttributes, PointerEvent } from 'react';
import { cn } from '@/lib/cn';

interface ObsidianTileProps extends HTMLAttributes<HTMLDivElement> {
  liveEdge?: boolean;
}

export function ObsidianTile({
  className,
  liveEdge = false,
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
      className={cn('obsidian-tile', liveEdge && 'live-shine-edge', className)}
      {...props}
    >
      {children}
    </div>
  );
}
