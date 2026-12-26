import { useEffect, type CSSProperties } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './lib/db';
import WorkoutPage from './pages/WorkoutPage';
import ExercisesPage from './pages/ExercisesPage';
import ExerciseDetailPage from './pages/ExerciseDetailPage';
import HistoryPage from './pages/HistoryPage';
import HistoryDetailPage from './pages/HistoryDetailPage';
import SettingsPage from './pages/SettingsPage';
import DiscoverPage from './pages/DiscoverPage';
import StatsPage from './pages/StatsPage';
import ReportPage from './pages/ReportPage';
import SeasonPage from './pages/SeasonPage';
import OnPrepPage from './pages/OnPrepPage';
import ReversePage from './pages/ReversePage';
import OffSeasonPage from './pages/OffSeasonPage';
import { Icon } from './components/Icon';
import { applyTheme, normalizeTheme, useSettings } from './lib/settings';

const TABS = [
  ['/', 'dumbbell', 'Today'],
  ['/history', 'calendar', 'My Plans'],
  ['/stats', 'chart', 'Stats'],
  ['/settings', 'settings', 'Settings'],
] as const;

const isSettingsRoute = (path: string) => path.startsWith('/season') || path.startsWith('/exercises');

// Same matching as NavLink: exact for "/", otherwise the path or any sub-path.
const tabIndex = (path: string) => {
  const tabPath = isSettingsRoute(path) ? '/settings' : path;
  return TABS.findIndex(([to]) => (to === '/' ? tabPath === '/' : tabPath === to || tabPath.startsWith(to + '/')));
};

export default function App() {
  const active = useLiveQuery(() => db.workouts.filter((w) => w.endedAt == null).count(), []);
  const location = useLocation();
  const tab = tabIndex(location.pathname);
  const { haptics } = useSettings();
  const themeSetting = useLiveQuery(async () => ({ value: (await db.settings.get('theme'))?.value }), []);
  useEffect(() => {
    document.documentElement.dataset.haptics = haptics ? 'on' : 'off';
  }, [haptics]);
  // Wait for settings to load so the saved theme isn't briefly replaced by the default.
  useEffect(() => {
    if (!themeSetting) return;
    applyTheme(normalizeTheme(themeSetting.value));
  }, [themeSetting]);
  return (
    <div className="app">
      <main className="main">
        <div key={location.pathname} className="route">
          <Routes location={location}>
            <Route path="/" element={<WorkoutPage />} />
            <Route path="/exercises" element={<ExercisesPage />} />
            <Route path="/exercises/:id" element={<ExerciseDetailPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/history/:id" element={<HistoryDetailPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/report" element={<ReportPage />} />
            <Route path="/season" element={<SeasonPage />} />
            <Route path="/season/on-prep" element={<OnPrepPage />} />
            <Route path="/season/reverse" element={<ReversePage />} />
            <Route path="/season/off-season" element={<OffSeasonPage />} />
          </Routes>
        </div>
      </main>
      <nav className="tabbar" style={{ '--tab': tab, '--tab-count': TABS.length } as CSSProperties}>
        {tab >= 0 && <i className="tab-pill" aria-hidden />}
        {TABS.map(([to, icon, label]) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              isActive || (to === '/settings' && isSettingsRoute(location.pathname)) ? 'active' : undefined
            }
          >
            <Icon name={icon} />
            <span>{label}</span>
            {to === '/' && !!active && <i className="dot" />}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
