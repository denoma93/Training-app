import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { startOfWeek } from '../lib/analytics';
import { weeklyReport, type WeeklyReport } from '../lib/report';
import { fmtNum, formatDate } from '../lib/format';
import { PR_LABEL } from '../lib/progression';
import { setSetting, useSettings } from '../lib/settings';
import { useAllData } from '../lib/useData';
import { Icon } from '../components/Icon';
import { CoachMeasurements } from '../components/CoachMeasurements';
import { getCompletedCardioPlanMinutesBetween, localDayKey } from '../lib/dailyChecklist';
import { getSeasonState } from '../lib/seasonStorage';
import { prepReportProgress } from '../lib/seasons';

const DAY = 86400000;
const range = (ws: number, we: number) =>
  `${new Date(ws).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} – ${new Date(we - DAY).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}`;

export default function ReportPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { unit, reportSeen, coachChanges } = useSettings();
  const [coachDraft, setCoachDraft] = useState('');
  const [savingCoachChanges, setSavingCoachChanges] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [today, setToday] = useState(localDayKey);
  const data = useAllData();
  const seasonState = useLiveQuery(getSeasonState, []);
  const w = params.get('w');
  const report = data ? weeklyReport(data, w ? Number(w) : Date.now()) : undefined;
  const coachWeekKey = report ? String(report.weekStart) : '';
  const savedCoachChanges = coachChanges[coachWeekKey] ?? '';

  useEffect(() => {
    if (report && report.weekStart > (reportSeen ?? 0)) setSetting('reportSeen', report.weekStart);
  }, [report?.weekStart]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setCoachDraft(savedCoachChanges);
    setSaveError('');
  }, [coachWeekKey, savedCoachChanges]);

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
  const weekStart = report?.weekStart ?? (w ? Number(w) : startOfWeek(Date.now()));
  const activeSeason = seasonState?.profiles.find((profile) => profile.id === seasonState.activeSeasonId);
  const prepReport = activeSeason ? prepReportProgress(activeSeason, today) : null;
  const go = (delta: number) => setParams({ w: String(startOfWeek(weekStart + delta * 7 * DAY + DAY)) });
  const isCurrent = weekStart >= startOfWeek(Date.now());

  async function saveCoachNotes() {
    if (!report || savingCoachChanges) return;
    setSavingCoachChanges(true);
    setSaveError('');
    const updated = { ...coachChanges };
    if (coachDraft.trim()) updated[coachWeekKey] = coachDraft;
    else delete updated[coachWeekKey];
    try {
      await setSetting('coachChanges', updated);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingCoachChanges(false);
    }
  }

  return (
    <div className="page">
      <button className="back" onClick={() => navigate(-1)}>
        <Icon name="chevronLeft" /> Back
      </button>
      <div className="week-nav">
        <button className="icon-btn" onClick={() => go(-1)} aria-label="Previous week">
          <Icon name="chevronLeft" />
        </button>
        <div className="center">
          <h1>Weekly report</h1>
          <div className="muted">
            {range(weekStart, startOfWeek(weekStart + 8 * DAY))}
            {isCurrent && ' · in progress'}
          </div>
        </div>
        <button className="icon-btn" onClick={() => go(1)} disabled={isCurrent} aria-label="Next week">
          <Icon name="chevronRight" />
        </button>
      </div>
      {prepReport && (
        <p className="season-countdown report-season-countdown" role="status">
          {prepReport.competitionPassed
            ? `Week ${prepReport.week}, competition has passed`
            : `Week ${prepReport.week}, ${prepReport.weeksOut} week${prepReport.weeksOut === 1 ? '' : 's'} out`}
        </p>
      )}

      {!report ? (
        <>
          <p className="muted center">No workouts this week.</p>
          <CoachMeasurements today={today} />
        </>
      ) : (
        <>
          <ReportTime report={report} />
          <section className="card">
            <h2 className="section-title flush">Notes from this week's workouts</h2>
            {report.workoutNotes.length ? (
              <ul className="list">
                {report.workoutNotes.map((entry) => (
                  <li key={entry.workoutId}>
                    <strong>{entry.workoutName} · {formatDate(entry.startedAt)}</strong>
                    <p className="notes-view">{entry.notes}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No workout notes this week.</p>
            )}
          </section>
          <CoachMeasurements today={today} />

          <section className="card">
            <h2 className="section-title flush">Improvements this week</h2>
            {report.prs.length === 0 && report.gains.length === 0 && <p className="muted small">No new estimated 1RM gains or PRs this week.</p>}
            {report.gains.length > 0 && (
              <ul className="list">
                {report.gains.map((g) => (
                  <li key={g.exercise.id} className="pr-row">
                    <div className="row-main">
                      <Link to={`/exercises/${g.exercise.id}`} className="row-title">
                        {g.exercise.name}
                      </Link>
                      <div className="row-sub">
                        Est. 1RM {Math.round(g.before)} → {Math.round(g.after)} {unit}
                      </div>
                    </div>
                    <strong className="pos">+{g.pct.toFixed(1)}%</strong>
                  </li>
                ))}
              </ul>
            )}
            {report.prs.length > 0 && (
              <p className="small">
                {report.prs.length} PR{report.prs.length > 1 ? 's' : ''}:{' '}
                {report.prs
                  .slice(0, 6)
                  .map((p) => `${p.label}${fmtNum(p.set.weight)}×${fmtNum(p.set.reps)} (${PR_LABEL[p.kinds[0]].toLowerCase()})`)
                  .join(', ')}
              </p>
            )}
          </section>

          <section className="card">
            <h2 className="section-title flush">Weaknesses this week</h2>
            <p className="muted small">
              Latest session for each exercise compared with its previous logged session. Drops under 0.5% are not shown.
            </p>
            {report.weaknesses.length ? (
              <ul className="list">
                {report.weaknesses.map((weakness) => (
                  <li key={weakness.exercise.id} className="pr-row">
                    <div className="row-main">
                      <Link to={`/exercises/${weakness.exercise.id}`} className="row-title">
                        {weakness.exercise.name}
                      </Link>
                      <div className="row-sub">
                        Est. 1RM {Math.round(weakness.before)} → {Math.round(weakness.after)} {unit}
                      </div>
                    </div>
                    <strong className="neg">{weakness.pct.toFixed(1)}%</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No estimated 1RM drops of 0.5% or more from the previous logged session.</p>
            )}
          </section>

          <section className="card form">
            <h2 className="section-title flush">Coach notes this week (voluntary)</h2>
            <p className="muted small">Write the feedback from your coach. Your plan will not be updated, but these notes are saved here for later manual updates.</p>
            <label htmlFor="coach-changes">Coach feedback</label>
            <textarea
              id="coach-changes"
              rows={5}
              placeholder="Write your coach's feedback here…"
              value={coachDraft}
              onChange={(event) => setCoachDraft(event.target.value)}
            />
            {saveError && <p className="error" role="alert">Could not save coach notes: {saveError}</p>}
            <button
              className="btn btn-accent"
              onClick={saveCoachNotes}
              disabled={savingCoachChanges || coachDraft === savedCoachChanges}
            >
              {savingCoachChanges ? 'Saving…' : 'Save coach notes'}
            </button>
            <p className="muted small">
              {coachDraft === savedCoachChanges ? 'Saved on this device for later manual updates.' : 'Unsaved changes.'}
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function ReportTime({ report }: { report: WeeklyReport }) {
  const startDate = localDayKey(new Date(report.weekStart));
  const endDate = localDayKey(new Date(report.weekEnd - DAY));
  const cardioMinutes = useLiveQuery(
    () => getCompletedCardioPlanMinutesBetween(startDate, endDate),
    [startDate, endDate],
  );

  return (
    <section>
      <h2 className="section-title flush">Time</h2>
      <div className="kpis">
        <Kpi
          label="Gym training"
          value={hoursAndMinutes(report.minutes)}
          usual={report.usual ? hoursAndMinutes(report.usual.minutes) : undefined}
          raw
        />
        <Kpi
          label="Cardio"
          value={cardioMinutes === undefined ? 'Loading…' : hoursAndMinutes(cardioMinutes)}
          raw
        />
      </div>
    </section>
  );
}

function Kpi({ label, value, usual, raw }: { label: string; value: number | string; usual?: number | string; raw?: boolean }) {
  const diff = typeof value === 'number' && typeof usual === 'number' ? value - usual : null;
  return (
    <div className="kpi">
      <div className="kpi-val">{value}</div>
      <div className="kpi-label">
        {label}
        {usual != null && (
          <>
            {' · usual '}
            {raw || typeof usual !== 'number' ? usual : fmtNum(Math.round(usual * 10) / 10)}
            {diff != null && Math.abs(diff) >= 0.5 && <span className={diff > 0 ? 'pos' : 'neg'}> ({diff > 0 ? '+' : ''}{fmtNum(Math.round(diff))})</span>}
          </>
        )}
      </div>
    </div>
  );
}

function hoursAndMinutes(minutes: number) {
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
