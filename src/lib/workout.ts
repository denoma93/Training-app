import { db, uid, type Exercise, type Workout, type WorkoutSet, type WorkoutTemplate } from './db';
import { exerciseHistory } from './stats';
import { cleanVariant, pickHistory, variantOf, type Variant } from './variations';
import { defaultIncrement } from './progression';
import { workoutDurationMs } from './workoutTiming';
import { moveSupersetBlock } from './supersets';

export async function getActiveWorkout() {
  const all = await db.workouts.orderBy('startedAt').reverse().limit(20).toArray();
  return all.find((w) => w.endedAt == null) ?? null;
}

export async function startWorkout(): Promise<string> {
  const existing = await getActiveWorkout();
  if (existing) return existing.id;
  const id = uid();
  const startedAt = Date.now();
  await db.workouts.add({
    id,
    startedAt,
    timingEnabled: true,
    timingStartedAt: startedAt,
    timedDurationMs: 0,
    exerciseIds: [],
  });
  return id;
}

export async function setWorkoutTimingEnabled(workoutId: string, enabled: boolean, at = Date.now()) {
  const workout = await db.workouts.get(workoutId);
  if (!workout || workout.endedAt != null) throw new Error('The active workout could not be found.');
  if ((workout.timingEnabled !== false) === enabled) return;

  if (enabled) {
    await db.workouts.update(workoutId, { timingEnabled: true, timingStartedAt: at });
  } else {
    await db.workouts.update(workoutId, {
      timingEnabled: false,
      timingPaused: true,
      timingStartedAt: undefined,
      timedDurationMs: workoutDurationMs(workout, at),
    });
  }
}

