import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatWaterVolume } from '@daily-os/shared/domain';
import { api } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { LifeCalendar } from './LifeCalendar';
import { DayDossierModal } from './DayDossierModal';

const TOOLTIP_STYLE = {
  backgroundColor: '#0B0B0E',
  border: '1px solid rgba(255, 255, 255, 0.14)',
  borderRadius: '10px',
  boxShadow: '0 14px 32px rgba(0, 0, 0, 0.88)',
  fontSize: '12px',
  color: '#F2F2F5',
};

const AXIS_TICK_COLOR = '#6E6E7A';
const GRID_STROKE = 'rgba(255, 255, 255, 0.05)';

function shortDate(iso: string): string {
  return iso.slice(5);
}

function formatWrappedClock(wrappedHour: number): string {
  const normalized = ((wrappedHour % 24) + 24) % 24;
  let h = Math.floor(normalized);
  let m = Math.round((normalized - h) * 60);
  if (m === 60) {
    h = (h + 1) % 24;
    m = 0;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatHoursHm(hours: number): string {
  const totalMins = Math.round(hours * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function qualityToOpacity(quality: number | null): number {
  if (quality == null) return 0.52;
  if (quality <= 1) return 0.28;
  if (quality === 2) return 0.44;
  if (quality === 3) return 0.62;
  if (quality === 4) return 0.80;
  return 0.96;
}

interface SleepChartDatum {
  date: string;
  hours: number | null;
  quality: number | null;
  bedtimeHour: number | null;
  wakeHour: number | null;
  windowRange: [number, number] | null;
}

interface SleepTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: SleepChartDatum }>;
}

function SleepWindowTooltip({ active, payload }: SleepTooltipProps) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row || row.hours == null || !row.windowRange) return null;

  return (
    <div style={TOOLTIP_STYLE} className="px-3 py-2 space-y-1">
      <div className="os-mono text-[11px]" style={{ color: '#8E8E9A' }}>
        {row.date}
      </div>
      <div className="os-mono text-xs font-semibold" style={{ color: '#F2F2F5' }}>
        {formatWrappedClock(row.windowRange[0])} → {formatWrappedClock(row.windowRange[1])}
      </div>
      <div className="flex items-center justify-between gap-4 text-[11px] os-mono" style={{ color: '#B4B4BE' }}>
        <span>{formatHoursHm(row.hours)}</span>
        <span>{row.quality != null ? `★ ${row.quality}/5` : 'unrated'}</span>
      </div>
    </div>
  );
}

interface InsightsViewProps {
  initialDossier?: { date: string; openGraceEdit?: boolean } | null;
  onClearInitialDossier?: () => void;
  onOpenWeeklyReset?: () => void;
}

