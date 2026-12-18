import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { ExercisePicker } from '../components/ExercisePicker';
import { Icon } from '../components/Icon';
import { db, uid, type Exercise, type WorkoutTemplate } from '../lib/db';
import { useSettings } from '../lib/settings';
import {
  createWeeklyPlan,
  formatCardioVariant,
  getArchivedWeeklyPlans,
  getCurrentWeeklyPlan,
  saveWeeklyPlan,
  WEEKDAYS,
  type CardioVariant,
  type WeeklyPlan,
  type Weekday,
} from '../lib/weeklyPlan';
import { Sheet } from '../components/Sheet';

export default function HistoryPage() {
  const { workoutTemplates } = useSettings();
  const currentPlan = useLiveQuery(getCurrentWeeklyPlan, []);
  const archivedPlans = useLiveQuery(getArchivedWeeklyPlans, []);
  const [selectedArchive, setSelectedArchive] = useState('');
  const [showPreviousPlans, setShowPreviousPlans] = useState(false);
  const [editingPlan, setEditingPlan] = useState<WeeklyPlan | undefined>(undefined);
  const selectedHistoricalPlan = archivedPlans?.find((plan) => plan.id === selectedArchive);

  function openPlanEditor() {
    const plan = currentPlan ?? createWeeklyPlan();
    const workouts = new Map([...workoutTemplates, ...plan.workouts].map((workout) => [workout.id, workout]));
    setEditingPlan({ ...plan, workouts: [...workouts.values()] });
  }

  function openNewPlanEditor() {
    const plan = createWeeklyPlan();
    const workouts = currentPlan?.workouts ?? workoutTemplates;
    setEditingPlan({ ...plan, workouts: structuredClone(workouts) });
  }

  async function savePlan(plan: WeeklyPlan) {
    await saveWeeklyPlan(plan);
    setEditingPlan(undefined);
  }

  return (
    <div className="page">
      <h1>My Plan</h1>

      <section className="card weekly-plan-card" aria-labelledby="current-plan-heading">
        <div className="weekly-plan-heading">
          <div>
            <h2 id="current-plan-heading">Current Plan</h2>
            {currentPlan && <p className="muted small">{currentPlan.name}</p>}
          </div>
          <div className="weekly-plan-heading-actions">
            <button
              className="btn btn-ghost btn-small"
              onClick={openPlanEditor}
              disabled={currentPlan === undefined}
            >
              <Icon name="edit" size={16} /> {currentPlan ? 'Edit plan' : 'Create plan'}
            </button>
            {currentPlan && (
              <button className="btn btn-ghost btn-small" onClick={openNewPlanEditor}>
                <Icon name="plus" size={16} /> New plan
              </button>
            )}
          </div>
        </div>
        {currentPlan === undefined ? (
          <p className="muted small">Loading current plan…</p>
        ) : currentPlan ? (
          <PlanSchedule plan={currentPlan} />
        ) : (
          <p className="muted small">No current plan yet. Create one to schedule gym and cardio days.</p>
        )}
      </section>

      <section className="weekly-plan-history">
        <button
          className="btn btn-ghost btn-block"
          aria-expanded={showPreviousPlans}
          onClick={() => setShowPreviousPlans((open) => !open)}
        >
          {showPreviousPlans ? 'Hide previous plans' : 'Previous plans'}
        </button>
        {showPreviousPlans && (archivedPlans === undefined ? (
          <div className="card weekly-plan-empty">
            <p className="muted small">Loading previous plans…</p>
          </div>
        ) : archivedPlans.length ? (
          <>
            <select
              aria-label="View a previous plan"
              value={selectedArchive}
              onChange={(event) => setSelectedArchive(event.target.value)}
            >
              <option value="">Choose a previous plan</option>
              {archivedPlans.slice().reverse().map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} · {new Date(plan.archivedAt).toLocaleDateString('en-US')}
                </option>
              ))}
            </select>
            {selectedHistoricalPlan && (
              <div className="card weekly-plan-archive">
                <strong>{selectedHistoricalPlan.name}</strong>
                <PlanSchedule plan={selectedHistoricalPlan} />
                <p className="muted small">Archived {new Date(selectedHistoricalPlan.archivedAt).toLocaleDateString('en-US')}</p>
              </div>
            )}
          </>
        ) : (
          <div className="card weekly-plan-empty">
            <strong>No previous plans yet</strong>
            <p className="muted small">When you replace a plan, it will appear here.</p>
          </div>
        ))}
      </section>
      {editingPlan !== undefined && (
        <WeeklyPlanEditor
          initialPlan={editingPlan}
          isEditing={!!currentPlan && editingPlan.id === currentPlan.id}
          onClose={() => setEditingPlan(undefined)}
          onSave={savePlan}
        />
      )}
    </div>
  );
}

