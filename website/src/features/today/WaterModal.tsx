import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { formatWaterVolume } from '@daily-os/shared/domain';

export const WATER_BLUE_LIGHT = '#BAE6FD';
export const WATER_BLUE = '#38BDF8';
export const WATER_BLUE_DEEP = '#0284C7';

const COMPACT_DROP_PATH =
  'M 32 17.5 C 32 17.5 22.5 28.5 22.5 35.8 C 22.5 41.2 26.75 45.5 32 45.5 C 37.25 45.5 41.5 41.2 41.5 35.8 C 41.5 28.5 32 17.5 32 17.5 Z';

const HERO_DROP_PATH =
  'M 64 33 C 64 33 44 56 44 71.5 C 44 82.8 52.95 92 64 92 C 75.05 92 84 82.8 84 71.5 C 84 56 64 33 64 33 Z';

const COMPACT_RADIUS = 25;
const COMPACT_CIRC = 2 * Math.PI * COMPACT_RADIUS;

const HERO_RADIUS = 48;
const HERO_CIRC = 2 * Math.PI * HERO_RADIUS;

/** Compact precision watch-bezel hydration gauge for the Today Vitals tile. */
export function HydrationRingGauge({ ratio }: { ratio: number }) {
  const clipId = useId();
  const gradId = useId();
  const clamped = Math.max(0, Math.min(1, ratio));
  const dashOffset = COMPACT_CIRC * (1 - clamped);
  const liquidTop = 45.5 - 28 * clamped;
  const waveAmp = clamped > 0.04 && clamped < 0.98 ? 1.5 : 0;

  return (
    <div
      className="relative shrink-0 w-[54px] h-[54px] rounded-full flex items-center justify-center"
      style={{
        background: 'radial-gradient(circle at 50% 30%, rgba(56, 189, 248, 0.08), var(--os-well-bg) 70%)',
        boxShadow: 'inset 0 2px 6px rgba(0, 0, 0, 0.6), 0 1px 0 rgba(255, 255, 255, 0.05)',
      }}
    >
      <svg viewBox="0 0 64 64" className="w-full h-full overflow-visible" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <path d={COMPACT_DROP_PATH} />
          </clipPath>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={WATER_BLUE_LIGHT} />
            <stop offset="50%" stopColor={WATER_BLUE} />
            <stop offset="100%" stopColor={WATER_BLUE_DEEP} />
          </linearGradient>
        </defs>

        {/* Subtle 12-tick outer bezel */}
        {Array.from({ length: 12 }).map((_, i) => {
          const angle = (i * 30 - 90) * (Math.PI / 180);
          const lit = i / 12 < clamped;
          const x1 = 32 + Math.cos(angle) * 29.5;
          const y1 = 32 + Math.sin(angle) * 29.5;
          const x2 = 32 + Math.cos(angle) * 31;
          const y2 = 32 + Math.sin(angle) * 31;
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={lit ? WATER_BLUE : 'rgba(56, 189, 248, 0.18)'}
              strokeOpacity={lit ? 0.8 : 1}
              strokeWidth={i % 3 === 0 ? 1.2 : 0.8}
              strokeLinecap="round"
            />
          );
        })}

        {/* Recessed circular track */}
        <circle
          cx="32"
          cy="32"
          r={COMPACT_RADIUS}
          fill="none"
          stroke="rgba(56, 189, 248, 0.14)"
          strokeWidth="3.6"
        />

        {/* Animated clockwise hydro-blue arc */}
        <circle
          cx="32"
          cy="32"
          r={COMPACT_RADIUS}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeDasharray={COMPACT_CIRC}
          strokeDashoffset={dashOffset}
          transform="rotate(-90 32 32)"
          style={{
            transition: 'stroke-dashoffset 480ms cubic-bezier(0.22, 1, 0.36, 1)',
            filter:
              clamped > 0
                ? `drop-shadow(0 0 ${clamped >= 1 ? 6 : 3.5}px rgba(56, 189, 248, ${clamped >= 1 ? 0.55 : 0.35}))`
                : 'none',
          }}
        />

        {/* Liquid drop fill with soft curved meniscus */}
        <g clipPath={`url(#${clipId})`}>
          {clamped > 0 && (
            <path
              d={`M 20 ${liquidTop} Q 26 ${liquidTop - waveAmp} 32 ${liquidTop} T 44 ${liquidTop} L 44 48 L 20 48 Z`}
              fill={`url(#${gradId})`}
              fillOpacity={clamped >= 1 ? 0.96 : 0.88}
              style={{ transition: 'd 420ms cubic-bezier(0.22, 1, 0.36, 1)' }}
            />
          )}
        </g>

        {/* Sculpted glass drop outline */}
        <path
          d={COMPACT_DROP_PATH}
          fill="none"
          stroke={clamped > 0 ? WATER_BLUE_LIGHT : 'rgba(56, 189, 248, 0.52)'}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />

        {/* Specular highlight glint */}
        <path
          d="M 26.4 35.4 C 26.4 38.2 28.0 40.3 30.0 41.2"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity={clamped > 0.3 ? 0.6 : 0.2}
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

/** Hero 136×136 precision vessel dial with 24 bezel ticks, live preview arc, and dual-wave meniscus. */
function HeroHydrationDial({
  currentRatio,
  previewRatio,
}: {
  currentRatio: number;
  previewRatio: number;
}) {
  const clipId = useId();
  const arcGradId = useId();
  const liquidGradId = useId();

  const cur = Math.max(0, Math.min(1, currentRatio));
  const prev = Math.max(0, Math.min(1, previewRatio));
  const hasPreviewDelta = Math.abs(prev - cur) > 0.004;

  const curOffset = HERO_CIRC * (1 - cur);
  const prevOffset = HERO_CIRC * (1 - prev);

  // Drop liquid smoothly reflects projected preview fill
  const liquidRatio = prev;
  const liquidTop = 92 - 59 * liquidRatio;
  const waveAmp = liquidRatio > 0.04 && liquidRatio < 0.98 ? 3.2 : 0;

  return (
    <div
      className="relative mx-auto w-[140px] h-[140px] rounded-full flex items-center justify-center"
      style={{
        background:
          'radial-gradient(circle at 50% 24%, rgba(56, 189, 248, 0.12), rgba(5, 5, 8, 0.96) 68%)',
        boxShadow:
          'inset 0 3px 12px rgba(0, 0, 0, 0.82), inset 0 -1px 0 rgba(125, 211, 252, 0.14), 0 14px 32px -14px rgba(2, 132, 199, 0.32)',
      }}
    >
      <svg viewBox="0 0 128 128" className="w-full h-full overflow-visible" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <path d={HERO_DROP_PATH} />
          </clipPath>
          <linearGradient id={arcGradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={WATER_BLUE_LIGHT} />
            <stop offset="50%" stopColor={WATER_BLUE} />
            <stop offset="100%" stopColor={WATER_BLUE_DEEP} />
          </linearGradient>
          <linearGradient id={liquidGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={WATER_BLUE_LIGHT} stopOpacity="0.95" />
            <stop offset="45%" stopColor={WATER_BLUE} stopOpacity="0.92" />
            <stop offset="100%" stopColor={WATER_BLUE_DEEP} stopOpacity="0.98" />
          </linearGradient>
        </defs>

        {/* 24 precision dive-watch calibration ticks around perimeter */}
        {Array.from({ length: 24 }).map((_, i) => {
          const angle = (i * 15 - 90) * (Math.PI / 180);
          const isMajor = i % 6 === 0;
          const pos = i / 24;
          const isLit = pos < cur;
          const isPreviewLit = !isLit && pos < prev;
          const r1 = isMajor ? 55.5 : 57;
          const r2 = 60.5;
          return (
            <line
              key={i}
              x1={64 + Math.cos(angle) * r1}
              y1={64 + Math.sin(angle) * r1}
              x2={64 + Math.cos(angle) * r2}
              y2={64 + Math.sin(angle) * r2}
              stroke={
                isLit
                  ? WATER_BLUE_LIGHT
                  : isPreviewLit
                    ? WATER_BLUE
                    : 'rgba(125, 211, 252, 0.16)'
              }
              strokeOpacity={isLit ? 0.9 : isPreviewLit ? 0.55 : 1}
              strokeWidth={isMajor ? 1.6 : 1}
              strokeLinecap="round"
            />
          );
        })}

        {/* Carved recessed circular track */}
        <circle
          cx="64"
          cy="64"
          r={HERO_RADIUS}
          fill="none"
          stroke="rgba(56, 189, 248, 0.13)"
          strokeWidth="6"
        />

        {/* Projected live-preview arc while typing custom ml */}
        {hasPreviewDelta && prev > cur && (
          <circle
            cx="64"
            cy="64"
            r={HERO_RADIUS}
            fill="none"
            stroke={WATER_BLUE_LIGHT}
            strokeOpacity="0.38"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={HERO_CIRC}
            strokeDashoffset={prevOffset}
            transform="rotate(-90 64 64)"
            style={{ transition: 'stroke-dashoffset 320ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        )}

        {/* Active clockwise hydro-blue arc */}
        <circle
          cx="64"
          cy="64"
          r={HERO_RADIUS}
          fill="none"
          stroke={`url(#${arcGradId})`}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={HERO_CIRC}
          strokeDashoffset={hasPreviewDelta && prev < cur ? prevOffset : curOffset}
          transform="rotate(-90 64 64)"
          style={{
            transition: 'stroke-dashoffset 480ms cubic-bezier(0.22, 1, 0.36, 1)',
            filter:
              Math.max(cur, prev) > 0
                ? `drop-shadow(0 0 ${Math.max(cur, prev) >= 1 ? 10 : 6}px rgba(56, 189, 248, ${Math.max(cur, prev) >= 1 ? 0.6 : 0.38}))`
                : 'none',
          }}
        />

        {/* Sculpted center water drop with dual-layer liquid meniscus */}
        <g clipPath={`url(#${clipId})`}>
          {liquidRatio > 0 && (
            <>
              {/* Subtle back meniscus wave for optical depth */}
              <path
                d={`M 40 ${liquidTop + 1} Q 52 ${liquidTop + waveAmp + 1} 64 ${liquidTop + 1} T 88 ${liquidTop + 1} L 88 96 L 40 96 Z`}
                fill={WATER_BLUE_LIGHT}
                fillOpacity="0.32"
              />
              {/* Front liquid body */}
              <path
                d={`M 40 ${liquidTop} Q 52 ${liquidTop - waveAmp} 64 ${liquidTop} T 88 ${liquidTop} L 88 96 L 40 96 Z`}
                fill={`url(#${liquidGradId})`}
              />
            </>
          )}
        </g>

        {/* Glass drop outer silhouette */}
        <path
          d={HERO_DROP_PATH}
          fill="none"
          stroke={liquidRatio > 0 ? WATER_BLUE_LIGHT : 'rgba(125, 211, 252, 0.45)'}
          strokeWidth="2.1"
          strokeLinejoin="round"
        />

        {/* Specular highlight curve inside left belly */}
        <path
          d="M 52.5 70.5 C 52.5 76.5 55.8 81.2 60.2 83.2"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity={liquidRatio > 0.25 ? 0.62 : 0.22}
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        {/* Tiny upper rim catchlight dot */}
        <circle
          cx="54.2"
          cy="64.5"
          r="1.3"
          fill="#FFFFFF"
          fillOpacity={liquidRatio > 0.45 ? 0.55 : 0.18}
        />
      </svg>
    </div>
  );
}

interface WaterModalProps {
  open: boolean;
  waterMl: number;
  targetMl: number;
  onClose: () => void;
  onSaveWaterMl: (nextWaterMl: number) => void;
}

export function WaterModal({
  open,
  waterMl,
  targetMl,
  onClose,
  onSaveWaterMl,
}: WaterModalProps) {
  const [mode, setMode] = useState<'add' | 'set'>('add');
  const [amountInput, setAmountInput] = useState('');

  useEffect(() => {
    if (!open) return;
    setMode('add');
    setAmountInput('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const target = targetMl > 0 ? targetMl : 2500;
  const trimmed = amountInput.trim();
  const parsed = trimmed ? Number.parseInt(trimmed, 10) : NaN;
  const isValid = !Number.isNaN(parsed) && (mode === 'add' ? parsed > 0 : parsed >= 0);

  const projectedMl = isValid
    ? mode === 'add'
      ? Math.max(0, Math.min(20000, waterMl + parsed))
      : Math.max(0, Math.min(20000, parsed))
    : waterMl;

  const currentRatio = Math.min(1, waterMl / target);
  const previewRatio = Math.min(1, projectedMl / target);
  const displayPct = Math.round(previewRatio * 100);
  const remainingMl = Math.max(0, target - projectedMl);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    onSaveWaterMl(projectedMl);
    onClose();
  };

  return createPortal(
    <div
      className="os-modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4"
      style={{
        background: 'rgba(3, 5, 9, 0.84)',
        backdropFilter: 'blur(12px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Log Water"
        className="os-modal-panel relative w-full max-w-[360px] rounded-[24px] overflow-hidden p-6 space-y-6"
        style={{
          background:
            'radial-gradient(ellipse 85% 42% at 50% 0%, rgba(56, 189, 248, 0.13), transparent 72%), linear-gradient(180deg, #171A21 0%, #0E1015 100%)',
          border: '1px solid rgba(125, 211, 252, 0.16)',
          boxShadow:
            '0 28px 64px -16px rgba(0, 0, 0, 0.94), 0 0 0 1px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(186, 230, 253, 0.2)',
        }}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between">
          <div>
            <p
              className="os-mono text-[10.5px] uppercase tracking-[0.14em]"
              style={{ color: WATER_BLUE }}
            >
              Hydration · {displayPct}%
            </p>
            <h2 className="os-display text-[19px] mt-0.5" style={{ color: 'var(--os-ink)' }}>
              Log Water
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close water modal"
            className="os-snap w-8 h-8 rounded-full well well-interactive flex items-center justify-center cursor-pointer"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Centerpiece Precision Vessel Dial + Live Projection Readout */}
        <div className="flex flex-col items-center text-center space-y-3.5">
          <HeroHydrationDial currentRatio={currentRatio} previewRatio={previewRatio} />

          <div className="space-y-1">
            <div className="flex items-baseline justify-center gap-2">
              <span
                className="os-display os-mono text-[28px] leading-none tracking-tight"
                style={{ color: 'var(--os-ink)' }}
              >
                {formatWaterVolume(projectedMl)}
              </span>
              {isValid && projectedMl !== waterMl && (
                <span
                  className="os-mono text-xs px-2 py-0.5 rounded-full"
                  style={{
                    background: 'rgba(56, 189, 248, 0.14)',
                    color: WATER_BLUE_LIGHT,
                    border: '1px solid rgba(56, 189, 248, 0.28)',
                  }}
                >
                  {mode === 'add' ? `+${parsed} ml` : `was ${formatWaterVolume(waterMl)}`}
                </span>
              )}
            </div>
            <p className="os-mono text-[11px]" style={{ color: 'var(--os-ink-muted)' }}>
              {remainingMl > 0
                ? `${formatWaterVolume(remainingMl)} left to ${formatWaterVolume(target)} goal`
                : `Daily ${formatWaterVolume(target)} goal reached ✓`}
            </p>
          </div>
        </div>

        {/* Form: Segmented Mode Switch + Sculpted Custom Amount Dial Input + Focal CTA */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Segmented Mode Pill */}
          <div
            className="grid grid-cols-2 p-1 rounded-[12px]"
            style={{
              background: 'rgba(5, 6, 10, 0.85)',
              border: '1px solid rgba(255, 255, 255, 0.06)',
              boxShadow: 'inset 0 2px 5px rgba(0, 0, 0, 0.75)',
            }}
          >
            {(
              [
                ['add', 'Add intake'],
                ['set', 'Set total'],
              ] as const
            ).map(([key, label]) => {
              const active = mode === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMode(key)}
                  className="os-snap os-mono text-[11.5px] py-1.5 rounded-[9px] cursor-pointer transition-all"
                  style={{
                    background: active ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                    color: active ? WATER_BLUE_LIGHT : 'var(--os-ink-muted)',
                    border: active
                      ? '1px solid rgba(56, 189, 248, 0.32)'
                      : '1px solid transparent',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Sculpted Oversized Custom Input Well */}
          <label
            className="block rounded-[16px] px-4 py-3.5 cursor-text transition-colors"
            style={{
              background: 'rgba(4, 6, 10, 0.92)',
              border: `1px solid ${isValid ? 'rgba(56, 189, 248, 0.45)' : 'rgba(255, 255, 255, 0.08)'}`,
              boxShadow: isValid
                ? 'inset 0 2px 8px rgba(0, 0, 0, 0.85), 0 0 0 3px rgba(56, 189, 248, 0.08)'
                : 'inset 0 2px 8px rgba(0, 0, 0, 0.85)',
            }}
          >
            <div className="flex items-baseline justify-center gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={20000}
                autoFocus
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder={mode === 'add' ? '300' : String(waterMl)}
                aria-label="Custom water amount in ml"
                className="os-no-spinner os-mono text-[32px] leading-none font-semibold bg-transparent text-center focus:outline-none w-32"
                style={{ color: 'var(--os-ink)' }}
              />
              <span
                className="os-mono text-sm uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-dim)' }}
              >
                ml
              </span>
            </div>
          </label>

          {/* Focal Brushed Hydro-Blue CTA */}
          <button
            type="submit"
            disabled={!isValid}
            className="os-snap w-full py-3 rounded-[13px] text-[13px] font-semibold tracking-tight cursor-pointer transition-all disabled:opacity-35 disabled:cursor-not-allowed"
            style={{
              background: `linear-gradient(180deg, ${WATER_BLUE_LIGHT} 0%, ${WATER_BLUE} 42%, ${WATER_BLUE_DEEP} 100%)`,
              color: '#04131E',
              boxShadow: isValid
                ? '0 10px 26px -8px rgba(56, 189, 248, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.55)'
                : 'none',
            }}
          >
            {!isValid
              ? 'Enter amount in ml'
              : mode === 'add'
                ? `Log +${parsed} ml`
                : `Set total to ${formatWaterVolume(projectedMl)}`}
          </button>
        </form>
      </div>
    </div>,
    document.body,
  );
}