export function InsightsView({
  initialDossier,
  onClearInitialDossier,
  onOpenWeeklyReset,
}: InsightsViewProps = {}) {
  const [range, setRange] = useState<'7d' | '30d' | '90d'>('30d');
  const [sleepChartMode, setSleepChartMode] = useState<'window' | 'duration'>('window');
  const [exerciseId, setExerciseId] = useState<string>('');
  const [selectedDossier, setSelectedDossier] = useState<{
    date: string;
    openGraceEdit?: boolean;
  } | null>(initialDossier ?? null);

  useEffect(() => {
    if (initialDossier) {
      setSelectedDossier(initialDossier);
      onClearInitialDossier?.();
    }
  }, [initialDossier, onClearInitialDossier]);

  const insightsQuery = useQuery({
    queryKey: ['insights', range, exerciseId],
    queryFn: () => api.getInsights(range, exerciseId || undefined),
    placeholderData: keepPreviousData,
  });

  const sleepModel = useMemo(() => {
    const raw = insightsQuery.data?.sleep.series ?? [];
    const series: SleepChartDatum[] = raw.map((pt) => {
      if (pt.bedtimeHour == null || pt.hours == null) {
        return { ...pt, windowRange: null };
      }
      const start = pt.bedtimeHour;
      const end = Math.round((start + pt.hours) * 100) / 100;
      return { ...pt, windowRange: [start, end] };
    });

    const valid = series.filter((s) => s.windowRange != null);
    let minStart = 22;
    let maxEnd = 32;
    let avgBedtime: number | null = null;
    let avgWake: number | null = null;

    if (valid.length > 0) {
      const starts = valid.map((s) => s.windowRange![0]);
      const ends = valid.map((s) => s.windowRange![1]);
      minStart = Math.floor(Math.min(22, ...starts) - 0.5);
      maxEnd = Math.ceil(Math.max(32, ...ends) + 0.5);
      avgBedtime = starts.reduce((a, b) => a + b, 0) / starts.length;
      avgWake = ends.reduce((a, b) => a + b, 0) / ends.length;
    }

    const ticks: number[] = [];
    const firstEven = minStart % 2 === 0 ? minStart : minStart - 1;
    for (let t = firstEven; t <= maxEnd; t += 2) {
      if (t >= minStart && t <= maxEnd) ticks.push(t);
    }

    return {
      series,
      domain: [minStart, maxEnd] as [number, number],
      ticks,
      avgBedtime,
      avgWake,
    };
  }, [insightsQuery.data?.sleep.series]);

  if (insightsQuery.isLoading || !insightsQuery.data) {
    return (
      <div className="p-4 sm:p-6 lg:p-7 max-w-7xl mx-auto space-y-4">
        <div className="h-12 rounded-2xl well animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 h-72 rounded-2xl well animate-pulse" />
          <div className="lg:col-span-5 h-72 rounded-2xl well animate-pulse" />
        </div>
      </div>
    );
  }

  const data = insightsQuery.data;
  const wr = data.weeklyReview;

  const phoneDays = data.phoneVsFocus.series.filter((p) => p.phoneHours != null);
  const avgPhoneHrs =
    phoneDays.length > 0
      ? phoneDays.reduce((acc, p) => acc + (p.phoneHours ?? 0), 0) / phoneDays.length
      : null;
  const avgFocusHrs =
    data.phoneVsFocus.series.length > 0
      ? data.phoneVsFocus.series.reduce((acc, p) => acc + p.deepWorkHours, 0) /
        data.phoneVsFocus.series.length
      : null;

  return (
    <div className="p-4 sm:p-6 lg:p-7 max-w-7xl mx-auto space-y-5">
      {/* Header + Range Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
            Telemetry &amp; Performance · {data.fromDate} → {data.toDate}
          </p>
          <h1 className="os-display text-xl mt-0.5" style={{ color: 'var(--os-ink)' }}>
            Insights &amp; Weekly Review
          </h1>
        </div>

        <div className="inline-flex p-1 well os-mono text-xs gap-1">
          {(['7d', '30d', '90d'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`os-snap px-3 py-1 rounded-[7px] uppercase cursor-pointer ${
                range === r ? 'chrome-btn font-semibold' : 'hover:bg-white/[0.04]'
              }`}
              style={range === r ? undefined : { color: 'var(--os-ink-muted)' }}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* HERO: Interactive Monthly Life Ledger Calendar */}
      <LifeCalendar
        onSelectDate={(date, opts) =>
          setSelectedDossier({ date, openGraceEdit: opts?.openGraceEdit })
        }
      />

      {/* ROW 1: 7 cols Sleep Window / Duration + 5 cols Automated Weekly Review */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <ObsidianTile className="p-5 lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Sleep Window &amp; Consistency
              </div>
              <div className="flex flex-wrap items-baseline gap-3 mt-1">
                <div className="os-display os-mono text-2xl leading-none" style={{ color: 'var(--os-ink)' }}>
                  {data.sleep.avgHours != null ? `${data.sleep.avgHours.toFixed(1)}h` : '—'}{' '}
                  <span className="text-xs font-normal" style={{ color: 'var(--os-ink-dim)' }}>
                    avg
                  </span>
                </div>
                {sleepModel.avgBedtime != null && sleepModel.avgWake != null && (
                  <span className="os-mono text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                    {formatWrappedClock(sleepModel.avgBedtime)} → {formatWrappedClock(sleepModel.avgWake)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className="os-mono text-[11px] px-2.5 py-1 rounded-full well"
                style={{ color: 'var(--os-ink-secondary)' }}
              >
                {data.sleep.bedtimeDriftMins != null ? `±${data.sleep.bedtimeDriftMins}m drift` : 'Need 2+ logs'}
              </span>

              {/* Dual-Mode Chart Toggle: Circadian Window vs Duration Trend */}
              <div className="inline-flex p-0.5 well os-mono text-[11px]">
                {(
                  [
                    ['window', 'Window'],
                    ['duration', 'Duration'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSleepChartMode(mode)}
                    className={`os-snap px-2.5 py-1 rounded-[7px] cursor-pointer ${
                      sleepChartMode === mode ? 'shadow-item font-medium' : ''
                    }`}
                    style={{
                      background: sleepChartMode === mode ? 'var(--os-inset-active)' : 'transparent',
                      color: sleepChartMode === mode ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      border: sleepChartMode === mode ? '1px solid var(--os-border-strong)' : '1px solid transparent',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="h-56 w-full well p-2.5">
            <ResponsiveContainer width="100%" height="100%">
              {sleepChartMode === 'window' ? (
                <BarChart
                  data={sleepModel.series}
                  margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  barCategoryGap={range === '7d' ? '34%' : range === '30d' ? '24%' : '14%'}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={shortDate}
                    stroke={AXIS_TICK_COLOR}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    reversed
                    domain={sleepModel.domain}
                    ticks={sleepModel.ticks}
                    tickFormatter={formatWrappedClock}
                    stroke={AXIS_TICK_COLOR}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255, 255, 255, 0.035)' }}
                    content={<SleepWindowTooltip />}
                  />
                  {sleepModel.avgBedtime != null && (
                    <ReferenceLine
                      y={sleepModel.avgBedtime}
                      stroke="rgba(255, 255, 255, 0.16)"
                      strokeDasharray="4 4"
                    />
                  )}
                  {sleepModel.avgWake != null && (
                    <ReferenceLine
                      y={sleepModel.avgWake}
                      stroke="rgba(255, 255, 255, 0.16)"
                      strokeDasharray="4 4"
                    />
                  )}
                  <Bar
                    dataKey="windowRange"
                    name="Sleep Window"
                    radius={[5, 5, 5, 5]}
                    maxBarSize={18}
                    isAnimationActive={false}
                  >
                    {sleepModel.series.map((entry) => (
                      <Cell
                        key={entry.date}
                        fill="#EAEAEF"
                        fillOpacity={qualityToOpacity(entry.quality)}
                      />
                    ))}
                  </Bar>
                </BarChart>
              ) : (
                <AreaChart
                  data={sleepModel.series}
                  margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="sleepAreaFade" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#F2F2F5" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="#F2F2F5" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={shortDate}
                    stroke={AXIS_TICK_COLOR}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    domain={[4, 10]}
                    stroke={AXIS_TICK_COLOR}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => `${v}h`}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val: unknown) => [
                      typeof val === 'number' ? formatHoursHm(val) : '—',
                      'Duration',
                    ]}
                  />
                  <ReferenceLine
                    y={7.5}
                    stroke="rgba(255, 255, 255, 0.20)"
                    strokeDasharray="4 4"
                  />
                  <Area
                    type="monotone"
                    dataKey="hours"
                    name="Sleep (hrs)"
                    stroke="#ECECF0"
                    strokeWidth={2}
                    fill="url(#sleepAreaFade)"
                    connectNulls
                    isAnimationActive={false}
                    dot={{ r: 2.5, fill: '#F2F2F5', stroke: '#09090B', strokeWidth: 1.5 }}
                    activeDot={{ r: 4.5, fill: '#FFFFFF', stroke: '#09090B', strokeWidth: 1.5 }}
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>

          {/* Minimal Legend Row */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 os-mono text-[11px]"
            style={{ color: 'var(--os-ink-dim)' }}
          >
            {sleepChartMode === 'window' ? (
              <>
                <span>Top = bedtime · Bottom = wake · Dashed = avg window</span>
                <span className="flex items-center gap-1.5">
                  <span>Quality</span>
                  {[1, 2, 3, 4, 5].map((q) => (
                    <span
                      key={q}
                      className="w-2.5 h-2.5 rounded-[3px] inline-block"
                      style={{ background: '#EAEAEF', opacity: qualityToOpacity(q) }}
                      title={`Quality ${q}/5`}
                    />
                  ))}
                </span>
              </>
            ) : (
              <>
                <span>Zoomed 4h–10h trend · Dashed = 7.5h target</span>
                <span>{range.toUpperCase()} window</span>
              </>
            )}
          </div>
        </ObsidianTile>

        {/* Automated Weekly Review Rollup (Plane 3: Raised) */}
        <ObsidianTile variant="raised" className="p-5 lg:col-span-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="os-display text-[15px]" style={{ color: 'var(--os-ink)' }}>
                Automated Weekly Review
              </h2>
              <p className="os-mono text-[11px] mt-0.5" style={{ color: 'var(--os-ink-dim)' }}>
                {wr.weekKey} · {wr.fromDate} → {wr.toDate}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenWeeklyReset && (
                <button
                  type="button"
                  onClick={onOpenWeeklyReset}
                  className="os-snap chrome-btn text-[11px] px-2.5 py-1 rounded-full font-semibold cursor-pointer"
                >
                  Seal Week
                </button>
              )}
              <span
                className="os-mono text-[11px] px-2.5 py-1 rounded-full well"
                style={{ color: 'var(--os-ink)', borderColor: 'var(--os-border-strong)' }}
              >
                {wr.habitCompletionPct}% habits
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3.5 well">
              <div className="os-mono text-[11px] uppercase tracking-[0.06em]" style={{ color: 'var(--os-ink-muted)' }}>
                Deep Work
              </div>
              <div className="os-display os-mono text-2xl mt-1" style={{ color: 'var(--os-ink)' }}>
                {wr.deepWorkHours}h
              </div>
            </div>
            <div className="p-3.5 well">
              <div className="os-mono text-[11px] uppercase tracking-[0.06em]" style={{ color: 'var(--os-ink-muted)' }}>
                Workouts
              </div>
              <div className="os-display os-mono text-2xl mt-1" style={{ color: 'var(--os-ink)' }}>
                {wr.workoutsCompleted}
                {wr.prsHit > 0 && (
                  <span className="text-xs font-normal ml-1.5" style={{ color: 'var(--os-ink-secondary)' }}>
                    · {wr.prsHit} PR
                  </span>
                )}
              </div>
            </div>
            <div className="p-3.5 well">
              <div className="os-mono text-[11px] uppercase tracking-[0.06em]" style={{ color: 'var(--os-ink-muted)' }}>
                Tasks Done
              </div>
              <div className="os-display os-mono text-2xl mt-1" style={{ color: 'var(--os-ink)' }}>
                {wr.tasksCompleted}
              </div>
            </div>
            <div className="p-3.5 well">
              <div className="os-mono text-[11px] uppercase tracking-[0.06em]" style={{ color: 'var(--os-ink-muted)' }}>
                Rolled Over
              </div>
              <div
                className="os-display os-mono text-2xl mt-1"
                style={{ color: wr.tasksRolledOver > 0 ? 'var(--os-ink-secondary)' : 'var(--os-ink)' }}
              >
                {wr.tasksRolledOver}
              </div>
            </div>
          </div>

          {(wr.reflections.length > 0 || wr.pinnedNotes.length > 0) && (
            <div className="space-y-2 text-xs pt-3" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
              {wr.reflections.slice(0, 2).map((r) => (
                <div key={r.date} className="px-3 py-2 well truncate">
                  <span className="os-mono mr-2" style={{ color: 'var(--os-ink-secondary)' }}>
                    {r.date.slice(5)}
                  </span>
                  <span style={{ color: 'var(--os-ink-muted)' }}>{r.win || r.next}</span>
                </div>
              ))}
              {wr.pinnedNotes.slice(0, 2).map((n) => (
                <div key={n.id} className="px-3 py-2 well truncate">
                  <span className="os-mono mr-2 text-[10px]" style={{ color: 'var(--os-ink-dim)' }}>
                    PIN
                  </span>
                  <span style={{ color: 'var(--os-ink-secondary)' }}>{n.title}</span>
                </div>
              ))}
            </div>
          )}
        </ObsidianTile>
      </div>

      {/* ROW 2: 6 cols Phone vs Deep Work + 6 cols Strength 1RM */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <ObsidianTile className="p-5 lg:col-span-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Phone vs. Deep Work (hrs)
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs os-mono">
                <span className="flex items-center gap-1.5" style={{ color: 'var(--os-ink-muted)' }}>
                  <span className="w-2.5 h-2.5 rounded-[3px] inline-block" style={{ background: '#3F3F48' }} />
                  Phone {avgPhoneHrs != null ? `(${avgPhoneHrs.toFixed(1)}h avg)` : ''}
                </span>
                <span className="flex items-center gap-1.5" style={{ color: 'var(--os-ink)' }}>
                  <span className="w-2.5 h-2.5 rounded-[3px] inline-block" style={{ background: '#EAEAEF' }} />
                  Deep Work {avgFocusHrs != null ? `(${avgFocusHrs.toFixed(1)}h avg)` : ''}
                </span>
              </div>
            </div>
            <span
              className="os-mono text-[11px] px-2.5 py-0.5 rounded-full well capitalize"
              style={{ color: 'var(--os-ink-dim)' }}
            >
              {data.phoneVsFocus.source}
            </span>
          </div>

          <div className="h-52 w-full well p-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.phoneVsFocus.series} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke={AXIS_TICK_COLOR} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke={AXIS_TICK_COLOR} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
                <Bar dataKey="phoneHours" name="Phone (hrs)" fill="#3F3F48" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="deepWorkHours" name="Deep Work (hrs)" fill="#EAEAEF" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ObsidianTile>

        {/* Strength Progression (Est. 1RM Epley) */}
        <ObsidianTile className="p-5 lg:col-span-6 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Strength Progression · Est. 1RM
              </div>
              <div className="os-display os-mono text-xl mt-1" style={{ color: 'var(--os-ink)' }}>
                {data.strength.series.length > 0
                  ? `${data.strength.series[data.strength.series.length - 1]!.est1RmKg} kg`
                  : 'No logged sets'}
              </div>
            </div>

            <select
              value={exerciseId || data.strength.selectedExerciseId || ''}
              onChange={(e) => setExerciseId(e.target.value)}
              className="os-mono text-xs px-3 py-1.5 well well-interactive cursor-pointer max-w-[210px] focus:outline-none"
              style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
            >
              {data.strength.exercises.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} {e.hasData ? '●' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="h-52 w-full well p-2">
            {data.strength.series.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
                Log working sets for this exercise to plot 1RM progression.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.strength.series} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="date" tickFormatter={shortDate} stroke={AXIS_TICK_COLOR} fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis domain={['auto', 'auto']} stroke={AXIS_TICK_COLOR} fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Line
                    type="monotone"
                    dataKey="est1RmKg"
                    name="Est. 1RM (kg)"
                    stroke="#ECECF0"
                    strokeWidth={2}
                    isAnimationActive={false}
                    dot={(props) => {
                      const { cx, cy, payload } = props as { cx?: number; cy?: number; payload?: { isPr?: boolean } };
                      if (cx == null || cy == null) return <g />;
                      return (
                        <circle
                          key={`${cx}-${cy}`}
                          cx={cx}
                          cy={cy}
                          r={payload?.isPr ? 5 : 3}
                          fill={payload?.isPr ? '#FFFFFF' : '#B4B4BE'}
                          stroke="#09090B"
                          strokeWidth={1.5}
                        />
                      );
                    }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </ObsidianTile>
      </div>

      {/* ROW 3: 5 cols Bodyweight 7D Rolling Avg + 7 cols Habit Heatmap & Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <ObsidianTile className="p-5 lg:col-span-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <div
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Bodyweight · 7D Rolling Avg
              </div>
              <div className="os-display os-mono text-xl mt-1" style={{ color: 'var(--os-ink)' }}>
                {(() => {
                  const last = [...data.bodyweight.series].reverse().find((p) => p.rollingAvg != null);
                  return last ? `${last.rollingAvg} kg` : '—';
                })()}
              </div>
            </div>
            <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
              7D smoothed
            </span>
          </div>

          <div className="h-48 w-full well p-2">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.bodyweight.series} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke={AXIS_TICK_COLOR} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis domain={['dataMin - 1', 'dataMax + 1']} stroke={AXIS_TICK_COLOR} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Line type="monotone" dataKey="value" name="Daily (kg)" stroke="#5A5A66" strokeWidth={1} dot={{ r: 2.2, fill: '#8E8E9A' }} connectNulls isAnimationActive={false} />
                <Line type="monotone" dataKey="rollingAvg" name="7D Avg (kg)" stroke="#ECECF0" strokeWidth={2.2} dot={false} connectNulls isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </ObsidianTile>

        {/* Habit Consistency Heatmap + Per-Habit 7D/30D % */}
        <ObsidianTile className="p-5 lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <span
              className="os-mono text-[11px] uppercase tracking-[0.08em]"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              Habit Consistency Heatmap ({range.toUpperCase()})
            </span>
            <span className="os-mono text-[11px] flex items-center gap-1" style={{ color: 'var(--os-ink-dim)' }}>
              <span>Less</span>
              {[0, 0.22, 0.45, 0.72, 0.96].map((op, i) => (
                <span
                  key={i}
                  className="w-2.5 h-2.5 rounded-[2px] inline-block"
                  style={{
                    background: op === 0 ? 'var(--os-well-bg)' : '#F2F2F5',
                    opacity: op === 0 ? 1 : op,
                    border: '1px solid var(--os-border)',
                  }}
                />
              ))}
              <span>More</span>
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {data.habits.heatmap.map((cell) => (
              <button
                key={cell.date}
                type="button"
                onClick={() => setSelectedDossier({ date: cell.date })}
                title={`${cell.date}: ${cell.completed}/${cell.total} (${cell.pct}%) · Click for stats`}
                className="w-5 h-5 rounded-[4px] transition-transform hover:scale-110 cursor-pointer"
                style={{
                  background: cell.level === 0 ? 'var(--os-well-bg)' : '#F2F2F5',
                  opacity:
                    cell.level === 0
                      ? 1
                      : cell.level === 1
                        ? 0.20
                        : cell.level === 2
                          ? 0.42
                          : cell.level === 3
                            ? 0.68
                            : 0.94,
                  border: '1px solid var(--os-border)',
                  boxShadow: cell.level === 0 ? 'inset 0 1px 2px rgba(0,0,0,0.7)' : 'none',
                }}
              />
            ))}
          </div>

          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3 text-xs"
            style={{ borderTop: '1px solid var(--os-border-subtle)' }}
          >
            {data.habits.breakdown.map((h) => (
              <div key={h.id} className="flex items-center justify-between px-3 py-2 well">
                <span className="truncate pr-2 text-[13px]" style={{ color: 'var(--os-ink-secondary)' }}>
                  {h.name}
                </span>
                <span className="os-mono text-[11px] shrink-0" style={{ color: 'var(--os-ink-muted)' }}>
                  7d <strong style={{ color: 'var(--os-ink)' }}>{h.pct7d}%</strong> · 30d {h.pct30d}%
                </span>
              </div>
            ))}
          </div>
        </ObsidianTile>
      </div>

      {/* ROW 4: Daily Hydration vs Target */}
      {data.hydration && (
        <ObsidianTile className="p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div
                className="os-mono text-[11px] uppercase tracking-[0.08em]"
                style={{ color: 'var(--os-ink-muted)' }}
              >
                Hydration · Daily Intake vs {formatWaterVolume(data.hydration.targetMl)} Target
              </div>
              <div className="flex items-baseline gap-3 mt-1">
                <span className="os-display os-mono text-xl" style={{ color: 'var(--os-ink)' }}>
                  {data.hydration.avgMl != null ? `${formatWaterVolume(data.hydration.avgMl)} avg` : '—'}
                </span>
                <span className="os-mono text-[11px]" style={{ color: 'var(--os-ink-dim)' }}>
                  {data.hydration.goalHitDays} goal {data.hydration.goalHitDays === 1 ? 'day' : 'days'} hit
                </span>
              </div>
            </div>
          </div>

          <div className="h-44 w-full well p-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.hydration.series} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke={AXIS_TICK_COLOR} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke={AXIS_TICK_COLOR} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `${Math.round(Number(v) / 100) / 10}L`} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: unknown) => [formatWaterVolume(Number(value)), 'Water']}
                />
                <ReferenceLine
                  y={data.hydration.targetMl}
                  stroke="rgba(56, 189, 248, 0.45)"
                  strokeDasharray="4 4"
                />
                <Bar dataKey="waterMl" name="Water" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {data.hydration.series.map((entry) => {
                    const hit = (entry.waterMl ?? 0) >= data.hydration!.targetMl;
                    return (
                      <Cell
                        key={entry.date}
                        fill={hit ? '#38BDF8' : '#0EA5E9'}
                        fillOpacity={entry.waterMl ? (hit ? 0.94 : 0.58) : 0.14}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ObsidianTile>
      )}
      <DayDossierModal
        date={selectedDossier?.date ?? null}
        initialGraceEdit={selectedDossier?.openGraceEdit}
        onClose={() => setSelectedDossier(null)}
        onChangeDate={(nextDate) => setSelectedDossier({ date: nextDate })}
      />
    </div>
  );
}
