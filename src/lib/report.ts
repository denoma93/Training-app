import type { Exercise, Workout, WorkoutSet } from './db';
import { MAJOR_MUSCLES, muscleShare, prTimeline, startOfWeek, type Data, type PREvent } from './analytics';
import { headsForExercise, headsOfMuscle, type Head } from './anatomy';
import { sessionBest } from './progression';

const DAY = 86400000;
const WEEK = 7 * DAY;
const BASELINE_WEEKS = 4;
const REPORT_HOUR = 18;

/** Next local Sunday at 18:00, used to refresh report availability while the app is open. */
export function nextWeeklyReportAt(now = Date.now()): number {
  const next = new Date(now);
  next.setDate(next.getDate() + ((7 - next.getDay()) % 7));
  next.setHours(REPORT_HOUR, 0, 0, 0);
  if (next.getTime() <= now) next.setDate(next.getDate() + 7);
  return next.getTime();
}

const working = (s: WorkoutSet) => s.done && !s.warmup;
const zero = () => Object.fromEntries(MAJOR_MUSCLES.map((m) => [m, 0])) as Record<string, number>;

interface SessionInfo {
  workout: Workout;
  sets: Record<string, number>;
  exerciseIds: string[];
}

function sessions(data: Data, from: number, to: number): SessionInfo[] {
  const byId = new Map(data.exercises.map((e) => [e.id, e]));
  return data.workouts
    .filter((w) => w.endedAt && w.startedAt >= from && w.startedAt < to)
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((w) => {
      const sets = zero();
      const used = new Set<string>();
      for (const s of data.sets) {
        if (s.workoutId !== w.id || !working(s)) continue;
        const ex = byId.get(s.exerciseId);
        if (!ex) continue;
        used.add(ex.id);
        for (const [m, f] of muscleShare(ex.muscle)) sets[m] += f;
      }
      return { workout: w, sets, exerciseIds: w.exerciseIds.filter((id) => used.has(id)) };
    })
    .filter((s) => s.exerciseIds.length);
}

