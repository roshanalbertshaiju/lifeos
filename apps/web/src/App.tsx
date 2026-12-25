import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getLogicalDate } from '@daily-os/shared';
import { api } from '@/lib/api';
import { AppShell, type NavTab } from '@/components/AppShell';
import { ObsidianTile } from '@/components/ObsidianTile';
import { TodayView } from '@/features/today/TodayView';
import { ShutdownModal } from '@/features/shutdown/ShutdownModal';
import { CommandPalette } from '@/features/command/CommandPalette';
import { SettingsView } from '@/features/settings/SettingsView';

function UpcomingMilestoneView({
  title,
  milestone,
  description,
}: {
  title: string;
  milestone: string;
  description: string;
}) {
  return (
    <div className="p-6 max-w-xl mx-auto mt-10">
      <ObsidianTile className="p-6 text-center space-y-2.5">
        <p className="os-mono text-xs uppercase tracking-wider" style={{ color: 'var(--os-shine-bright)' }}>
          {milestone}
        </p>
        <h2 className="os-display text-lg">{title}</h2>
        <p className="text-xs leading-relaxed" style={{ color: 'var(--os-ink-muted)' }}>
          {description}
        </p>
      </ObsidianTile>
    </div>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [currentDate, setCurrentDate] = useState(() => getLogicalDate(new Date(), 4));
  const [commandOpen, setCommandOpen] = useState(false);
  const [shutdownOpen, setShutdownOpen] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: api.getHealth,
    staleTime: 60_000,
  });

  const todayQuery = useQuery({
    queryKey: ['today', currentDate],
    queryFn: () => api.getToday(currentDate),
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenCommand={() => setCommandOpen(true)}
        authMode={healthQuery.data?.authMode}
        driver={healthQuery.data?.driver}
      >
        {activeTab === 'today' && (
          <TodayView
            date={currentDate}
            onChangeDate={setCurrentDate}
            onOpenShutdown={() => setShutdownOpen(true)}
          />
        )}
        {activeTab === 'tasks' && (
          <UpcomingMilestoneView
            title="Tasks & Projects"
            milestone="Milestone 2 · Next Up"
            description="Google Tasks-style split view with Inbox, Lists, Projects, drag-and-drop ordering, subtasks, recurrence rules, and Weekly/Monthly Targets."
          />
        )}
        {activeTab === 'workout' && (
          <UpcomingMilestoneView
            title="Workout Tracker"
            milestone="Milestone 3"
            description="Offline-safe mobile-first gym logger with templates, working-set ghost history, weighted_bw auto-bodyweight, auto-starting rest timer, and automatic PR detection."
          />
        )}
        {activeTab === 'library' && (
          <UpcomingMilestoneView
            title="Library & Idea Vault"
            milestone="Milestone 2 · Next Up"
            description="Books, webnovels, articles & media shelf with +1 progress steppers, alongside a tagged Idea & Link Vault with unified search across past Daily Scratchpads."
          />
        )}
        {activeTab === 'insights' && (
          <UpcomingMilestoneView
            title="Insights & Automated Weekly Review"
            milestone="Milestone 3"
            description="7D/30D/90D Recharts visualizations for Sleep Consistency, Phone vs. Deep Work, Habit Heatmap, Strength 1RM & Bodyweight 7D trends, plus Automated Weekly Review."
          />
        )}
        {activeTab === 'settings' && <SettingsView />}
      </AppShell>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        currentDate={currentDate}
        onNavigate={setActiveTab}
        onOpenShutdown={() => setShutdownOpen(true)}
      />

      <ShutdownModal
        open={shutdownOpen}
        onClose={() => setShutdownOpen(false)}
        todayData={todayQuery.data}
      />
    </>
  );
}
