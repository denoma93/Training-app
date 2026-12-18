import { db, uid, type Exercise, type Workout, type WorkoutSet, type WorkoutTemplate } from './db';
import { exerciseHistory } from './stats';
import { cleanVariant, variantOf, type Variant } from './variations';
import { defaultIncrement } from './progression';

export async function getActiveWorkout() {
  const all = await db.workouts.orderBy('startedAt').reverse().limit(20).toArray();
  return all.find((w) => w.endedAt == null) ?? null;
}

export async function startWorkout(): Promise<string> {
  const existing = await getActiveWorkout();
  if (existing) return existing.id;
  const id = uid();
  await db.workouts.add({ id, startedAt: Date.now(), exerciseIds: [] });
  return id;
}

export async function startWorkoutFromTemplate(template: WorkoutTemplate): Promise<string> {
  const available = await db.exercises.bulkGet(template.exerciseIds);
  if (available.some((exercise) => !exercise)) {
    throw new Error('This plan contains an exercise that no longer exists. Delete the plan and save it again.');
  }
  const workoutId = await startWorkout();
  await db.workouts.update(workoutId, { name: template.name });

  for (const exerciseId of template.exerciseIds) {
    await addExerciseToWorkout(workoutId, exerciseId);
    const variant = template.exerciseVariants?.[exerciseId];
    if (variant) await setExerciseVariant(workoutId, exerciseId, variant);

    const layout = template.setLayouts[exerciseId];
    if (!layout?.length) continue;

    const existing = await db.sets.where('[workoutId+exerciseId]').equals([workoutId, exerciseId]).sortBy('order');
    if (existing.length === layout.length && existing.every((set, index) => !!set.warmup === layout[index])) continue;
    await db.sets.where('[workoutId+exerciseId]').equals([workoutId, exerciseId]).delete();
    const workout = await db.workouts.get(workoutId);
    if (!workout) continue;
    await db.sets.bulkAdd(
      layout.map((warmup, order) => ({
        id: uid(),
        workoutId,
        exerciseId,
        order,
        weight: null,
        reps: null,
        warmup,
        done: false,
        performedAt: workout.startedAt,
      })),
    );
  }
  return workoutId;
}

/**
 * Adds an exercise with blank working sets. The variation used last time carries over.
 */
export async function addExerciseToWorkout(workoutId: string, exerciseId: string) {
  const workout = await db.workouts.get(workoutId);
  const exercise = await db.exercises.get(exerciseId);
  if (!workout || !exercise || workout.exerciseIds.includes(exerciseId)) return;
  const history = await priorHistory(workout, exerciseId);
  const variant = history[0] ? variantOf(history[0].workout, exerciseId) : {};
  const base = buildSets(workout, exercise);
  await db.transaction('rw', db.workouts, db.sets, async () => {
    const patch: Partial<Workout> = { exerciseIds: [...workout.exerciseIds, exerciseId] };
    if (Object.keys(variant).length) patch.exerciseVariants = { ...workout.exerciseVariants, [exerciseId]: variant };
    await db.workouts.update(workoutId, patch);
    await db.sets.bulkAdd(base);
  });
}

/**
 * Changes the variation label without changing the sets already entered in the workout.
 */
export async function setExerciseVariant(workoutId: string, exerciseId: string, variant: Variant) {
  const workout = await db.workouts.get(workoutId);
  const exercise = await db.exercises.get(exerciseId);
  if (!workout || !exercise) return;
  const clean = cleanVariant(variant);
  const exerciseVariants = { ...workout.exerciseVariants };
  if (Object.keys(clean).length) exerciseVariants[exerciseId] = clean;
  else delete exerciseVariants[exerciseId];

  await db.workouts.update(workoutId, { exerciseVariants });
}

async function priorHistory(workout: Workout, exerciseId: string) {
  return (await exerciseHistory(exerciseId, workout.id)).filter((h) => h.workout.startedAt < workout.startedAt);
}

/** New exercises start with three blank working sets; previous values remain visible for reference. */
function buildSets(workout: Workout, exercise: Exercise): WorkoutSet[] {
  return Array.from({ length: 3 }, (_, i) => ({
    id: uid(),
    workoutId: workout.id,
    exerciseId: exercise.id,
    order: i,
    weight: null,
    reps: null,
    warmup: false,
    done: false,
    performedAt: workout.startedAt,
  }));
}

export async function removeExerciseFromWorkout(workoutId: string, exerciseId: string) {
  await db.transaction('rw', db.workouts, db.sets, async () => {
    const w = await db.workouts.get(workoutId);
    if (!w) return;
    await db.workouts.update(workoutId, { exerciseIds: w.exerciseIds.filter((id) => id !== exerciseId) });
    await db.sets.where('[workoutId+exerciseId]').equals([workoutId, exerciseId]).delete();
  });
}

