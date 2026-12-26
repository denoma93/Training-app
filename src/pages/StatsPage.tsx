import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import {
  exerciseTrends,
  prTimeline,
  startOfWeek,
  type TrendStatus,
} from '../lib/analytics';
import { repMax, PR_LABEL } from '../lib/progression';
import { fmtNum, formatDate } from '../lib/format';
import { useSettings } from '../lib/settings';
import { Icon } from '../components/Icon';
import { weeklyReport } from '../lib/report';
import { variantLabel } from '../lib/variations';
import { Seg } from '../components/Seg';
import { ProgressChart } from '../components/ProgressChart';
import { MeasurementProgression } from '../components/MeasurementProgression';
import { exerciseProgression, type ExerciseProgressMetric } from '../lib/stats';
import {
  getDailyChecklistEntriesBetween,
  localDayKey,
  recentLocalDayKeys,
  stepsForStats,
  weeklyMorningWeightAverages,
} from '../lib/dailyChecklist';

const DAY = 86400000;
const STATUS: Record<TrendStatus, { label: string; cls: string }> = {
  progressing: { label: '↑ Progressing', cls: 'good' },
  steady: { label: '→ Steady', cls: '' },
  stalled: { label: '⏸ Stalled', cls: 'warn' },
  declining: { label: '↓ Declining', cls: 'bad' },
  new: { label: 'New', cls: '' },
};