function weekMuscles(ss: SessionInfo[]) {
  const sets = zero();
  const freq = zero();
  for (const s of ss)
    for (const m of MAJOR_MUSCLES) {
      sets[m] += s.sets[m];
      if (s.sets[m] > 0) freq[m]++;
    }
  return { sets, freq };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export interface Usual {
  weeks: number;
  workouts: number;
  minutes: number;
  sets: number;
  muscleSets: Record<string, number>;
  muscleFreq: Record<string, number>;
}

/** Your usual week: averages over up to 4 previous weeks that had workouts. */
export function usualWeek(data: Data, weekStart: number): Usual | null {
  const weeks: SessionInfo[][] = [];
  for (let i = 1; i <= BASELINE_WEEKS; i++) {
    const ws = startOfWeek(weekStart - i * WEEK + DAY);
    const ss = sessions(data, ws, ws + WEEK);
    if (ss.length) weeks.push(ss);
  }
  if (!weeks.length) return null;
  const per = weeks.map(weekMuscles);
  const avg = (f: (i: number) => number) => weeks.reduce((a, _, i) => a + f(i), 0) / weeks.length;
  return {
    weeks: weeks.length,
    workouts: avg((i) => weeks[i].length),
    minutes: avg((i) => weeks[i].reduce((a, s) => a + (s.workout.endedAt! - s.workout.startedAt) / 60000, 0)),
    sets: avg((i) => MAJOR_MUSCLES.reduce((a, m) => a + per[i].sets[m], 0)),
    muscleSets: Object.fromEntries(MAJOR_MUSCLES.map((m) => [m, avg((i) => per[i].sets[m])])),
    muscleFreq: Object.fromEntries(MAJOR_MUSCLES.map((m) => [m, Math.round(median(per.map((p) => p.freq[m])))])),
  };
}

/** Sets per muscle head in a window (an exercise's first head gets a full set, secondary heads half). */
export function headSets(data: Data, from: number, to: number): Record<string, number> {
  const byId = new Map(data.exercises.map((e) => [e.id, e]));
  const out: Record<string, number> = {};
  for (const s of data.sets) {
    if (!working(s) || s.performedAt < from || s.performedAt >= to) continue;
    const ex = byId.get(s.exerciseId);
    if (!ex) continue;
    headsForExercise(ex.name).forEach((h, i) => (out[h] = (out[h] ?? 0) + (i === 0 ? 1 : 0.5)));
  }
  return out;
}

export interface MuscleReport {
  muscle: string;
  sets: number;
  freq: number;
  usualSets: number | null;
  usualFreq: number | null;
  status: 'ok' | 'low' | 'missed';
  reason: string;
  heads: { head: Head; sets: number }[];
}

export interface Gain {
  exercise: Exercise;
  before: number;
  after: number;
  pct: number;
}

export type Weakness = Gain;

export interface WeeklyReport {
  weekStart: number;
  weekEnd: number;
  workouts: number;
  minutes: number;
  sets: number;
  usual: Usual | null;
  prs: PREvent[];
  gains: Gain[];
  weaknesses: Weakness[];
  muscles: MuscleReport[];
  lacking: MuscleReport[];
  allGood: boolean;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function weeklyReport(data: Data, weekStartTs: number): WeeklyReport | null {
  const weekStart = startOfWeek(weekStartTs);
  const weekEnd = startOfWeek(weekStart + WEEK + DAY);
  const ss = sessions(data, weekStart, weekEnd);
  if (!ss.length) return null;
  const usual = usualWeek(data, weekStart);
  const { sets, freq } = weekMuscles(ss);
  const hsWeek = headSets(data, weekStart, weekEnd);

  const muscles: MuscleReport[] = MAJOR_MUSCLES.map((m) => {
    const usualSets = usual ? usual.muscleSets[m] : null;
    const usualFreq = usual ? usual.muscleFreq[m] : null;
    let status: MuscleReport['status'] = 'ok';
    let reason = `${r1(sets[m])} sets, ${freq[m]}×`;
    if (sets[m] === 0) {
      status = 'missed';
      reason = usualSets ? `Not trained (usually ${usualFreq}× / ~${Math.round(usualSets)} sets)` : 'Not trained this week';
    } else if (usualFreq != null && usualFreq > freq[m]) {
      status = 'low';
      reason = `Hit ${freq[m]}× (usually ${usualFreq}×)`;
    } else if (usualSets != null && usualSets >= 3 && sets[m] < usualSets * 0.7) {
      status = 'low';
      reason = `${r1(sets[m])} sets (usually ~${Math.round(usualSets)})`;
    }
    return {
      muscle: m,
      sets: sets[m],
      freq: freq[m],
      usualSets,
      usualFreq,
      status,
      reason,
      heads: headsOfMuscle(m).map((head) => ({ head, sets: hsWeek[head.key] ?? 0 })),
    };
  });
  const lacking = muscles.filter((m) => m.status !== 'ok');

  // Improvements
  const prs = prTimeline(data).filter((p) => p.date >= weekStart && p.date < weekEnd);
  const gains: Gain[] = [];
  for (const ex of data.exercises) {
    const before = data.sets.filter((s) => s.exerciseId === ex.id && s.performedAt < weekStart);
    const during = data.sets.filter((s) => s.exerciseId === ex.id && s.performedAt >= weekStart && s.performedAt < weekEnd);
    const b = sessionBest(before)?.e1rm;
    const a = sessionBest(during)?.e1rm;
    if (a && b && a > b * 1.005) gains.push({ exercise: ex, before: b, after: a, pct: (a / b - 1) * 100 });
  }
  gains.sort((x, y) => y.pct - x.pct);

  const finishedWorkouts = new Map(
    data.workouts.filter((workout) => workout.endedAt != null).map((workout) => [workout.id, workout]),
  );
  const sessionsByExercise = new Map<string, Map<string, { startedAt: number; sets: WorkoutSet[] }>>();
  for (const set of data.sets) {
    if (!working(set) || !finishedWorkouts.has(set.workoutId)) continue;
    const workout = finishedWorkouts.get(set.workoutId)!;
    let exerciseSessions = sessionsByExercise.get(set.exerciseId);
    if (!exerciseSessions) sessionsByExercise.set(set.exerciseId, (exerciseSessions = new Map()));
    let session = exerciseSessions.get(set.workoutId);
    if (!session) exerciseSessions.set(set.workoutId, (session = { startedAt: workout.startedAt, sets: [] }));
    session.sets.push(set);
  }
  const exerciseById = new Map(data.exercises.map((exercise) => [exercise.id, exercise]));
  const weaknesses: Weakness[] = [];
  for (const [exerciseId, exerciseSessions] of sessionsByExercise) {
    const exercise = exerciseById.get(exerciseId);
    if (!exercise) continue;
    const ordered = [...exerciseSessions.values()]
      .map((session) => ({ ...session, e1rm: sessionBest(session.sets)?.e1rm }))
      .filter((session): session is typeof session & { e1rm: number } => session.e1rm != null)
      .sort((a, b) => a.startedAt - b.startedAt);
    const thisWeek = ordered.filter((session) => session.startedAt >= weekStart && session.startedAt < weekEnd);
    const latestThisWeek = thisWeek[thisWeek.length - 1];
    if (!latestThisWeek) continue;
    const latestIndex = ordered.indexOf(latestThisWeek);
    const previous = ordered[latestIndex - 1];
    if (!previous || latestThisWeek.e1rm >= previous.e1rm * 0.995) continue;
    weaknesses.push({
      exercise,
      before: previous.e1rm,
      after: latestThisWeek.e1rm,
      pct: (latestThisWeek.e1rm / previous.e1rm - 1) * 100,
    });
  }
  weaknesses.sort((a, b) => a.pct - b.pct);

  return {
    weekStart,
    weekEnd,
    workouts: ss.length,
    minutes: ss.reduce((a, s) => a + (s.workout.endedAt! - s.workout.startedAt) / 60000, 0),
    sets: MAJOR_MUSCLES.reduce((a, m) => a + sets[m], 0),
    usual,
    prs,
    gains: gains.slice(0, 6),
    weaknesses: weaknesses.slice(0, 6),
    muscles,
    lacking,
    allGood: lacking.length === 0,
  };
}

/** Current week's report becomes available Sunday at 18:00; otherwise use the latest completed week. */
export function latestReport(data: Data, now = Date.now()): WeeklyReport | null {
  const date = new Date(now);
  if (date.getDay() === 0 && date.getHours() >= REPORT_HOUR) {
    const current = weeklyReport(data, now);
    if (current) return current;
  }
  for (let i = 1; i <= 8; i++) {
    const r = weeklyReport(data, startOfWeek(now) - i * WEEK + DAY);
    if (r) return r;
  }
  return null;
}

