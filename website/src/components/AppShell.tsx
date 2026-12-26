import type { ReactNode } from 'react';
import {
  BarChart3,
  BookOpen,
  CheckSquare,
  Command,
  Dumbbell,
  LayoutGrid,
  LogOut,
  Moon,
  Plus,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { useTheme } from '@/app/ThemeProvider';

export type NavTab = 'today' | 'tasks' | 'workout' | 'library' | 'insights' | 'coach' | 'settings';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onPrefetchTab?: (tab: NavTab) => void;
  onOpenCommand: () => void;
  authMode?: string;
  driver?: string;
  userEmail?: string | null;
  onSignOut?: () => void;
  isOnline?: boolean;
  pendingSyncCount?: number;
  isSyncing?: boolean;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: typeof LayoutGrid }> = [
  { id: 'today', label: 'Today', shortLabel: 'Today', icon: LayoutGrid },
  { id: 'tasks', label: 'Tasks', shortLabel: 'Tasks', icon: CheckSquare },
  { id: 'workout', label: 'Workout', shortLabel: 'Gym', icon: Dumbbell },
  { id: 'library', label: 'Library & Vault', shortLabel: 'Vault', icon: BookOpen },
  { id: 'insights', label: 'Insights', shortLabel: 'Stats', icon: BarChart3 },
  { id: 'coach', label: 'Gemini Coach', shortLabel: 'Coach', icon: Sparkles },
];

export function AppShell({
  activeTab,
  onSelectTab,
  onPrefetchTab,
  onOpenCommand,
  authMode,
  driver,
  userEmail,
  onSignOut,
  isOnline = true,
  pendingSyncCount = 0,
  isSyncing = false,
  children,
}: AppShellProps) {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="black-metal-canvas min-h-screen flex flex-col md:flex-row relative">
      <div className="skylight-caustic" />

      {/* Desktop Left Sidebar */}
      <aside
        style={{
          background: 'var(--os-sidebar)',
          borderRight: '1px solid var(--os-border)',
          boxShadow: 'var(--os-sidebar-shadow)',
        }}
        className="hidden md:flex md:w-60 shrink-0 flex-col justify-between px-3.5 py-4 sticky top-0 h-screen z-20"
      >
        <div>
          {/* Brand + Quick Command */}
          <div className="flex items-center justify-between px-2 py-1 mb-6">
            <button
              type="button"
              onClick={() => onSelectTab('today')}
              className="os-snap flex items-center gap-2.5 cursor-pointer group"
            >
              <span
                className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                style={{
                  background: 'var(--os-tile-raised)',
                  border: '1px solid var(--os-border-strong)',
                  boxShadow: 'var(--os-item-shadow)',
                }}
              >
                <span
                  className="w-1.5 h-3 rounded-[2px] block"
                  style={{ background: 'var(--os-signal)' }}
                />
              </span>
              <span className="os-display text-[15px] tracking-tight" style={{ color: 'var(--os-ink)' }}>
                Daily OS
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenCommand}
              title="Command Palette (Ctrl/Cmd + K)"
              className="os-snap os-mono text-[11px] px-2 py-1 well well-interactive cursor-pointer flex items-center gap-1"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <Command className="w-3 h-3" />
              <span>K</span>
            </button>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1 text-[13.5px]">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  onMouseEnter={() => onPrefetchTab?.(item.id)}
                  onFocus={() => onPrefetchTab?.(item.id)}
                  className={cn(
                    'os-snap relative w-full flex items-center gap-3 px-3 py-2.5 rounded-[10px] text-left cursor-pointer',
                    active ? 'shadow-item' : 'hover:bg-white/[0.03]',
                  )}
                  style={{
                    background: active ? 'var(--os-inset-active)' : undefined,
                    border: active ? '1px solid var(--os-border)' : '1px solid transparent',
                    color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    fontWeight: active ? 500 : 400,
                  }}
                >
                  {active && (
                    <span
                      className="absolute left-0 top-1/2 -translate-y-1/2 w-[2.5px] h-4 rounded-r-full"
                      style={{
                        background: 'var(--os-signal)',
                        boxShadow: '0 0 8px rgba(255,255,255,0.35)',
                      }}
                    />
                  )}
                  <Icon
                    className="w-4 h-4 shrink-0"
                    strokeWidth={active ? 1.9 : 1.55}
                    style={{ color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)' }}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer Controls & Sync Telemetry */}
        <div className="space-y-3 pt-4" style={{ borderTop: '1px solid var(--os-border-subtle)' }}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="os-snap flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs well well-interactive cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('settings')}
              onMouseEnter={() => onPrefetchTab?.('settings')}
              onFocus={() => onPrefetchTab?.('settings')}
              className="os-snap px-3 py-2 text-xs well well-interactive cursor-pointer"
              style={{
                color: activeTab === 'settings' ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                borderColor: activeTab === 'settings' ? 'var(--os-border-strong)' : undefined,
              }}
              aria-label="Settings"
              title="Settings"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="os-snap px-3 py-2 text-xs well well-interactive cursor-pointer"
                style={{ color: 'var(--os-ink-muted)' }}
                aria-label="Sign out"
                title={userEmail ? `Sign out (${userEmail})` : 'Sign out'}
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div
            className="flex items-center justify-between px-1.5 text-[11px]"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <span className="flex items-center gap-2 truncate">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${isSyncing ? 'animate-pulse' : ''}`}
                style={{
                  background: !isOnline ? 'var(--os-ink-dim)' : 'var(--os-signal)',
                  opacity: isOnline ? 0.85 : 0.45,
                }}
              />
              {!isOnline
                ? `Offline${pendingSyncCount > 0 ? ` · ${pendingSyncCount}` : ''}`
                : isSyncing
                  ? 'Syncing...'
                  : pendingSyncCount > 0
                    ? `${pendingSyncCount} queued`
                    : authMode === 'dev-bypass'
                      ? 'Local · PWA'
                      : 'Synced · PWA'}
            </span>
            <span className="os-mono uppercase text-[10px]" style={{ color: 'var(--os-ink-dim)' }}>
              {driver || 'pglite'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 relative z-10 pb-32 md:pb-8">{children}</main>

      {/* Mobile Floating Quick Capture Button (Cmd+K parity, hidden on Coach to keep composer clear) */}
      {activeTab !== 'coach' && (
        <button
          type="button"
          onClick={onOpenCommand}
          aria-label="Quick capture"
          className="md:hidden os-snap chrome-btn fixed right-4 bottom-20 z-30 w-12 h-12 rounded-full flex items-center justify-center cursor-pointer"
        >
          <Plus className="w-5 h-5" strokeWidth={2.2} />
        </button>
      )}

      {/* Mobile 6-Item Bottom Tab Bar */}
      <nav
        style={{
          background: 'var(--os-sidebar)',
          borderTop: '1px solid var(--os-border)',
          boxShadow: '0 -12px 32px rgba(0, 0, 0, 0.72)',
        }}
        className="md:hidden fixed bottom-0 inset-x-0 z-30 px-1.5 py-2 grid grid-cols-6 gap-1 text-[10.5px]"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              onTouchStart={() => onPrefetchTab?.(item.id)}
              className="os-snap flex flex-col items-center gap-1 py-1.5 rounded-lg cursor-pointer"
              style={{
                background: active ? 'var(--os-inset-active)' : 'transparent',
                color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                fontWeight: active ? 500 : 400,
              }}
            >
              <Icon className="w-4 h-4" strokeWidth={active ? 1.9 : 1.55} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