export async function moveExercise(workoutId: string, exerciseId: string, dir: -1 | 1) {
  const w = await db.workouts.get(workoutId);
  if (!w) return;
  const ids = [...w.exerciseIds];
  const i = ids.indexOf(exerciseId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await db.workouts.update(workoutId, { exerciseIds: ids });
}

export async function addSet(workoutId: string, exerciseId: string) {
  const w = await db.workouts.get(workoutId);
  if (!w) return;
  const sets = await db.sets.where('[workoutId+exerciseId]').equals([workoutId, exerciseId]).sortBy('order');
  const last = sets[sets.length - 1];
  await db.sets.add({
    id: uid(),
    workoutId,
    exerciseId,
    order: (last?.order ?? -1) + 1,
    weight: last?.weight ?? null,
    reps: last?.reps ?? null,
    done: false,
    performedAt: w.startedAt,
  });
}

/**
 * Inserts a warm-up set before all other sets, at roughly half the first working set's weight
 * (rounded to the exercise's increment).
 */
export async function addWarmupSet(workoutId: string, exerciseId: string) {
  const w = await db.workouts.get(workoutId);
  const exercise = await db.exercises.get(exerciseId);
  if (!w || !exercise) return;
  const sets = await db.sets.where('[workoutId+exerciseId]').equals([workoutId, exerciseId]).sortBy('order');
  const working = sets.find((s) => !s.warmup);
  const unit = ((await db.settings.get('unit'))?.value as 'kg' | 'lb' | undefined) ?? 'kg';
  const inc = exercise.increment ?? defaultIncrement(exercise.equipment, unit);
  const weight = working?.weight ? Math.max(0, Math.round(working.weight / 2 / inc) * inc) : null;
  await db.sets.add({
    id: uid(),
    workoutId,
    exerciseId,
    order: (sets[0]?.order ?? 0) - 1,
    weight,
    reps: working?.reps ?? null,
    warmup: true,
    done: false,
    performedAt: w.startedAt,
  });
}

export async function finishWorkout(workoutId: string) {
  await finishWorkoutInner(workoutId);
  const { takeSnapshot } = await import('./backup');
  await takeSnapshot('Workout finished').catch(() => {});
}

/**
 * A set counts as performed if it's ticked, or if reps (and weight, unless it's a bodyweight
 * exercise) are filled in. Ticking and the rest timer are optional.
 */
export function isLogged(s: Pick<WorkoutSet, 'done' | 'weight' | 'reps'>, bodyweight = false) {
  return s.done || (s.reps != null && s.reps > 0 && (s.weight != null || bodyweight));
}

/** Ids of the bodyweight exercises among the given ones. */
export async function bodyweightIds(exerciseIds: string[]) {
  const exercises = await db.exercises.bulkGet(exerciseIds);
  return new Set(exercises.filter((e) => e?.equipment === 'Bodyweight').map((e) => e!.id));
}

async function finishWorkoutInner(workoutId: string) {
  const sets = await db.sets.where('workoutId').equals(workoutId).toArray();
  const bw = await bodyweightIds([...new Set(sets.map((s) => s.exerciseId))]);
  await db.transaction('rw', db.workouts, db.sets, async () => {
    // Filled-in sets count as done; empty ones are dropped so history stays clean.
    const logged = sets.filter((s) => isLogged(s, bw.has(s.exerciseId)));
    const keep = new Set(logged.map((s) => s.id));
    await db.sets.bulkDelete(sets.filter((s) => !keep.has(s.id)).map((s) => s.id));
    await Promise.all(logged.filter((s) => !s.done).map((s) => db.sets.update(s.id, { done: true })));
    const remaining = await db.sets.where('workoutId').equals(workoutId).toArray();
    const used = new Set(remaining.map((s) => s.exerciseId));
    const w = await db.workouts.get(workoutId);
    await db.workouts.update(workoutId, {
      endedAt: Date.now(),
      exerciseIds: (w?.exerciseIds ?? []).filter((id) => used.has(id)),
    });
  });
}

export async function deleteWorkout(workoutId: string) {
  const w = await db.workouts.get(workoutId);
  if (w?.endedAt) {
    const { takeSnapshot } = await import('./backup');
    await takeSnapshot('Before deleting a workout').catch(() => {});
  }
  await db.transaction('rw', db.workouts, db.sets, async () => {
    await db.sets.where('workoutId').equals(workoutId).delete();
    await db.workouts.delete(workoutId);
  });
}

/** Re-sync denormalised performedAt if a workout's start time is edited. */
export async function setWorkoutTimes(workoutId: string, startedAt: number, endedAt: number | undefined) {
  await db.transaction('rw', db.workouts, db.sets, async () => {
    await db.workouts.update(workoutId, { startedAt, endedAt });
    await db.sets.where('workoutId').equals(workoutId).modify({ performedAt: startedAt });
  });
}

/** Start (or extend the running) workout with suggested exercises, adding any new ones to My exercises. */
export async function startSuggestedWorkout(
  items: { name: string; muscle: string; equipment?: string; exerciseId?: string }[],
  title?: string,
): Promise<string> {
  const { upsertExercise } = await import('./exercises');
  const active = await getActiveWorkout();
  const id = await startWorkout();
  if (!active && title) await db.workouts.update(id, { name: title });
  for (const it of items) {
    const exId = it.exerciseId ?? (await upsertExercise({ name: it.name, muscle: it.muscle, equipment: it.equipment }));
    await addExerciseToWorkout(id, exId);
  }
  return id;
}
