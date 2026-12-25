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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['today'] });
    },
  });

  const s = settingsQuery.data?.settings;

  return (
    <div className="p-4 sm:p-6 max-w-3xl mx-auto space-y-4">
      <div>
        <p className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-ink-dim)' }}>
          System Configuration
        </p>
        <h1 className="os-display text-xl mt-0.5">Settings</h1>
      </div>

      {s && (
        <ObsidianTile className="p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-medium text-sm">Day Reset Hour</div>
              <div style={{ color: 'var(--os-ink-muted)' }}>
                Logical midnight cutoff so late-night habits & shutdowns stay on Today.
              </div>
            </div>
            <select
              value={s.dayResetHour}
              onChange={(e) => updateMutation.mutate({ dayResetHour: Number(e.target.value) })}
              className="os-mono px-3 py-1.5 well"
              style={{ background: 'var(--os-canvas)', color: 'var(--os-ink)' }}
            >
              {[0, 1, 2, 3, 4, 5, 6].map((hr) => (
                <option key={hr} value={hr}>
                  {hr === 0 ? '12:00 AM' : `${hr}:00 AM`}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-4 pt-3" style={{ borderTop: '1px solid var(--os-border)' }}>
            <div>
              <div className="font-medium text-sm">Appearance</div>
              <div style={{ color: 'var(--os-ink-muted)' }}>
                DLC Black Metal (default) or Raw Anodized Silver light mode.
              </div>
            </div>
            <div className="inline-flex p-0.5 well">
              {(['dark', 'light'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setTheme(mode);
                    updateMutation.mutate({ theme: mode });
                  }}
                  className={`os-snap px-3 py-1 rounded-md capitalize cursor-pointer ${
                    theme === mode ? 'chrome-btn font-semibold' : ''
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-3" style={{ borderTop: '1px solid var(--os-border)' }}>
            <div>
              <div className="font-medium text-sm">Weight Unit</div>
              <div style={{ color: 'var(--os-ink-muted)' }}>Used for bodyweight & gym tracking.</div>
            </div>
            <div className="inline-flex p-0.5 well os-mono">
              {(['kg', 'lb'] as const).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => updateMutation.mutate({ weightUnit: unit })}
                  className={`os-snap px-3 py-1 rounded-md cursor-pointer ${
                    s.weightUnit === unit ? 'chrome-btn font-semibold' : ''
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-3" style={{ borderTop: '1px solid var(--os-border)' }}>
            <div>
              <div className="font-medium text-sm">Pomodoro Default (mins)</div>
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
              className="os-mono w-20 px-3 py-1.5 well bg-transparent text-right"
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-3" style={{ borderTop: '1px solid var(--os-border)' }}>
            <div>
              <div className="font-medium text-sm">Phase 2 Telemetry Preference</div>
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
              className={`os-snap px-3 py-1 rounded-md os-mono cursor-pointer ${
                s.preferTelemetryOverManual ? 'chrome-btn font-semibold' : 'well'
              }`}
            >
              {s.preferTelemetryOverManual ? 'Enabled' : 'Manual Only'}
            </button>
          </div>
        </ObsidianTile>
      )}

      {/* One-Click Data Portability Export */}
      <ObsidianTile liveEdge className="p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="space-y-1">
          <div className="font-medium text-sm">Data Portability — Export All Data</div>
          <div style={{ color: 'var(--os-ink-muted)' }}>
            Downloads a complete <span className="os-mono">.zip</span> archive with normalized{' '}
            <span className="os-mono">data.json</span> plus portable Markdown folders for Scratchpads, Projects, Library, and Idea Vault.
          </div>
          {exportMsg && (
            <div className="os-mono pt-1" style={{ color: 'var(--os-shine-bright)' }}>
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
          className="os-snap chrome-btn px-4 py-2 rounded-lg font-semibold cursor-pointer flex items-center gap-2 shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exporting ? 'Exporting...' : 'Export All Data (.zip)'}</span>
        </button>
      </ObsidianTile>
    </div>
  );
}