export async function startWorkoutFromTemplate(template: WorkoutTemplate): Promise<string> {
  const available = await db.exercises.bulkGet(template.exerciseIds);
  if (available.some((exercise) => !exercise)) {
    throw new Error('This plan contains an exercise that no longer exists. Delete the plan and save it again.');
  }
  const workoutId = await startWorkout();
  await db.workouts.update(workoutId, { name: template.name, supersetPairs: template.supersetPairs });

  for (const exerciseId of template.exerciseIds) {
    await addExerciseToWorkout(workoutId, exerciseId);
    const variant = template.exerciseVariants?.[exerciseId];
    if (variant) await setExerciseVariant(workoutId, exerciseId, variant);

    const layout = template.setLayouts[exerciseId];
    if (!layout?.length) continue;

    const dropLayout = template.dropLayouts?.[exerciseId] ?? [];
    const setSpecs = layout.flatMap((warmup, setIndex) => {
      const drops = warmup ? 0 : dropLayout[setIndex] ?? 0;
      const groupId = drops ? uid() : undefined;
      return [
        { warmup, dropGroupId: groupId, dropGroupOrder: groupId ? setIndex : undefined },
        ...Array.from({ length: drops }, (_, dropIndex) => ({
          warmup: false,
          dropGroupId: groupId,
          dropGroupOrder: setIndex,
          dropIndex: dropIndex + 1,
        })),
      ];
    });
    const existing = await db.sets.where('[workoutId+exerciseId]').equals([workoutId, exerciseId]).sortBy('order');
    const matchesPlan = existing.length === setSpecs.length && existing.every((set, index) =>
      !!set.warmup === setSpecs[index].warmup &&
      set.dropGroupOrder === setSpecs[index].dropGroupOrder &&
      set.dropIndex === ('dropIndex' in setSpecs[index] ? setSpecs[index].dropIndex : undefined),
    );
    if (matchesPlan) continue;
    await db.sets.where('[workoutId+exerciseId]').equals([workoutId, exerciseId]).delete();
    const workout = await db.workouts.get(workoutId);
    if (!workout) continue;
    await db.sets.bulkAdd(
      setSpecs.map((spec, order) => ({
        id: uid(),
        workoutId,
        exerciseId,
        order,
        weight: null,
        reps: null,
        ...spec,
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

export async function replaceExerciseInWorkout(workoutId: string, oldExerciseId: string, newExerciseId: string) {
  const workout = await db.workouts.get(workoutId);
  const [oldExercise, newExercise] = await db.exercises.bulkGet([oldExerciseId, newExerciseId]);
  if (!workout || workout.endedAt != null || !oldExercise || !newExercise) {
    throw new Error('The active workout or replacement exercise could not be found.');
  }
  const index = workout.exerciseIds.indexOf(oldExerciseId);
  if (index < 0) throw new Error('The exercise to replace is no longer in this workout.');
  if (workout.exerciseIds.includes(newExerciseId)) {
    throw new Error('The replacement exercise is already in this workout.');
  }
  if (oldExercise.muscle !== newExercise.muscle) {
    throw new Error('Choose a replacement that targets the same muscle group.');
  }

  await db.transaction('rw', db.workouts, db.sets, async () => {
    const current = await db.workouts.get(workoutId);
    if (
      !current ||
      current.endedAt != null ||
      !current.exerciseIds.includes(oldExerciseId) ||
      current.exerciseIds.includes(newExerciseId)
    ) {
      throw new Error('The active workout changed before the exercise could be replaced.');
    }
    const exerciseIds = [...current.exerciseIds];
    exerciseIds[exerciseIds.indexOf(oldExerciseId)] = newExerciseId;
    const supersetPairs = current.supersetPairs?.map(([first, second]) => [
      first === oldExerciseId ? newExerciseId : first,
      second === oldExerciseId ? newExerciseId : second,
    ] as [string, string]);
    const exerciseNotes = { ...current.exerciseNotes };
    const exerciseVariants = { ...current.exerciseVariants };
    delete exerciseNotes[oldExerciseId];
    delete exerciseVariants[oldExerciseId];

    await db.workouts.update(workoutId, {
      exerciseIds,
      supersetPairs,
      exerciseNotes: Object.keys(exerciseNotes).length ? exerciseNotes : undefined,
      exerciseVariants: Object.keys(exerciseVariants).length ? exerciseVariants : undefined,
    });
    await db.sets.where('[workoutId+exerciseId]').equals([workoutId, oldExerciseId]).modify({
      exerciseId: newExerciseId,
    });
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
    const exerciseIds = w.exerciseIds.filter((id) => id !== exerciseId);
    const supersetPairs = w.supersetPairs?.filter(([first, second]) => exerciseIds.includes(first) && exerciseIds.includes(second));
    await db.workouts.update(workoutId, { exerciseIds, supersetPairs });
    await db.sets.where('[workoutId+exerciseId]').equals([workoutId, exerciseId]).delete();
  });
}

export async function moveExercise(workoutId: string, exerciseId: string, dir: -1 | 1) {
  const w = await db.workouts.get(workoutId);
  if (!w) return;
  const exerciseIds = moveSupersetBlock(w.exerciseIds, w.supersetPairs, exerciseId, dir);
  if (exerciseIds.every((id, index) => id === w.exerciseIds[index])) return;
  await db.workouts.update(workoutId, { exerciseIds });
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

export async function workoutHasWeightRepChanges(workoutId: string): Promise<boolean> {
  const workout = await db.workouts.get(workoutId);
  if (!workout) throw new Error('The active workout could not be found.');
  const sets = await db.sets.where('workoutId').equals(workoutId).toArray();

  for (const exerciseId of workout.exerciseIds) {
    const current = sets.filter((set) => set.exerciseId === exerciseId).sort((a, b) => a.order - b.order);
    if (!current.length) continue;
    const previousSets = await previousSetValues(workout, exerciseId);
    const currentMain = current.filter((set) => set.dropIndex == null);
    const previousMain = previousSets.filter((set) => set.dropIndex == null);
    const currentDropStages = current.filter((set) => set.dropIndex != null);
    const previousDropStages = previousSets.filter((set) => set.dropIndex != null);

    for (const [setIndex, set] of currentMain.entries()) {
      const sameType = currentMain.slice(0, setIndex + 1).filter((item) => !!item.warmup === !!set.warmup).length - 1;
      const previous = previousMain.filter((item) => !!item.warmup === !!set.warmup)[sameType];
      if (setValuesChanged(set, previous)) return true;
    }
    for (const set of currentDropStages) {
      const previous = previousDropStages.find(
        (item) => item.dropGroupOrder === set.dropGroupOrder && item.dropIndex === set.dropIndex,
      );
      if (setValuesChanged(set, previous)) return true;
    }
  }
  return false;
}

function setValuesChanged(current: WorkoutSet, previous: WorkoutSet | undefined) {
  return (
    (current.weight != null && current.weight !== previous?.weight) ||
    (current.reps != null && current.reps !== previous?.reps)
  );
}

export async function finishWorkout(
  workoutId: string,
  options: { unchangedSets?: 'copy-previous' | 'discard'; preserveExerciseIds?: boolean; notes?: string } = {},
) {
  if (options.unchangedSets === 'copy-previous') await copyPreviousSetValues(workoutId);
  if (options.unchangedSets === 'discard') await clearCurrentSetValues(workoutId);
  await finishWorkoutInner(workoutId, options.preserveExerciseIds ?? false, options.notes);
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

async function finishWorkoutInner(workoutId: string, preserveExerciseIds: boolean, notes?: string) {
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
    if (!w) throw new Error('The workout could not be found.');
    const endedAt = Date.now();
    await db.workouts.update(workoutId, {
      endedAt,
      timingStartedAt: undefined,
      timedDurationMs: workoutDurationMs(w, endedAt),
      exerciseIds: preserveExerciseIds ? w.exerciseIds : w.exerciseIds.filter((id) => used.has(id)),
      ...(notes === undefined ? {} : { notes: notes.trim() || undefined }),
    });
  });
}

async function previousSetValues(workout: Workout, exerciseId: string): Promise<WorkoutSet[]> {
  const history = (await exerciseHistory(exerciseId, workout.id))
    .filter((session) => session.workout.startedAt < workout.startedAt);
  const previous = pickHistory(history, exerciseId, variantOf(workout, exerciseId)).sessions[0];
  return previous?.sets ?? [];
}

async function copyPreviousSetValues(workoutId: string) {
  const workout = await db.workouts.get(workoutId);
  if (!workout) throw new Error('The active workout could not be found.');
  const currentSets = await db.sets.where('workoutId').equals(workoutId).toArray();
  await db.sets.where('workoutId').equals(workoutId).modify({ done: false });

  for (const exerciseId of workout.exerciseIds) {
    const current = currentSets.filter((set) => set.exerciseId === exerciseId).sort((a, b) => a.order - b.order);
    const previous = await previousSetValues(workout, exerciseId);
    const currentMain = current.filter((set) => set.dropIndex == null);
    const previousMain = previous.filter((set) => set.dropIndex == null);
    const previousDropStages = previous.filter((set) => set.dropIndex != null);
    const updates = currentMain.flatMap((set, setIndex) => {
      const sameType = currentMain.slice(0, setIndex + 1).filter((item) => !!item.warmup === !!set.warmup).length - 1;
      const old = previousMain.filter((item) => !!item.warmup === !!set.warmup)[sameType];
      return old ? [copySetValues(set, old)] : [];
    });
    for (const set of current.filter((item) => item.dropIndex != null)) {
      const old = previousDropStages.find(
        (item) => item.dropGroupOrder === set.dropGroupOrder && item.dropIndex === set.dropIndex,
      );
      if (old) updates.push(copySetValues(set, old));
    }
    await Promise.all(updates);
  }
}

function copySetValues(current: WorkoutSet, previous: WorkoutSet) {
  return db.sets.update(current.id, {
    weight: current.weight ?? previous.weight,
    reps: current.reps ?? previous.reps,
    done: true,
  });
}

async function clearCurrentSetValues(workoutId: string) {
  await db.sets.where('workoutId').equals(workoutId).modify({
    weight: null,
    reps: null,
    done: false,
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
    const workout = await db.workouts.get(workoutId);
    if (!workout) return;
    const patch: Partial<Workout> = { startedAt, endedAt };
    if (endedAt != null && workout.timingEnabled !== false && !workout.timingPaused) {
      patch.timedDurationMs = Math.max(0, endedAt - startedAt);
    } else if (workout.endedAt == null && workout.timingEnabled !== false && !workout.timingPaused && workout.timingStartedAt === workout.startedAt) {
      patch.timingStartedAt = startedAt;
    }
    await db.workouts.update(workoutId, patch);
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
