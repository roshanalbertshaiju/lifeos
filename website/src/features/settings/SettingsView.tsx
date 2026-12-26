import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { api } from '@/lib/api';
import { ObsidianTile } from '@/components/ObsidianTile';
import { useTheme } from '@/app/ThemeProvider';

export function SettingsView() {
  const queryClient = useQueryClient();
  const { theme, setTheme } = useTheme();
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: api.getSettings,
  });

  const updateMutation = useMutation({
    mutationFn: api.updateSettings,
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: ['settings'] });
      const prev = queryClient.getQueryData<{
        settings: Record<string, unknown>;
        authMode: string;
        userEmail: string | null;
      }>(['settings']);
      if (prev) {
        queryClient.setQueryData(['settings'], {
          ...prev,
          settings: { ...prev.settings, ...patch },
        });
      }
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['settings'], ctx.prev);
    },
    onSuccess: (res) => {
      queryClient.setQueryData(['settings'], (cur: Record<string, unknown> | undefined) =>
        cur ? { ...cur, settings: res.settings } : cur,
      );
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });

  const s = settingsQuery.data?.settings;

  return (
    <div className="p-4 sm:p-6 lg:p-7 max-w-3xl mx-auto space-y-5">
      <div>
        <p className="os-mono text-[11px] uppercase tracking-[0.09em]" style={{ color: 'var(--os-ink-dim)' }}>
          System Configuration
        </p>
        <h1 className="os-display text-xl mt-0.5" style={{ color: 'var(--os-ink)' }}>
          Settings
        </h1>
      </div>

      {s && (
        <ObsidianTile className="p-5 sm:p-6 space-y-5 text-xs">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="font-medium text-[14px]" style={{ color: 'var(--os-ink)' }}>
                Day Reset Hour
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>
                Logical midnight cutoff so late-night habits &amp; shutdowns stay on Today.
              </div>
            </div>
            <select
              value={s.dayResetHour}
              onChange={(e) => updateMutation.mutate({ dayResetHour: Number(e.target.value) })}
              className="os-mono px-3 py-1.5 well well-interactive focus:outline-none cursor-pointer"
              style={{ background: 'var(--os-well-bg)', color: 'var(--os-ink)' }}
            >
              {[0, 1, 2, 3, 4, 5, 6].map((hr) => (
                <option key={hr} value={hr}>
                  {hr === 0 ? '12:00 AM' : `${hr}:00 AM`}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-4 pt-4" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
            <div className="space-y-0.5">
              <div className="font-medium text-[14px]" style={{ color: 'var(--os-ink)' }}>
                Appearance
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>
                Monochrome Obsidian (default) or Architectural Stone light mode.
              </div>
            </div>
            <div className="inline-flex p-0.5 well gap-0.5">
              {(['dark', 'light'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setTheme(mode);
                    updateMutation.mutate({ theme: mode });
                  }}
                  className={`os-snap px-3 py-1 rounded-[7px] capitalize cursor-pointer ${
                    theme === mode ? 'shadow-item font-medium' : ''
                  }`}
                  style={{
                    background: theme === mode ? 'var(--os-inset-active)' : 'transparent',
                    color: theme === mode ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    border: theme === mode ? '1px solid var(--os-border-strong)' : '1px solid transparent',
                  }}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-4" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
            <div className="space-y-0.5">
              <div className="font-medium text-[14px]" style={{ color: 'var(--os-ink)' }}>
                Weight Unit
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>Used for bodyweight &amp; gym tracking.</div>
            </div>
            <div className="inline-flex p-0.5 well os-mono gap-0.5">
              {(['kg', 'lb'] as const).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => updateMutation.mutate({ weightUnit: unit })}
                  className={`os-snap px-3 py-1 rounded-[7px] cursor-pointer ${
                    s.weightUnit === unit ? 'shadow-item font-medium' : ''
                  }`}
                  style={{
                    background: s.weightUnit === unit ? 'var(--os-inset-active)' : 'transparent',
                    color: s.weightUnit === unit ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    border: s.weightUnit === unit ? '1px solid var(--os-border-strong)' : '1px solid transparent',
                  }}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-4" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
            <div className="space-y-0.5">
              <div className="font-medium text-[14px]" style={{ color: 'var(--os-ink)' }}>
                Daily Water Target (ml)
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>Hydration goal tracked on Today &amp; Insights.</div>
            </div>
            <div className="flex items-center gap-1.5">
              {[2000, 2500, 3000, 3500].map((ml) => {
                const active = (s.waterTargetMl ?? 2500) === ml;
                return (
                  <button
                    key={ml}
                    type="button"
                    onClick={() => updateMutation.mutate({ waterTargetMl: ml })}
                    className={`os-snap os-mono px-2.5 py-1 rounded-[7px] cursor-pointer ${
                      active ? 'shadow-item font-medium' : 'well well-interactive'
                    }`}
                    style={{
                      background: active ? 'var(--os-inset-active)' : undefined,
                      color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                      borderColor: active ? 'var(--os-border-strong)' : undefined,
                    }}
                  >
                    {ml / 1000}L
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-4" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
            <div className="space-y-0.5">
              <div className="font-medium text-[14px]" style={{ color: 'var(--os-ink)' }}>
                Pomodoro Default (mins)
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>Default countdown for Focus Timer sessions.</div>
            </div>
            <input
              type="number"
              min={5}
              max={120}
              defaultValue={s.pomodoroMins}
              onBlur={(e) => {
                const v = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(v) && v >= 5 && v <= 120) {
                  updateMutation.mutate({ pomodoroMins: v });
                }
              }}
              className="os-mono w-20 px-3 py-1.5 well well-interactive bg-transparent text-right focus:outline-none"
              style={{ color: 'var(--os-ink)' }}
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-4" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
            <div className="space-y-0.5">
              <div className="font-medium text-[14px]" style={{ color: 'var(--os-ink)' }}>
                Phase 2 Telemetry Preference
              </div>
              <div style={{ color: 'var(--os-ink-muted)' }}>
                Prefer automated OS screen-time telemetry over manual entries once connected.
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                updateMutation.mutate({
                  preferTelemetryOverManual: !s.preferTelemetryOverManual,
                })
              }
              className={`os-snap px-3 py-1.5 rounded-[8px] os-mono cursor-pointer shrink-0 ${
                s.preferTelemetryOverManual ? 'shadow-item font-medium' : 'well well-interactive'
              }`}
              style={{
                background: s.preferTelemetryOverManual ? 'var(--os-inset-active)' : undefined,
                color: s.preferTelemetryOverManual ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                borderColor: s.preferTelemetryOverManual ? 'var(--os-border-strong)' : undefined,
              }}
            >
              {s.preferTelemetryOverManual ? 'Enabled' : 'Manual Only'}
            </button>
          </div>
        </ObsidianTile>
      )}

      {/* One-Click Data Portability Export */}
      <ObsidianTile variant="raised" className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="space-y-1 max-w-md">
          <div className="font-medium text-[14px]" style={{ color: 'var(--os-ink)' }}>
            Data Portability — Export All Data
          </div>
          <div style={{ color: 'var(--os-ink-muted)' }}>
            Downloads a complete <span className="os-mono">.zip</span> archive with normalized{' '}
            <span className="os-mono">data.json</span> plus portable Markdown folders for Scratchpads, Projects, Library, and Idea Vault.
          </div>
          {exportMsg && (
            <div className="os-mono pt-1" style={{ color: 'var(--os-ink-secondary)' }}>
              {exportMsg}
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={async () => {
            setExporting(true);
            setExportMsg(null);
            try {
              await api.downloadExportArchive();
              setExportMsg('Export archive downloaded.');
            } catch (err) {
              setExportMsg(err instanceof Error ? err.message : 'Export failed');
            } finally {
              setExporting(false);
            }
          }}
          className="os-snap chrome-btn px-4 py-2 rounded-[10px] font-semibold cursor-pointer flex items-center gap-2 shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exporting ? 'Exporting...' : 'Export All Data (.zip)'}</span>
        </button>
      </ObsidianTile>
    </div>
  );
}
