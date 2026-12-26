import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid, type Workout } from '../lib/db';
import { deleteWorkout, finishWorkout, setWorkoutTimingEnabled, templateFromWorkout, workoutHasWeightRepChanges } from '../lib/workout';
import { defaultWorkoutName, formatDuration } from '../lib/format';
import { WorkoutEditor } from '../components/WorkoutEditor';
import { BackupReminder, RestoreCard } from '../components/BackupCards';
import { Icon } from '../components/Icon';
import { volume } from '../lib/stats';
import { useSettings } from '../lib/settings';
import { wakeLockEffect } from '../lib/device';
import { confirmPause } from '../lib/fx';
import { localDayKey, markDailyGymComplete, weekStartLocalDayKey } from '../lib/dailyChecklist';
import { DailyChecklist } from '../components/DailyChecklist';
import { WeekOverview } from '../components/WeekOverview';
import { getWorkoutLibrary, saveWorkoutToLibrary } from '../lib/weeklyPlan';
import { Seg } from '../components/Seg';
import { workoutDurationMs } from '../lib/workoutTiming';
import { Sheet } from '../components/Sheet';

export default function WorkoutPage() {
  const [today, setToday] = useState(localDayKey);
  const [weekStart, setWeekStart] = useState(() => weekStartLocalDayKey(localDayKey()));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [view, setView] = useState<'week' | 'day' | 'workout'>('week');
  const previousToday = useRef(today);
  const active = useLiveQuery(
    async () => (await db.workouts.filter((w) => w.endedAt == null).first()) ?? null,
    [],
  );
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
  useEffect(() => {
    const previousWeek = weekStartLocalDayKey(previousToday.current);
    setWeekStart((current) => current === previousWeek ? weekStartLocalDayKey(today) : current);
    previousToday.current = today;
  }, [today]);

  if (active === undefined) return null;
  const showWorkout = view === 'workout' && !!active;
  const showDay = view === 'day' && !!selectedDay;
  return (
    <>
      {!showWorkout && (
        <div className="page">
          {active && (
            <button className="btn btn-accent btn-block week-resume" onClick={() => setView('workout')}>
              <span><Icon name="play" size={16} /> Workout in progress · {active.name || defaultWorkoutName(active.startedAt)}</span>
              <Icon name="chevronRight" size={18} />
            </button>
          )}
          {showDay ? (
            <>
              <button className="back" onClick={() => setView('week')}>
                <Icon name="chevronLeft" /> Week overview
              </button>
              <DailyChecklist
                date={selectedDay}
                workoutActive={!!active}
                onWorkoutStarted={() => setView('workout')}
              />
            </>
          ) : (
            <>
              <WeekOverview
                today={today}
                weekStart={weekStart}
                onWeekChange={setWeekStart}
                onSelectDay={(day) => { setSelectedDay(day); setView('day'); }}
              />
              <RestoreCard />
              <BackupReminder />
            </>
          )}
        </div>
      )}
      {active && (
        <div hidden={!showWorkout}>
          {showWorkout && (
            <div className="page">
              <button className="back" onClick={() => setView('week')}>
                <Icon name="chevronLeft" /> Week overview
              </button>
              <DailyChecklist workoutActive compact />
            </div>
          )}
          <ActiveWorkout workout={active} />
        </div>
      )}
    </>
  );
}
function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(t);
  }, [interval]);
  return now;
}

