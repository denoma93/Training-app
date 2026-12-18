import { db, type Workout, type WorkoutSet } from './db';

/** Epley estimated one-rep max */
export function e1rm(weight: number, reps: number): number {
  if (reps <= 0) return 0;
  if (reps === 1) return weight;
  return weight * (1 + reps / 30);
}

export interface ExerciseSession {
  workout: Workout;
  sets: WorkoutSet[];
}

export type ExerciseProgressMetric = 'weight' | 'e1rm' | 'volume';
export interface ExerciseProgressPoint {
  t: number;
  v: number;
  label: string;
}

export function exerciseProgression(
  data: { workouts: Workout[]; sets: WorkoutSet[] },
  exerciseId: string,
  metric: ExerciseProgressMetric,
): ExerciseProgressPoint[] {
  const finishedWorkouts = new Map(
    data.workouts.filter((workout) => workout.endedAt != null).map((workout) => [workout.id, workout]),
  );
  const setsByWorkout = new Map<string, WorkoutSet[]>();
  for (const set of data.sets) {
    if (
      set.exerciseId !== exerciseId ||
      !set.done ||
      set.warmup ||
      set.weight == null ||
      set.weight <= 0 ||
      set.reps == null ||
      set.reps <= 0 ||
      !finishedWorkouts.has(set.workoutId)
    ) continue;
    const sets = setsByWorkout.get(set.workoutId) ?? [];
    sets.push(set);
    setsByWorkout.set(set.workoutId, sets);
  }

  return [...setsByWorkout].flatMap(([workoutId, sets]) => {
    const workout = finishedWorkouts.get(workoutId);
    if (!workout) return [];
    const best = Math.max(...sets.map((set) => e1rm(set.weight!, set.reps!)));
    const top = topSet(sets);
    const value = metric === 'e1rm'
      ? best
      : metric === 'weight'
        ? top?.weight ?? 0
        : volume(sets);
    return [{
      t: workout.startedAt,
      v: value,
      label: metric === 'weight' && top
        ? `${top.weight} × ${top.reps}`
        : metric === 'volume'
          ? 'Training volume'
          : 'Estimated 1RM',
    }];
  }).sort((a, b) => a.t - b.t);
}

/** All completed working sets for an exercise grouped by workout, newest first. */
export async function exerciseHistory(exerciseId: string, excludeWorkoutId?: string): Promise<ExerciseSession[]> {
  const sets = await db.sets
    .where('[exerciseId+performedAt]')
    .between([exerciseId, -Infinity], [exerciseId, Infinity])
    .reverse()
    .toArray();
  const byWorkout = new Map<string, WorkoutSet[]>();
  for (const s of sets) {
    if (!s.done || s.workoutId === excludeWorkoutId) continue;
    const list = byWorkout.get(s.workoutId) ?? [];
    list.push(s);
    byWorkout.set(s.workoutId, list);
  }
  const workouts = await db.workouts.bulkGet([...byWorkout.keys()]);
  return workouts
    .filter((w): w is Workout => !!w)
    .map((workout) => ({ workout, sets: byWorkout.get(workout.id)!.sort((a, b) => a.order - b.order) }))
    .sort((a, b) => b.workout.startedAt - a.workout.startedAt);
}

/** The sets from the most recent previous session for this exercise. */
export async function lastSession(exerciseId: string, excludeWorkoutId?: string): Promise<ExerciseSession | null> {
  const hist = await exerciseHistory(exerciseId, excludeWorkoutId);
  return hist[0] ?? null;
}

export function topSet(sets: WorkoutSet[]): WorkoutSet | null {
  let best: WorkoutSet | null = null;
  for (const s of sets) {
    if (s.warmup || s.weight == null || s.reps == null) continue;
    if (!best || s.weight > best.weight! || (s.weight === best.weight && s.reps > best.reps!)) best = s;
  }
  return best;
}

export function volume(sets: WorkoutSet[]): number {
  return sets.reduce((sum, s) => sum + (s.done && !s.warmup ? (s.weight ?? 0) * (s.reps ?? 0) : 0), 0);
}

export interface ExerciseSummary {
  lastDate: number;
  lastTop: WorkoutSet | null;
  lastSets: WorkoutSet[];
  sessions: number;
  bestWeight: WorkoutSet | null;
  bestE1rm: { set: WorkoutSet; value: number } | null;
}

export function summarize(history: ExerciseSession[]): ExerciseSummary | null {
  if (!history.length) return null;
  const all = history.flatMap((h) => h.sets);
  let bestE1rm: ExerciseSummary['bestE1rm'] = null;
  for (const s of all) {
    if (s.warmup || !s.weight || !s.reps) continue;
    const v = e1rm(s.weight, s.reps);
    if (!bestE1rm || v > bestE1rm.value) bestE1rm = { set: s, value: v };
  }
  return {
    lastDate: history[0].workout.startedAt,
    lastTop: topSet(history[0].sets),
    lastSets: history[0].sets,
    sessions: history.length,
    bestWeight: topSet(all),
    bestE1rm,
  };
}

/** Map exerciseId -> latest top set, for the exercise list. One pass over all sets. */
export async function latestTopSets(): Promise<Map<string, { set: WorkoutSet; date: number }>> {
  const sets = await db.sets.toArray();
  const latestWorkout = new Map<string, number>();
  for (const s of sets) {
    if (!s.done) continue;
    if ((latestWorkout.get(s.exerciseId) ?? -1) < s.performedAt) latestWorkout.set(s.exerciseId, s.performedAt);
  }
  const grouped = new Map<string, WorkoutSet[]>();
  for (const s of sets) {
    if (!s.done || latestWorkout.get(s.exerciseId) !== s.performedAt) continue;
    const list = grouped.get(s.exerciseId) ?? [];
    list.push(s);
    grouped.set(s.exerciseId, list);
  }
  const out = new Map<string, { set: WorkoutSet; date: number }>();
  for (const [id, list] of grouped) {
    const top = topSet(list) ?? list[0];
    out.set(id, { set: top, date: latestWorkout.get(id)! });
  }
  return out;
}