export default function StatsPage() {
  const { unit } = useSettings();
  const [progressExerciseId, setProgressExerciseId] = useState('');
  const [progressMetric, setProgressMetric] = useState<ExerciseProgressMetric>('e1rm');
  const [today, setToday] = useState(localDayKey);
  const days = recentLocalDayKeys(7, new Date(`${today}T12:00:00`));
  const allDailyEntries = useLiveQuery(
    () => getDailyChecklistEntriesBetween('0000-01-01', today),
    [today],
  );
  const dailyEntries = allDailyEntries?.filter((entry) => entry.date >= days[0] && entry.date <= days[days.length - 1]);
  const data = useLiveQuery(async () => {
    const [workouts, sets, exercises] = await Promise.all([db.workouts.toArray(), db.sets.toArray(), db.exercises.toArray()]);
    return { workouts, sets, exercises };
  }, []);
  useEffect(() => {
    const refreshDay = () => setToday(localDayKey());
    const timer = window.setInterval(refreshDay, 30_000);
    window.addEventListener('focus', refreshDay);
    document.addEventListener('visibilitychange', refreshDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshDay);
      document.removeEventListener('visibilitychange', refreshDay);
    };
  }, []);
  if (!data) return null;

  const now = Date.now();
  const latestExerciseDate = new Map<string, number>();
  for (const set of data.sets) {
    if (!set.done || set.warmup || set.weight == null || set.reps == null) continue;
    latestExerciseDate.set(set.exerciseId, Math.max(latestExerciseDate.get(set.exerciseId) ?? 0, set.performedAt));
  }
  const sortedExercises = [...data.exercises].sort(
    (a, b) => (latestExerciseDate.get(b.id) ?? 0) - (latestExerciseDate.get(a.id) ?? 0) || a.name.localeCompare(b.name),
  );
  const selectedExercise = sortedExercises.find((exercise) => exercise.id === progressExerciseId) ?? sortedExercises[0];
  const progressionPoints = selectedExercise ? exerciseProgression(data, selectedExercise.id, progressMetric) : [];
  const weights = (dailyEntries ?? []).flatMap((entry) => entry.morningWeight == null ? [] : [entry.morningWeight]);
  const steps = (dailyEntries ?? []).flatMap((entry) => {
    const value = stepsForStats(entry);
    return value == null ? [] : [value];
  });
  const averageWeight = average(weights);
  const averageSteps = average(steps);
  const weeklyWeights = weeklyMorningWeightAverages(allDailyEntries ?? []);
  const weightProgressPoints = weeklyWeights.map((week) => ({
    t: new Date(`${week.weekStart}T12:00:00`).getTime(),
    v: week.average,
    label: `${week.days}-day weekly average`,
  }));
  const trends = exerciseTrends(data, now);
  const prs = prTimeline(data).filter((p) => p.date >= now - 30 * DAY);
  const reportWeekStart = startOfWeek(now);
  const report = weeklyReport(data, reportWeekStart);

  return (
    <div className="page">
      <h1>Stats</h1>

      <Link to={`/report?w=${reportWeekStart}`} className="card report-banner">
        <span className="report-icon">
          <Icon name="chart" size={22} />
        </span>
        <span>
          <strong>Weekly report</strong>
          <span className="muted small">
            {new Date(reportWeekStart).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} week ·{' '}
            {report ? 'In progress' : 'Add your weekly check-in'}
          </span>
        </span>
        <Icon name="chevronRight" />
      </Link>

      <section>
        <h2 className="section-title flush">Daily averages · rolling 7 days</h2>
        <p className="muted small stats-range-note">Including today. Average uses days with a value recorded.</p>
        <div className="stats-rolling-averages">
          <div className="card stats-average-card">
            <span className="muted small">Morning weight</span>
            <strong className="stats-average-value">
              {dailyEntries === undefined ? 'Loading…' : averageWeight == null ? '—' : `${fmtNum(Math.round(averageWeight * 10) / 10)} ${unit}`}
            </strong>
            <span className="muted small">{weights.length} of 7 days logged</span>
          </div>
          <div className="card stats-average-card">
            <span className="muted small">Steps</span>
            <strong className="stats-average-value">
              {dailyEntries === undefined ? 'Loading…' : averageSteps == null ? '—' : Math.round(averageSteps).toLocaleString()}
            </strong>
            <span className="muted small">{steps.length} of 7 days logged</span>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="section-title flush">Gym progression</h2>
          <Seg className="mini">
            {([
              ['weight', 'Top weight'],
              ['volume', 'Volume'],
              ['e1rm', 'Est. 1RM'],
            ] as const).map(([key, label]) => (
              <button key={key} className={progressMetric === key ? 'on' : ''} onClick={() => setProgressMetric(key)}>
                {label}
              </button>
            ))}
          </Seg>
        </div>
        <label className="stats-exercise-filter">
          Filter by exercise
          <select
            aria-label="Filter progression by exercise"
            value={selectedExercise?.id ?? ''}
            onChange={(event) => setProgressExerciseId(event.target.value)}
          >
            {!selectedExercise && <option value="">No exercises</option>}
            {sortedExercises.map((exercise) => (
              <option key={exercise.id} value={exercise.id}>{exercise.name}</option>
            ))}
          </select>
        </label>
        {selectedExercise ? (
          <ProgressChart
            points={progressionPoints}
            unit={progressMetric === 'volume' ? `${unit} × reps` : unit}
          />
        ) : (
          <p className="muted small">Add exercises and log completed workouts to see progression.</p>
        )}
      </section>

      <section className="card">
        <h2 className="section-title flush">Weight progression</h2>
        <p className="muted small stats-range-note">Weekly averages of recorded morning weights.</p>
        <ProgressChart
          points={weightProgressPoints}
          unit={unit}
          emptyMessage="Log morning weight in Today during at least two different weeks to see progression."
        />
      </section>

      <MeasurementProgression />

      <details className="card stats-drilldown">
        <summary>
          <strong>Strength · estimated maxes</strong>
          <span className="muted small">{trends.length} lifts</span>
        </summary>
        <div className="stats-drilldown-content">
          <p className="muted small">Estimated one-rep max from your best set (Epley formula).</p>
          {trends.length > 0 ? (
            <ul className="list trends">
              {trends.slice(0, 12).map((t) => (
                <li key={`${t.exercise.id}|${t.variantKey}`}>
                  <Link
                    to={`/exercises/${t.exercise.id}${t.variantKey ? `?v=${encodeURIComponent(t.variantKey)}` : ''}`}
                    className="row"
                  >
                    <div className="row-main">
                      <div className="row-title">
                        {t.exercise.name}
                        {t.variantKey && <span className="var-tag inline">{variantLabel(t.variant)}</span>}
                      </div>
                      <div className="row-sub">
                        5RM ~{Math.round(repMax(t.currentE1rm, 5))} · 10RM ~{Math.round(repMax(t.currentE1rm, 10))} {unit}
                      </div>
                    </div>
                    <div className="row-meta">
                      <div>
                        <strong>{Math.round(t.bestE1rm)}</strong> {unit}
                      </div>
                      <div className="small">
                        <span className={`status ${STATUS[t.status].cls}`}>{STATUS[t.status].label}</span>
                        {t.change30 != null && (
                          <span className={Math.round(t.change30) > 0 ? 'pos' : Math.round(t.change30) < 0 ? 'neg' : 'muted'}>
                            {' '}
                            {Math.round(t.change30) > 0 ? '+' : ''}
                            {t.change30.toFixed(0)}%
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Log completed workouts to see strength progression.</p>
          )}
        </div>
      </details>

      <details className="card stats-drilldown">
        <summary>
          <strong>PRs · last 30 days</strong>
          <span className="muted small">{prs.length}</span>
        </summary>
        <div className="stats-drilldown-content">
          {prs.length > 0 ? (
            <ul className="list">
              {prs.slice(0, 15).map((p) => (
                <li key={p.set.id} className="pr-row">
                  <div className="row-main">
                    <div className="row-title">{p.label}</div>
                    <div className="row-sub">{p.kinds.map((k) => PR_LABEL[k]).join(' · ')}</div>
                  </div>
                  <div className="row-meta">
                    <div>
                      <strong>{fmtNum(p.set.weight)}</strong> {unit} × {fmtNum(p.set.reps)}
                    </div>
                    <div className="muted small">{formatDate(p.date)}</div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No PRs in the last 30 days.</p>
          )}
        </div>
      </details>
    </div>
  );
}

function average(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