function ActiveWorkout({ workout }: { workout: Workout }) {
  const now = useNow();
  useEffect(wakeLockEffect, []);
  const navigate = useNavigate();
  const { unit } = useSettings();
  const sets = useLiveQuery(() => db.sets.where('workoutId').equals(workout.id).toArray(), [workout.id]) ?? [];
  const done = sets.filter((s) => s.done);
  const allDone = sets.length > 0 && done.length === sets.length;
  const [finishing, setFinishing] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planMessage, setPlanMessage] = useState('');
  const [planError, setPlanError] = useState('');
  const [finishError, setFinishError] = useState('');
  const [finishPromptOpen, setFinishPromptOpen] = useState(false);
  const [finishNote, setFinishNote] = useState('');
  const [savingTiming, setSavingTiming] = useState(false);
  const [timingError, setTimingError] = useState('');
  const timingEnabled = workout.timingEnabled !== false;

  async function saveAsPlan() {
    if (savingPlan || workout.exerciseIds.length === 0) return;
    const enteredName = prompt('Save this workout to My Workouts', workout.name || defaultWorkoutName(workout.startedAt));
    if (enteredName == null) return;
    const name = enteredName.trim();
    if (!name) {
      setPlanError('Enter a name for this workout plan.');
      setPlanMessage('');
      return;
    }

    setSavingPlan(true);
    setPlanMessage('');
    setPlanError('');
    try {
      const workouts = await getWorkoutLibrary();
      const existing = workouts.find((plan) => plan.name.trim().toLowerCase() === name.toLowerCase());
      if (existing && !confirm(`Replace the workout “${existing.name}” in My Workouts?`)) return;
      const currentSets = await db.sets.where('workoutId').equals(workout.id).toArray();
      if (workout.exerciseIds.some((id) => !currentSets.some((set) => set.exerciseId === id && set.dropIndex == null))) {
        throw new Error('Each exercise needs at least one set before saving it to a plan.');
      }
      const template = templateFromWorkout(workout, currentSets, existing?.id ?? uid(), name);
      await saveWorkoutToLibrary(template);
      setPlanMessage(existing ? 'Workout updated in My Workouts.' : 'Workout saved to My Workouts.');
    } catch (error) {
      setPlanError(`Could not save workout to My Workouts: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSavingPlan(false);
    }
  }

  function requestFinish() {
    if (finishing) return;
    setFinishError('');
    setFinishNote('');
    setFinishPromptOpen(true);
  }

  async function finish(notes?: string) {
    if (finishing) return;
    setFinishing(true);
    setFinishError('');
    try {
      const hasChanges = await workoutHasWeightRepChanges(workout.id);
      let unchangedSets: 'copy-previous' | 'discard' | undefined;
      if (!hasChanges) {
        unchangedSets = window.confirm(
          'No changes were made. Should the existing weight and reps count toward statistics?',
        ) ? 'copy-previous' : 'discard';
      }
      // Pulse first, then save: once endedAt is set this screen is replaced by the start screen.
      await confirmPause();
      await finishWorkout(workout.id, {
        ...(unchangedSets ? { unchangedSets, preserveExerciseIds: true } : {}),
        ...(notes !== undefined ? { notes } : {}),
      });
    } catch (error) {
      setFinishing(false);
      setFinishError(`Could not finish workout: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    setFinishPromptOpen(false);
    let dailyChecklistComplete = false;
    try {
      dailyChecklistComplete = await markDailyGymComplete(localDayKey());
    } catch (e) {
      window.alert(`Workout saved, but today's checklist could not be updated: ${e instanceof Error ? e.message : String(e)}`);
    }
    navigate(`/history/${workout.id}?celebrate=1${dailyChecklistComplete ? '&daily=1' : ''}`);
  }

  async function changeTiming(enabled: boolean) {
    if (savingTiming || enabled === timingEnabled) return;
    setSavingTiming(true);
    setTimingError('');
    try {
      await setWorkoutTimingEnabled(workout.id, enabled);
    } catch (error) {
      setTimingError(`Could not update timing: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSavingTiming(false);
    }
  }

  return (
    <div className="page page-enter">
      <header className="workout-head">
        <div>
          <input
            className="title-input"
            value={workout.name ?? ''}
            placeholder={defaultWorkoutName(workout.startedAt)}
            onChange={(e) => db.workouts.update(workout.id, { name: e.target.value })}
          />
          <div className="stats-line">
            {timingEnabled && (
              <span className="timer">
                <Icon name="clock" size={16} /> {formatDuration(workoutDurationMs(workout, now))}
              </span>
            )}
            <span key={`s${done.length}`} className="bump">
              {done.length} sets
            </span>
            <span key={`v${Math.round(volume(sets))}`} className="bump">
              {Math.round(volume(sets)).toLocaleString()} {unit}
            </span>
          </div>
        </div>
        <button className={`btn btn-accent ${finishing ? 'confirmed' : allDone ? 'finish-ready' : ''}`} onClick={requestFinish}>
          {finishing ? <Icon name="check" size={20} /> : 'Finish'}
        </button>
      </header>

      <div className="workout-timing">
        <span className="muted small">Timing</span>
        <Seg className="mini">
          <button className={timingEnabled ? 'on' : ''} disabled={savingTiming} onClick={() => void changeTiming(true)}>
            Enable
          </button>
          <button className={!timingEnabled ? 'on' : ''} disabled={savingTiming} onClick={() => void changeTiming(false)}>
            Disable
          </button>
        </Seg>
        {!timingEnabled && <span className="muted small">Workout duration will not count toward stats.</span>}
      </div>
      {timingError && <p className="error small" role="alert">{timingError}</p>}

      <WorkoutEditor workout={workout} active />

      <button className="btn btn-block btn-ghost" onClick={saveAsPlan} disabled={savingPlan || workout.exerciseIds.length === 0}>
        <Icon name="save" size={16} /> {savingPlan ? 'Saving…' : 'Save to My Workouts'}
      </button>
      {planError && <p className="error small center" role="alert">{planError}</p>}
      {planMessage && <p className="muted small center" role="status">{planMessage}</p>}

      {/* The main action again, full width in thumb reach at the end of the list. */}
      <button className={`btn btn-accent btn-big btn-block ${finishing ? 'confirmed' : ''}`} onClick={requestFinish}>
        {finishing ? <Icon name="check" size={24} /> : 'Finish workout'}
      </button>

      <Sheet
        open={finishPromptOpen}
        title="How did the workout go?"
        onClose={() => {
          if (!finishing) setFinishPromptOpen(false);
        }}
      >
        <div className="form">
          <label>
            Workout notes (optional)
            <textarea
              rows={4}
              autoFocus
              placeholder="How did the workout feel?"
              value={finishNote}
              onChange={(event) => setFinishNote(event.target.value)}
            />
          </label>
          {finishError && <p className="error small" role="alert">{finishError}</p>}
          <div className="btn-row">
            <button className="btn btn-accent" onClick={() => void finish(finishNote)} disabled={finishing}>
              {finishing ? 'Finishing…' : 'OK'}
            </button>
            <button className="btn" onClick={() => void finish()} disabled={finishing}>
              Skip
            </button>
          </div>
        </div>
      </Sheet>

      <button
        className="btn btn-block btn-text danger"
        onClick={() => confirm('Discard this workout? Nothing will be saved.') && deleteWorkout(workout.id)}
      >
        Discard workout
      </button>
    </div>
  );
}
