import type { Exercise, WorkoutSet } from './db';
import { e1rm } from './stats';

export const DEFAULT_REP_MIN = 8;
export const DEFAULT_REP_MAX = 12;

export function defaultIncrement(equipment: string | undefined, unit: 'kg' | 'lb'): number {
  if (unit === 'lb') return equipment === 'Machine' || equipment === 'Cable' ? 10 : 5;
  switch (equipment) {
    case 'Dumbbell':
      return 2;
    case 'Kettlebell':
      return 4;
    case 'Machine':
    case 'Cable':
      return 5;
    default:
      return 2.5;
  }
}

export interface Suggestion {
  kind: 'increase' | 'reps' | 'deload';
  weight: number | null;
  reps: number;
  reason: string;
}

const round = (n: number) => Math.round(n * 100) / 100;

const isWorkingSet = (s: WorkoutSet) => !s.warmup && s.done && s.reps != null && s.reps > 0;

/** Best estimated 1RM and top weight of one session. */
export function sessionBest(sets: WorkoutSet[]): { e1rm: number; topWeight: number } | null {
  const w = sets.filter((s) => isWorkingSet(s) && (s.weight ?? 0) > 0);
  if (!w.length) return null;
  return { e1rm: Math.max(...w.map((s) => e1rm(s.weight!, s.reps!))), topWeight: Math.max(...w.map((s) => s.weight!)) };
}

/**
 * A lift is stalled when the last 3 sessions were at least as heavy as the session before
 * them but none of them beat its estimated 1RM. (A deload breaks the pattern, so it
 * won't keep suggesting deloads while you build back up.)
 */
export function isStalled(sessionsNewestFirst: WorkoutSet[][]): boolean {
  const bests = sessionsNewestFirst.slice(0, 4).map(sessionBest);
  if (bests.length < 4 || bests.some((b) => !b)) return false;
  const [s0, s1, s2, base] = bests as { e1rm: number; topWeight: number }[];
  return [s0, s1, s2].every((b) => b.topWeight >= base.topWeight && b.e1rm <= base.e1rm + 0.01);
}

/**
 * Progressive overload, built in per exercise (double progression):
 * work inside a rep range (default 8–12). When every set at your top weight reaches
 * the top of the range, add the exercise's weight step and drop to the bottom of the
 * range; otherwise keep the weight and add a rep. Stalled for 3 sessions → deload ~10%.
 */
export function suggestNext(
  lastSets: WorkoutSet[],
  exercise: Pick<Exercise, 'equipment' | 'repMin' | 'repMax' | 'increment'>,
  unit: 'kg' | 'lb',
  /** All previous sessions, newest first (sessions[0] = lastSets). Enables stall detection. */
  sessions?: WorkoutSet[][],
): Suggestion | null {
  const working = lastSets.filter(isWorkingSet);
  if (!working.length) return null;
  const min = exercise.repMin ?? DEFAULT_REP_MIN;
  const max = Math.max(exercise.repMax ?? DEFAULT_REP_MAX, min);
  const inc = exercise.increment ?? defaultIncrement(exercise.equipment, unit);
  const topWeight = Math.max(...working.map((s) => s.weight ?? 0));
  const top = working.filter((s) => (s.weight ?? 0) === topWeight);
  const lowest = Math.min(...top.map((s) => s.reps!));

  if (topWeight <= 0) {
    return { kind: 'reps', weight: null, reps: lowest + 1, reason: `Beat ${lowest} reps on every set` };
  }
  if (sessions && isStalled(sessions)) {
    const deload = Math.max(inc, Math.floor((topWeight * 0.9) / inc) * inc);
    return {
      kind: 'deload',
      weight: round(deload),
      reps: min,
      reason: `No progress in 3 sessions. Drop ~10% and build back up`,
    };
  }
  if (lowest >= max) {
    return {
      kind: 'increase',
      weight: round(topWeight + inc),
      reps: min,
      reason: `You hit ${max}+ reps on ${top.length > 1 ? `all ${top.length} sets` : 'your top set'}`,
    };
  }
  return {
    kind: 'reps',
    weight: topWeight,
    reps: Math.min(lowest + 1, max),
    reason: `Add a rep. Reach ${max} on every set, then go up ${inc} ${unit}`,
  };
}

/**
 * New values for the not-yet-done working sets when applying a suggestion.
 * Only sets at your top weight change, so back-off/pyramid sets keep their weight.
 */
export function applySuggestion(sets: WorkoutSet[], s: Suggestion): { id: string; weight: number | null; reps: number }[] {
  const working = sets.filter((x) => !x.warmup);
  const top = Math.max(0, ...working.map((x) => x.weight ?? 0));
  return working
    .filter((x) => !x.done && (top === 0 || (x.weight ?? 0) === top))
    .map((x) => ({
      id: x.id,
      weight: s.weight ?? x.weight,
      reps: s.kind === 'reps' ? Math.max(x.reps ?? 0, s.reps) : s.reps,
    }));
}

// ---- Personal records ----

export type PRKind = 'weight' | 'e1rm' | 'reps';

export const PR_LABEL: Record<PRKind, string> = {
  weight: 'Heaviest weight',
  e1rm: 'Best est. 1RM',
  reps: 'Most reps at this weight',
};

const isWorking = (s: WorkoutSet) => s.done && !s.warmup && s.weight != null && s.reps != null && s.reps > 0;

/**
 * Which sets in `current` (in order) beat everything before them.
 * Nothing counts as a record the first time an exercise is logged.
 */
export function findPRs(prior: WorkoutSet[], current: WorkoutSet[]): Map<string, PRKind[]> {
  const out = new Map<string, PRKind[]>();
  const seen = prior.filter(isWorking);
  if (!seen.length) return out;
  let maxW = Math.max(...seen.map((s) => s.weight!));
  let maxE = Math.max(...seen.map((s) => e1rm(s.weight!, s.reps!)));
  const history = seen.map((s) => ({ w: s.weight!, r: s.reps! }));

  for (const s of current.filter(isWorking)) {
    const w = s.weight!;
    const r = s.reps!;
    const kinds: PRKind[] = [];
    if (w > maxW) kinds.push('weight');
    const est = e1rm(w, r);
    if (w > 0 && est > maxE + 0.01) kinds.push('e1rm');
    const atOrAbove = history.filter((h) => h.w >= w);
    if (!kinds.includes('weight') && atOrAbove.length && r > Math.max(...atOrAbove.map((h) => h.r))) kinds.push('reps');
    if (kinds.length) out.set(s.id, kinds);
    maxW = Math.max(maxW, w);
    maxE = Math.max(maxE, est);
    history.push({ w, r });
  }
  return out;
}

/** Estimated weight you could lift for N reps, from an estimated 1RM (inverse Epley). */
export function repMax(oneRm: number, reps: number): number {
  return reps <= 1 ? oneRm : oneRm / (1 + reps / 30);
}
