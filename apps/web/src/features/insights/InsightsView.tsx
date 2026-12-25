import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';

const TOOLTIP_STYLE = {
  backgroundColor: 'rgba(10, 10, 13, 0.94)',
  border: '1px solid rgba(140, 194, 255, 0.35)',
  borderRadius: '10px',
  fontSize: '12px',
  color: '#F5F5F7',
};

function shortDate(iso: string): string {
  return iso.slice(5);
}

export function InsightsView() {
  const [range, setRange] = useState<'7d' | '30d' | '90d'>('30d');
  const [exerciseId, setExerciseId] = useState<string>('');

  const insightsQuery = useQuery({
    queryKey: ['insights', range, exerciseId],
    queryFn: () => api.getInsights(range, exerciseId || undefined),
  });

  if (insightsQuery.isLoading || !insightsQuery.data) {
    return (
      <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-3">
        <div className="h-10 rounded-xl well animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-7 h-64 rounded-2xl well animate-pulse" />
          <div className="lg:col-span-5 h-64 rounded-2xl well animate-pulse" />
        </div>
      </div>
    );
  }

  const data = insightsQuery.data;
  const wr = data.weeklyReview;

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-4">
      {/* Header + Range Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
            Telemetry & Performance · {data.fromDate} → {data.toDate}
          </p>
          <h1 className="os-display text-xl mt-0.5">Insights & Weekly Review</h1>
        </div>

        <div className="inline-flex p-0.5 well os-mono text-xs">
          {(['7d', '30d', '90d'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`os-snap px-3 py-1.5 rounded-md uppercase cursor-pointer ${
                range === r ? 'chrome-btn font-semibold' : ''
              }`}
              style={range === r ? undefined : { color: 'var(--os-ink-muted)' }}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* ROW 1: 7 cols Sleep + 5 cols Automated Weekly Review */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <ObsidianTile className="p-4 lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                Sleep Duration & Bedtime Consistency
              </div>
              <div className="os-display os-mono text-2xl mt-0.5">
                {data.sleep.avgHours != null ? `${data.sleep.avgHours.toFixed(1)}h` : '—'}{' '}
                <span className="text-xs font-normal" style={{ color: 'var(--os-ink-muted)' }}>
                  avg
                </span>
              </div>
            </div>
            <span className="os-mono text-xs px-2.5 py-0.5 rounded-full well" style={{ color: 'var(--os-shine-bright)', borderColor: 'var(--os-shine-rim)' }}>
              {data.sleep.bedtimeDriftMins != null ? `±${data.sleep.bedtimeDriftMins}m bedtime drift` : 'Need 2+ logs'}
            </span>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.sleep.series} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke="#6E6E77" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis domain={[0, 10]} stroke="#6E6E77" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="hours" name="Sleep (hrs)" fill="#8CC2FF" fillOpacity={0.78} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ObsidianTile>

        {/* Automated Weekly Review Rollup */}
        <ObsidianTile liveEdge className="p-4 lg:col-span-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="os-display text-sm">Automated Weekly Review</h2>
              <p className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
                {wr.weekKey} · {wr.fromDate} → {wr.toDate}
              </p>
            </div>
            <span className="os-mono text-xs px-2 py-0.5 rounded-full" style={{ background: 'var(--os-shine-soft)', color: 'var(--os-shine-bright)', border: '1px solid var(--os-shine-rim)' }}>
              {wr.habitCompletionPct}% habits
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-3 well">
              <div style={{ color: 'var(--os-ink-muted)' }}>Deep Work</div>
              <div className="os-display os-mono text-xl mt-0.5">{wr.deepWorkHours}h</div>
            </div>
            <div className="p-3 well">
              <div style={{ color: 'var(--os-ink-muted)' }}>Workouts</div>
              <div className="os-display os-mono text-xl mt-0.5">
                {wr.workoutsCompleted}{' '}
                {wr.prsHit > 0 && (
                  <span className="text-xs font-normal" style={{ color: 'var(--os-shine-bright)' }}>
                    · {wr.prsHit} PR
                  </span>
                )}
              </div>
            </div>
            <div className="p-3 well">
              <div style={{ color: 'var(--os-ink-muted)' }}>Tasks Done</div>
              <div className="os-display os-mono text-xl mt-0.5">{wr.tasksCompleted}</div>
            </div>
            <div className="p-3 well">
              <div style={{ color: 'var(--os-ink-muted)' }}>Rolled Over</div>
              <div className="os-display os-mono text-xl mt-0.5" style={{ color: wr.tasksRolledOver > 0 ? 'var(--os-shine-bright)' : 'var(--os-ink)' }}>
                {wr.tasksRolledOver}
              </div>
            </div>
          </div>

          {(wr.reflections.length > 0 || wr.pinnedNotes.length > 0) && (
            <div className="space-y-1.5 text-xs pt-2" style={{ borderTop: '1px solid var(--os-border)' }}>
              {wr.reflections.slice(0, 2).map((r) => (
                <div key={r.date} className="px-2.5 py-1.5 well truncate">
                  <span className="os-mono mr-1.5" style={{ color: 'var(--os-shine-bright)' }}>
                    {r.date.slice(5)}
                  </span>
                  <span style={{ color: 'var(--os-ink-muted)' }}>{r.win || r.next}</span>
                </div>
              ))}
              {wr.pinnedNotes.slice(0, 2).map((n) => (
                <div key={n.id} className="px-2.5 py-1.5 well truncate">
                  <span className="os-mono mr-1.5" style={{ color: 'var(--os-ink-dim)' }}>
                    PIN
                  </span>
                  <span>{n.title}</span>
                </div>
              ))}
            </div>
          )}
        </ObsidianTile>
      </div>

      {/* ROW 2: 6 cols Phone vs Deep Work + 6 cols Strength 1RM */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <ObsidianTile className="p-4 lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                Phone Screen Time vs. Deep Work (hrs)
              </div>
              <div className="flex items-center gap-3 mt-1 text-xs os-mono">
                <span className="flex items-center gap-1.5" style={{ color: 'var(--os-ink-muted)' }}>
                  <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: '#52525B' }} />
                  Phone
                </span>
                <span className="flex items-center gap-1.5" style={{ color: 'var(--os-shine-bright)' }}>
                  <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: '#8CC2FF' }} />
                  Deep Work
                </span>
              </div>
            </div>
            <span className="os-mono text-xs px-2 py-0.5 rounded-full well capitalize" style={{ color: 'var(--os-ink-dim)' }}>
              {data.phoneVsFocus.source}
            </span>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.phoneVsFocus.series} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke="#6E6E77" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#6E6E77" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="phoneHours" name="Phone (hrs)" fill="#52525B" radius={[3, 3, 0, 0]} />
                <Bar dataKey="deepWorkHours" name="Deep Work (hrs)" fill="#8CC2FF" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ObsidianTile>

        {/* Strength Progression (Est. 1RM Epley) */}
        <ObsidianTile className="p-4 lg:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                Strength Progression · Est. 1RM (Epley)
              </div>
              <div className="os-display os-mono text-lg mt-0.5">
                {data.strength.series.length > 0
                  ? `${data.strength.series[data.strength.series.length - 1]!.est1RmKg} kg`
                  : 'No logged sets'}
              </div>
            </div>

            <select
              value={exerciseId || data.strength.selectedExerciseId || ''}
              onChange={(e) => setExerciseId(e.target.value)}
              className="os-mono text-xs px-2.5 py-1.5 well cursor-pointer max-w-[200px]"
              style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
            >
              {data.strength.exercises.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} {e.hasData ? '●' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="h-52 w-full">
            {data.strength.series.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--os-ink-dim)' }}>
                Log working sets for this exercise to plot 1RM progression.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.strength.series} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={shortDate} stroke="#6E6E77" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis domain={['auto', 'auto']} stroke="#6E6E77" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Line
                    type="monotone"
                    dataKey="est1RmKg"
                    name="Est. 1RM (kg)"
                    stroke="#D6EAFF"
                    strokeWidth={2.2}
                    dot={(props) => {
                      const { cx, cy, payload } = props as { cx?: number; cy?: number; payload?: { isPr?: boolean } };
                      if (cx == null || cy == null) return <g />;
                      return (
                        <circle
                          key={`${cx}-${cy}`}
                          cx={cx}
                          cy={cy}
                          r={payload?.isPr ? 5 : 3}
                          fill={payload?.isPr ? '#8CC2FF' : '#F5F5F7'}
                          stroke="#030304"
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
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <ObsidianTile className="p-4 lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
                Bodyweight + 7-Day Rolling Avg
              </div>
              <div className="os-display os-mono text-lg mt-0.5">
                {(() => {
                  const last = [...data.bodyweight.series].reverse().find((p) => p.rollingAvg != null);
                  return last ? `${last.rollingAvg} kg` : '—';
                })()}
              </div>
            </div>
            <span className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
              7D smoothed
            </span>
          </div>

          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.bodyweight.series} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDate} stroke="#6E6E77" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis domain={['dataMin - 1', 'dataMax + 1']} stroke="#6E6E77" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Line type="monotone" dataKey="value" name="Daily (kg)" stroke="#6E6E77" strokeWidth={1} dot={{ r: 2.5, fill: '#A1A1AA' }} connectNulls />
                <Line type="monotone" dataKey="rollingAvg" name="7D Avg (kg)" stroke="#8CC2FF" strokeWidth={2.4} dot={false} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </ObsidianTile>

        {/* Habit Consistency Heatmap + Per-Habit 7D/30D % */}
        <ObsidianTile className="p-4 lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ color: 'var(--os-ink-muted)' }}>
              Habit Consistency Heatmap ({range.toUpperCase()})
            </span>
            <span className="os-mono text-xs" style={{ color: 'var(--os-ink-dim)' }}>
              Less ░░▓▓ More
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {data.habits.heatmap.map((cell) => (
              <div
                key={cell.date}
                title={`${cell.date}: ${cell.completed}/${cell.total} (${cell.pct}%)`}
                className="w-5 h-5 rounded-sm transition-transform hover:scale-110"
                style={{
                  background: cell.level === 0 ? 'var(--os-inset-bg)' : '#D6EAFF',
                  opacity:
                    cell.level === 0
                      ? 1
                      : cell.level === 1
                        ? 0.22
                        : cell.level === 2
                          ? 0.45
                          : cell.level === 3
                            ? 0.72
                            : 0.96,
                  border: '1px solid var(--os-border)',
                }}
              />
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 text-xs" style={{ borderTop: '1px solid var(--os-border)' }}>
            {data.habits.breakdown.map((h) => (
              <div key={h.id} className="flex items-center justify-between px-2.5 py-1.5 well">
                <span className="truncate pr-2">{h.name}</span>
                <span className="os-mono shrink-0" style={{ color: 'var(--os-ink-muted)' }}>
                  7d <strong style={{ color: 'var(--os-ink)' }}>{h.pct7d}%</strong> · 30d {h.pct30d}%
                </span>
              </div>
            ))}
          </div>
        </ObsidianTile>
      </div>
    </div>
  );
}
