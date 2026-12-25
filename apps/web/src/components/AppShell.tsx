import type { ReactNode } from 'react';
import {
  BarChart3,
  BookOpen,
  CheckSquare,
  Command,
  Dumbbell,
  LayoutGrid,
  Moon,
  Plus,
  Settings,
  Sun,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { useTheme } from '@/app/ThemeProvider';

export type NavTab = 'today' | 'tasks' | 'workout' | 'library' | 'insights' | 'settings';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenCommand: () => void;
  authMode?: string;
  driver?: string;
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
];

export function AppShell({
  activeTab,
  onSelectTab,
  onOpenCommand,
  authMode,
  driver,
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
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          borderRight: '1px solid var(--os-border)',
        }}
        className="hidden md:flex md:w-56 shrink-0 flex-col justify-between p-3.5 sticky top-0 h-screen z-20"
      >
        <div>
          <div className="flex items-center justify-between px-2 py-1.5 mb-5">
            <button
              onClick={() => onSelectTab('today')}
              className="flex items-center gap-2.5 cursor-pointer"
            >
              <span className="w-3 h-3 rounded-sm inline-block chrome-btn" />
              <span className="os-display text-sm tracking-tight">Daily OS</span>
            </button>
            <button
              onClick={onOpenCommand}
              title="Command Palette (Ctrl/Cmd + K)"
              className="os-snap os-mono text-xs px-1.5 py-0.5 well cursor-pointer flex items-center gap-1"
              style={{ color: 'var(--os-ink-muted)' }}
            >
              <Command className="w-3 h-3" />K
            </button>
          </div>

          <nav className="space-y-1 text-xs">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={cn(
                    'os-snap w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left cursor-pointer',
                  )}
                  style={{
                    background: active ? 'var(--os-inset-active)' : 'transparent',
                    border: active ? '1px solid var(--os-border-strong)' : '1px solid transparent',
                    color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={1.6} />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'today' && active && (
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{
                        background: 'var(--os-shine)',
                        boxShadow: '0 0 8px var(--os-shine)',
                      }}
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-3" style={{ borderTop: '1px solid var(--os-border)' }}>
          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleTheme}
              className="os-snap flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs well cursor-pointer"
              style={{ color: 'var(--os-ink-muted)' }}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <button
              onClick={() => onSelectTab('settings')}
              className="os-snap px-2.5 py-1.5 text-xs well cursor-pointer"
              style={{
                color: activeTab === 'settings' ? 'var(--os-ink)' : 'var(--os-ink-muted)',
                borderColor: activeTab === 'settings' ? 'var(--os-shine-rim)' : 'var(--os-border)',
              }}
              aria-label="Settings"
              title="Settings"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
          <div
            className="flex items-center justify-between px-2 text-xs"
            style={{ color: 'var(--os-ink-muted)' }}
          >
            <span className="flex items-center gap-1.5 truncate">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${isSyncing ? 'animate-pulse' : ''}`}
                style={{
                  background: !isOnline ? 'var(--os-ink-dim)' : 'var(--os-shine)',
                  boxShadow: isOnline ? '0 0 8px var(--os-shine)' : 'none',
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
            <span className="os-mono uppercase" style={{ color: 'var(--os-ink-dim)' }}>
              {driver || 'pglite'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 relative z-10 pb-32 md:pb-6">{children}</main>

      {/* Mobile Floating Quick Capture Button (Cmd+K parity) */}
      <button
        onClick={onOpenCommand}
        aria-label="Quick capture"
        className="md:hidden os-snap chrome-btn fixed right-4 bottom-20 z-30 w-12 h-12 rounded-full flex items-center justify-center cursor-pointer"
      >
        <Plus className="w-5 h-5" strokeWidth={2.2} />
      </button>

      {/* Mobile 5-Item Bottom Tab Bar */}
      <nav
        style={{
          background: 'var(--os-sidebar)',
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          borderTop: '1px solid var(--os-border)',
        }}
        className="md:hidden fixed bottom-0 inset-x-0 z-30 px-2 py-2 grid grid-cols-5 gap-1 text-xs"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(item.id)}
              className="os-snap flex flex-col items-center gap-1 py-1.5 rounded-lg cursor-pointer"
              style={{
                background: active ? 'var(--os-inset-active)' : 'transparent',
                color: active ? 'var(--os-ink)' : 'var(--os-ink-muted)',
              }}
            >
              <Icon className="w-4 h-4" strokeWidth={1.7} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
