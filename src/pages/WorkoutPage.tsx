import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid, type Workout, type WorkoutTemplate } from '../lib/db';
import { bodyweightIds, deleteWorkout, finishWorkout, isLogged } from '../lib/workout';
import { defaultWorkoutName, formatDuration } from '../lib/format';
import { WorkoutEditor } from '../components/WorkoutEditor';
import { ReportBanner } from '../components/ReportBanner';
import { BackupReminder, RestoreCard } from '../components/BackupCards';
import { Icon } from '../components/Icon';
import { volume } from '../lib/stats';
import { getWorkoutTemplates, useSettings } from '../lib/settings';
import { wakeLockEffect } from '../lib/device';
import { confirmPause } from '../lib/fx';
import { localDayKey, markDailyGymComplete } from '../lib/dailyChecklist';
import { DailyChecklist } from '../components/DailyChecklist';
import { createWeeklyPlan, getCurrentWeeklyPlan, saveWeeklyPlan } from '../lib/weeklyPlan';

export default function WorkoutPage() {
  const active = useLiveQuery(
    async () => (await db.workouts.filter((w) => w.endedAt == null).first()) ?? null,
    [],
  );
  if (active === undefined) return null;
  return active ? (
    <>
      <div className="page">
        <DailyChecklist workoutActive compact />
      </div>
      <ActiveWorkout workout={active} />
    </>
  ) : <StartScreen />;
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

  async function saveAsPlan() {
    if (savingPlan || workout.exerciseIds.length === 0) return;
    const enteredName = prompt('Save this workout to Current Plan', workout.name || defaultWorkoutName(workout.startedAt));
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
      const currentPlan = await getCurrentWeeklyPlan() ?? createWeeklyPlan('My Plan', await getWorkoutTemplates());
      const existing = currentPlan.workouts.find((plan) => plan.name.trim().toLowerCase() === name.toLowerCase());
      if (existing && !confirm(`Replace the workout “${existing.name}” in Current Plan?`)) return;
      const currentSets = await db.sets.where('workoutId').equals(workout.id).toArray();
      const template: WorkoutTemplate = {
        id: existing?.id ?? uid(),
        name,
        exerciseIds: [...workout.exerciseIds],
        setLayouts: Object.fromEntries(
          workout.exerciseIds.map((id) => [
            id,
            currentSets.filter((set) => set.exerciseId === id).sort((a, b) => a.order - b.order).map((set) => !!set.warmup),
          ]),
        ),
        exerciseVariants: workout.exerciseVariants
          ? Object.fromEntries(Object.entries(workout.exerciseVariants).map(([id, variant]) => [id, { ...variant }]))
          : undefined,
      };
      const updated = existing
        ? currentPlan.workouts.map((plan) => (plan.id === existing.id ? template : plan))
        : [...currentPlan.workouts, template];
      await saveWeeklyPlan({ ...currentPlan, workouts: updated });
      setPlanMessage(existing ? 'Workout updated in Current Plan.' : 'Workout saved to Current Plan.');
    } catch (error) {
      setPlanError(`Could not save workout to My Plan: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSavingPlan(false);
    }
  }

  async function finish() {
    if (finishing) return;
    const bw = await bodyweightIds(workout.exerciseIds);
    if (!sets.some((s) => isLogged(s, bw.has(s.exerciseId)))) {
      if (confirm('Nothing logged yet. Discard this workout?')) await deleteWorkout(workout.id);
      return;
    }
    // Pulse first, then save: once endedAt is set this screen is replaced by the start screen.
    setFinishing(true);
    await confirmPause();
    try {
      await finishWorkout(workout.id);
    } catch (e) {
      setFinishing(false);
      throw e;
    }
    let dailyChecklistComplete = false;
    try {
      dailyChecklistComplete = await markDailyGymComplete(localDayKey());
    } catch (e) {
      window.alert(`Workout saved, but today's checklist could not be updated: ${e instanceof Error ? e.message : String(e)}`);
    }
    navigate(`/history/${workout.id}?celebrate=1${dailyChecklistComplete ? '&daily=1' : ''}`);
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
            <span className="timer">
              <Icon name="clock" size={16} /> {formatDuration(now - workout.startedAt)}
            </span>
            <span key={`s${done.length}`} className="bump">
              {done.length} sets
            </span>
            <span key={`v${Math.round(volume(sets))}`} className="bump">
              {Math.round(volume(sets)).toLocaleString()} {unit}
            </span>
          </div>
        </div>
        <button className={`btn btn-accent ${finishing ? 'confirmed' : allDone ? 'finish-ready' : ''}`} onClick={finish}>
          {finishing ? <Icon name="check" size={20} /> : 'Finish'}
        </button>
      </header>

      <WorkoutEditor workout={workout} active />

      <button className="btn btn-block btn-ghost" onClick={saveAsPlan} disabled={savingPlan || workout.exerciseIds.length === 0}>
        <Icon name="save" size={16} /> {savingPlan ? 'Saving…' : 'Save to My Plan'}
      </button>
      {planError && <p className="error small center" role="alert">{planError}</p>}
      {planMessage && <p className="muted small center" role="status">{planMessage}</p>}

      {/* The main action again, full width in thumb reach at the end of the list. */}
      <button className={`btn btn-accent btn-big btn-block ${finishing ? 'confirmed' : ''}`} onClick={finish}>
        {finishing ? <Icon name="check" size={24} /> : 'Finish workout'}
      </button>

      <button
        className="btn btn-block btn-text danger"
        onClick={() => confirm('Discard this workout? Nothing will be saved.') && deleteWorkout(workout.id)}
      >
        Discard workout
      </button>
    </div>
  );
}

function StartScreen() {
  return (
    <div className="page">
      <DailyChecklist />
      <RestoreCard />
      <BackupReminder />
      <ReportBanner />
    </div>
  );
}