function PlanSchedule({ plan }: { plan: WeeklyPlan }) {
  const workoutNames = new Map(plan.workouts.map((template) => [template.id, template.name]));
  const scheduledDays = WEEKDAYS.filter((day) => plan.gymDays[day.id] || plan.cardioDays[day.id]);
  if (!scheduledDays.length) return <p className="muted small">No activities scheduled yet.</p>;
  return (
    <ul className="list weekly-plan-schedule">
      {scheduledDays.map((day) => {
        const cardio = plan.cardioDays[day.id];
        const workoutId = plan.gymDays[day.id];
        return (
          <li key={day.id}>
            <strong>{day.label}</strong>
            <span>
              {workoutId && `Gym: ${workoutNames.get(workoutId) ?? 'Workout missing'}`}
              {workoutId && cardio && ' · '}
              {cardio && `Cardio: ${formatCardioVariant(cardio.variant)}, ${cardio.minutes} min`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function WeeklyPlanEditor({
  initialPlan,
  isEditing,
  onClose,
  onSave,
}: {
  initialPlan: WeeklyPlan;
  isEditing: boolean;
  onClose: () => void;
  onSave: (plan: WeeklyPlan) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => structuredClone(initialPlan));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingWorkoutId, setEditingWorkoutId] = useState<string | null>(null);

  function addWorkout() {
    const workout: WorkoutTemplate = {
      id: uid(),
      name: 'New workout',
      exerciseIds: [],
      setLayouts: {},
    };
    setDraft((current) => ({ ...current, workouts: [...current.workouts, workout] }));
    setEditingWorkoutId(workout.id);
  }

  function updateWorkout(updated: WorkoutTemplate) {
    setDraft((current) => ({
      ...current,
      workouts: current.workouts.map((workout) => workout.id === updated.id ? updated : workout),
    }));
  }

  function deleteWorkout(workoutId: string) {
    const workout = draft.workouts.find((item) => item.id === workoutId);
    if (!workout || !confirm(`Delete “${workout.name}” from this plan? Scheduled days using it will be cleared.`)) return;
    setDraft((current) => {
      const gymDays = { ...current.gymDays };
      for (const [day, assignedId] of Object.entries(gymDays)) {
        if (assignedId === workoutId) delete gymDays[day as Weekday];
      }
      return {
        ...current,
        workouts: current.workouts.filter((item) => item.id !== workoutId),
        gymDays,
      };
    });
    if (editingWorkoutId === workoutId) setEditingWorkoutId(null);
  }
  function updateGymDay(day: Weekday, workoutId: string) {
    setDraft((current) => {
      const gymDays = { ...current.gymDays };
      if (workoutId) gymDays[day] = workoutId;
      else delete gymDays[day];
      return { ...current, gymDays };
    });
  }

  function updateCardioDay(day: Weekday, enabled: boolean) {
    setDraft((current) => {
      const cardioDays = { ...current.cardioDays };
      if (enabled) cardioDays[day] = cardioDays[day] ?? { variant: 'morning', minutes: 30 };
      else delete cardioDays[day];
      return { ...current, cardioDays };
    });
  }

  function updateCardio(day: Weekday, update: Partial<{ variant: CardioVariant; minutes: number }>) {
    setDraft((current) => {
      const currentCardio = current.cardioDays[day];
      return currentCardio
        ? { ...current, cardioDays: { ...current.cardioDays, [day]: { ...currentCardio, ...update } } }
        : current;
    });
  }

  async function submit() {
    if (draft.workouts.some((workout) => !workout.name.trim() || workout.exerciseIds.length === 0)) {
      setError('Each workout needs a name and at least one exercise. Edit or delete empty workouts.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(draft);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      title={editingWorkoutId ? 'Edit workout' : isEditing ? 'Edit Current Plan' : 'Create a plan'}
      onClose={onClose}
      tall
    >
      <div className="weekly-plan-editor">
        {editingWorkoutId ? (
          (() => {
            const workout = draft.workouts.find((item) => item.id === editingWorkoutId);
            return workout ? (
              <WorkoutInPlanEditor
                workout={workout}
                onChange={updateWorkout}
                onBack={() => setEditingWorkoutId(null)}
              />
            ) : null;
          })()
        ) : (
          <>
        <label className="weekly-plan-name">
          Plan name
          <input
            value={draft.name}
            maxLength={60}
            onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
          />
        </label>
        <p className="muted small">Create workouts here, then assign them to gym days. Only scheduled activities appear on Today.</p>
        <section className="weekly-plan-workouts">
          <div className="weekly-plan-workouts-heading">
            <h3>Workouts in this plan</h3>
            <button className="btn btn-ghost btn-small" onClick={addWorkout}>
              <Icon name="plus" size={16} /> Create workout
            </button>
          </div>
          {draft.workouts.length ? (
            <ul className="list weekly-plan-workout-list">
              {draft.workouts.map((workout) => (
                <li className="card weekly-plan-workout" key={workout.id}>
                  <div>
                    <strong>{workout.name}</strong>
                    <p className="muted small">{workout.exerciseIds.length} exercises</p>
                  </div>
                  <div className="chips">
                    <button className="icon-btn" onClick={() => setEditingWorkoutId(workout.id)} aria-label={`Edit ${workout.name}`}>
                      <Icon name="edit" size={16} />
                    </button>
                    <button className="icon-btn danger" onClick={() => deleteWorkout(workout.id)} aria-label={`Delete ${workout.name}`}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">No workouts in this plan yet.</p>
          )}
        </section>
        <div className="weekly-plan-editor-days">
          {WEEKDAYS.map((day) => {
            const cardio = draft.cardioDays[day.id];
            const selectedWorkout = draft.gymDays[day.id] ?? '';
            return (
              <section className="weekly-plan-editor-day card" key={day.id}>
                <h3>{day.label}</h3>
                <label>
                  Gym workout
                  <select value={selectedWorkout} onChange={(event) => updateGymDay(day.id, event.target.value)}>
                    <option value="">No gym</option>
                    {selectedWorkout && !draft.workouts.some((template) => template.id === selectedWorkout) && (
                      <option value={selectedWorkout}>Workout missing</option>
                    )}
                    {draft.workouts.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                  </select>
                </label>
                <label className="weekly-plan-cardio-toggle">
                  <input type="checkbox" checked={!!cardio} onChange={(event) => updateCardioDay(day.id, event.target.checked)} />
                  Cardio
                </label>
                {cardio && (
                  <div className="weekly-plan-cardio-fields">
                    <label>
                      Variant
                      <select
                        value={cardio.variant}
                        onChange={(event) => updateCardio(day.id, { variant: event.target.value as CardioVariant })}
                      >
                        <option value="fasted">Fasted</option>
                        <option value="morning">Morning</option>
                        <option value="evening">Evening</option>
                        <option value="post-workout">Post workout</option>
                      </select>
                    </label>
                    <label>
                      Minutes
                      <input
                        type="number"
                        min="1"
                        max="600"
                        step="1"
                        value={cardio.minutes}
                        onChange={(event) => updateCardio(day.id, { minutes: Number(event.target.value) })}
                      />
                    </label>
                  </div>
                )}
              </section>
            );
          })}
        </div>
        <button className="btn btn-accent btn-block" onClick={() => void submit()} disabled={saving}>
          {saving ? 'Saving…' : 'Save plan'}
        </button>
          </>
        )}
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    </Sheet>
  );
}

function WorkoutInPlanEditor({
  workout,
  onChange,
  onBack,
}: {
  workout: WorkoutTemplate;
  onChange: (workout: WorkoutTemplate) => void;
  onBack: () => void;
}) {
  const [pickingExercise, setPickingExercise] = useState(false);
  const exercises = useLiveQuery(() => db.exercises.bulkGet(workout.exerciseIds), [workout.exerciseIds.join('|')]) ?? [];
  const exerciseById = new Map(
    exercises.filter((exercise): exercise is Exercise => exercise !== undefined).map((exercise) => [exercise.id, exercise]),
  );

  function changeSetLayout(exerciseId: string, count: number, warmupCount: number) {
    const safeCount = Math.max(1, Math.min(20, Math.trunc(count) || 1));
    const safeWarmupCount = Math.max(0, Math.min(safeCount, Math.trunc(warmupCount) || 0));
    onChange({
      ...workout,
      setLayouts: {
        ...workout.setLayouts,
        [exerciseId]: Array.from({ length: safeCount }, (_, index) => index < safeWarmupCount),
      },
    });
  }

  function addExercise(exerciseId: string) {
    onChange({
      ...workout,
      exerciseIds: [...workout.exerciseIds, exerciseId],
      setLayouts: { ...workout.setLayouts, [exerciseId]: [false, false, false] },
    });
  }

  function removeExercise(exerciseId: string) {
    const { [exerciseId]: _removed, ...setLayouts } = workout.setLayouts;
    onChange({
      ...workout,
      exerciseIds: workout.exerciseIds.filter((id) => id !== exerciseId),
      setLayouts,
    });
  }

  function moveExercise(index: number, offset: number) {
    const target = index + offset;
    if (target < 0 || target >= workout.exerciseIds.length) return;
    const exerciseIds = [...workout.exerciseIds];
    [exerciseIds[index], exerciseIds[target]] = [exerciseIds[target], exerciseIds[index]];
    onChange({ ...workout, exerciseIds });
  }

  return (
    <div className="weekly-workout-editor">
      <button className="btn btn-ghost btn-small" onClick={onBack}>Back to plan</button>
      <label className="weekly-plan-name">
        Workout name
        <input
          value={workout.name}
          maxLength={80}
          onChange={(event) => onChange({ ...workout, name: event.target.value })}
        />
      </label>
      <div className="weekly-workout-exercises">
        {workout.exerciseIds.map((id, index) => {
          const exercise = exerciseById.get(id);
          const savedLayout = workout.setLayouts[id];
          const layout = savedLayout?.length ? savedLayout : [false, false, false];
          const warmups = layout.filter(Boolean).length;
          return (
            <section className="card weekly-workout-exercise" key={id}>
              <div className="weekly-workout-exercise-heading">
                <strong>{exercise?.name ?? 'Exercise no longer available'}</strong>
                <div className="chips">
                  <button className="icon-btn" disabled={index === 0} onClick={() => moveExercise(index, -1)} aria-label="Move exercise up">
                    <Icon name="up" size={16} />
                  </button>
                  <button className="icon-btn" disabled={index === workout.exerciseIds.length - 1} onClick={() => moveExercise(index, 1)} aria-label="Move exercise down">
                    <Icon name="down" size={16} />
                  </button>
                  <button className="icon-btn danger" onClick={() => removeExercise(id)} aria-label={`Remove ${exercise?.name ?? 'exercise'}`}>
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
              <div className="weekly-workout-set-fields">
                <label>
                  Sets
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={layout.length}
                    onChange={(event) => changeSetLayout(id, Number(event.target.value), warmups)}
                  />
                </label>
                <label>
                  Warm-up sets
                  <input
                    type="number"
                    min="0"
                    max={layout.length}
                    value={warmups}
                    onChange={(event) => changeSetLayout(id, layout.length, Number(event.target.value))}
                  />
                </label>
              </div>
            </section>
          );
        })}
      </div>
      <button className="btn btn-ghost btn-block" onClick={() => setPickingExercise(true)}>
        <Icon name="plus" size={16} /> Add exercise
      </button>
      {workout.exerciseIds.length === 0 && <p className="muted small">Add at least one exercise to this workout.</p>}
      <ExercisePicker
        open={pickingExercise}
        onClose={() => setPickingExercise(false)}
        onPick={addExercise}
        exclude={workout.exerciseIds}
      />
    </div>
  );
}
