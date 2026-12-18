import type { Exercise, Workout, WorkoutSet } from './db';
import { SEED_EXERCISES } from './seed';
import { suggestNextWorkout, type Data } from './analytics';
import { applySuggestion, suggestNext, DEFAULT_REP_MIN } from './progression';
import { CATALOG } from './catalog';

const DAY = 86400000;

/**
 * Demo history for trying the app (dev only): ~2 weeks and 10 sessions where each workout is
 * exactly what the app suggested, and weights/reps follow its progression suggestions with
 * realistic hits and misses.
 */
export function generateDemoData(now = Date.now(), sessions = 10, days = 14, seed = 7): Data & { exercises: Exercise[] } {
  let r = seed;
  const rand = () => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
  let n = 0;
  const id = () => `demo-${(n++).toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;

  const start = now - days * DAY;
  const exercises: Exercise[] = SEED_EXERCISES.map((e, i) => ({ ...e, id: id(), videos: [], createdAt: start - DAY + i }));
  const data: Data = { exercises, workouts: [], sets: [] };

  // Training days spread over the period (e.g. Mon/Tue/Thu/Fri/Sat-ish), morning or evening.
  const dayOffsets = Array.from({ length: sessions }, (_, i) => Math.round((i * (days - 1)) / (sessions - 1)));
  for (const [i, d] of dayOffsets.entries()) {
    const hour = rand() < 0.5 ? 7 + Math.floor(rand() * 2) : 17 + Math.floor(rand() * 3);
    const startedAt = startOfDay(start + d * DAY) + hour * 3600000 + Math.floor(rand() * 50) * 60000;
    const plan = suggestNextWorkout(data, startedAt, CATALOG);

    const workout: Workout = { id: id(), name: plan.title, startedAt, exerciseIds: [] };
    let t = startedAt;
    for (const item of plan.items) {
      let ex = item.exerciseId ? exercises.find((e) => e.id === item.exerciseId) : undefined;
      if (!ex) {
        ex = { id: id(), name: item.name, muscle: item.muscle, equipment: item.equipment, videos: [], createdAt: startedAt };
        exercises.push(ex);
      }
      workout.exerciseIds.push(ex.id);
      const sets = planSets(data, ex, workout, rand);
      for (const s of sets) {
        t += (s.warmup ? 90 : 120 + rand() * 90) * 1000;
        data.sets.push(s);
      }
    }
    if (i === 2) workout.notes = 'Slept badly, kept it light-ish.';
    if (i === 7) workout.notes = 'Felt strong today';
    workout.endedAt = t + 5 * 60000;
    data.workouts.push(workout);
  }
  // A couple of favorites, like a real user would set.
  for (const name of ['Bench Press', 'Back Squat', 'Lat Pulldown']) {
    const e = exercises.find((x) => x.name === name);
    if (e) e.favorite = true;
  }
  return data as Data & { exercises: Exercise[] };
}

function planSets(data: Data, ex: Exercise, w: Workout, rand: () => number): WorkoutSet[] {
  const history = data.workouts
    .filter((x) => x.exerciseIds.includes(ex.id))
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((x) => data.sets.filter((s) => s.workoutId === x.id && s.exerciseId === ex.id).sort((a, b) => a.order - b.order));
  const mk = (order: number, weight: number | null, reps: number, warmup = false): WorkoutSet => ({
    id: `${w.id}-${ex.id}-${order}`,
    workoutId: w.id,
    exerciseId: ex.id,
    order,
    weight,
    reps,
    warmup,
    done: false,
    performedAt: w.startedAt,
  });

  let sets: WorkoutSet[];
  if (history.length) {
    // Same as the app: copy last time, then apply the progression suggestion.
    sets = history[0].map((s, i) => mk(i, s.weight, s.reps ?? DEFAULT_REP_MIN, s.warmup));
    const sug = suggestNext(history[0], ex, 'kg', history);
    if (sug) for (const u of applySuggestion(sets, sug)) Object.assign(sets.find((s) => s.id === u.id)!, { weight: u.weight, reps: u.reps });
  } else {
    const base = startWeight(ex);
    const compound = ex.equipment === 'Barbell' && base >= 40;
    sets = [];
    if (compound) sets.push(mk(0, 20, 10, true), mk(1, round(base * 0.6, 2.5), 6, true));
    const reps = base === 0 ? 8 : 9 + Math.floor(rand() * 3);
    for (let k = 0; k < 3; k++) sets.push(mk(sets.length, base || null, reps));
  }

  // Do the workout: most sets hit the target, later sets sometimes fall a rep or two short.
  const working = sets.filter((s) => !s.warmup);
  working.forEach((s, k) => {
    const fatigue = k / Math.max(1, working.length - 1);
    const roll = rand();
    const target = s.reps ?? 8;
    let reps = target;
    if (roll < 0.04 + fatigue * 0.12) reps -= 1;
    else if (roll < 0.06 + fatigue * 0.12) reps -= 2;
    else if (roll > 0.8) reps += 1;
    s.reps = Math.max(1, reps);
    s.rpe = Math.min(10, Math.round((7 + fatigue * 1.5 + (s.reps < target ? 1 : 0) + rand()) * 2) / 2);
  });
  for (const s of sets) s.done = true;
  return sets;
}

const START: Record<string, number> = {
  'Bench Press': 60, 'Back Squat': 80, Deadlift: 100, 'Barbell Row': 55, 'Overhead Press': 40,
  'Romanian Deadlift': 70, 'Incline Dumbbell Press': 22, 'Lat Pulldown': 55, 'Seated Cable Row': 55,
  'Leg Press': 140, 'Leg Extension': 45, 'Leg Curl': 40, 'Dumbbell Shoulder Press': 18, 'Lateral Raise': 8,
  'Face Pull': 20, 'Barbell Curl': 25, 'Dumbbell Curl': 12, 'Hammer Curl': 14, 'Tricep Pushdown': 25,
  'Skull Crusher': 25, 'Dumbbell Fly': 12, 'Cable Crossover': 15, 'Bulgarian Split Squat': 14,
  'Hip Thrust': 80, 'Calf Raise': 60,
};
const BY_EQUIPMENT: Record<string, number> = { Barbell: 40, Dumbbell: 14, Cable: 25, Machine: 45, Kettlebell: 16, Bodyweight: 0 };

function startWeight(ex: Exercise): number {
  return START[ex.name] ?? BY_EQUIPMENT[ex.equipment ?? ''] ?? 20;
}

const round = (x: number, step: number) => Math.round(x / step) * step;
function startOfDay(ts: number) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
