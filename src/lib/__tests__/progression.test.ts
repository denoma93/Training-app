import { describe, expect, it } from 'vitest';
import type { WorkoutSet } from '../db';
import { applySuggestion, findPRs, isStalled, repMax, suggestNext } from '../progression';

let n = 0;
const set = (weight: number | null, reps: number | null, extra: Partial<WorkoutSet> = {}): WorkoutSet => ({
  id: `s${++n}`,
  workoutId: 'w',
  exerciseId: 'e',
  order: n,
  weight,
  reps,
  done: true,
  performedAt: 0,
  ...extra,
});

describe('suggestNext (double progression)', () => {
  const bench = { equipment: 'Barbell' };
  it('adds weight when every top set hits the top of the range', () => {
    const s = suggestNext([set(80, 12), set(80, 12), set(80, 13)], bench, 'kg')!;
    expect(s).toMatchObject({ kind: 'increase', weight: 82.5, reps: 8 });
  });
  it('adds a rep otherwise, keeping the weight', () => {
    const s = suggestNext([set(80, 10), set(80, 9), set(80, 8)], bench, 'kg')!;
    expect(s).toMatchObject({ kind: 'reps', weight: 80, reps: 9 });
  });
  it('respects custom rep range and increment, ignores warm-ups', () => {
    const s = suggestNext([set(40, 10, { warmup: true }), set(100, 5), set(100, 5)], { repMin: 3, repMax: 5, increment: 5 }, 'kg')!;
    expect(s).toMatchObject({ kind: 'increase', weight: 105, reps: 3 });
  });
  it('progresses within an exercise-specific target range', () => {
    const target = { repMin: 6, repMax: 8 };
    expect(suggestNext([set(80, 7)], target, 'kg')).toMatchObject({ kind: 'reps', weight: 80, reps: 8 });
    expect(suggestNext([set(80, 8)], target, 'kg')).toMatchObject({ kind: 'increase', weight: 82.5, reps: 6 });
  });
  it('handles bodyweight and empty history', () => {
    expect(suggestNext([set(null, 10), set(null, 8)], {}, 'kg')).toMatchObject({ kind: 'reps', weight: null, reps: 9 });
    expect(suggestNext([], bench, 'kg')).toBeNull();
  });
  it('applies to undone working sets only', () => {
    const cur = [set(40, 10, { warmup: true, done: false }), set(80, 12, { done: true }), set(80, 10, { done: false })];
    const upd = applySuggestion(cur, { kind: 'increase', weight: 82.5, reps: 8, reason: '' });
    expect(upd).toEqual([{ id: cur[2].id, weight: 82.5, reps: 8 }]);
  });
});

describe('stalls and deloads', () => {
  const ex = { equipment: 'Barbell' };
  it('suggests a ~10% deload after 3 sessions without beating the previous best', () => {
    const sessions = [[set(100, 8)], [set(100, 8)], [set(100, 8)], [set(100, 8)]];
    expect(isStalled(sessions)).toBe(true);
    expect(suggestNext(sessions[0], ex, 'kg', sessions)).toMatchObject({ kind: 'deload', weight: 90, reps: 8 });
  });
  it('does not keep deloading while building back up', () => {
    const sessions = [[set(90, 9)], [set(90, 8)], [set(100, 8)], [set(100, 8)], [set(100, 8)]];
    expect(isStalled(sessions)).toBe(false);
    expect(suggestNext(sessions[0], ex, 'kg', sessions)?.kind).toBe('reps');
  });
  it('is not stalled while improving', () => {
    expect(isStalled([[set(100, 9)], [set(100, 8)], [set(100, 8)], [set(100, 8)]])).toBe(false);
  });
  it('estimates rep maxes', () => {
    expect(Math.round(repMax(100, 10))).toBe(75);
    expect(repMax(100, 1)).toBe(100);
  });
});

describe('applySuggestion with pyramids', () => {
  it('only progresses the top-weight sets', () => {
    const cur = [set(60, 10, { done: false }), set(80, 5, { done: false })];
    expect(applySuggestion(cur, { kind: 'reps', weight: 80, reps: 6, reason: '' })).toEqual([{ id: cur[1].id, weight: 80, reps: 6 }]);
  });
});

describe('findPRs', () => {
  it('detects weight, e1rm and rep records against history and earlier sets', () => {
    const prior = [set(80, 8), set(70, 10)];
    const a = set(80, 9); // more reps at 80 + better e1rm
    const b = set(85, 3); // heavier
    const c = set(85, 3); // equal to b → nothing
    const prs = findPRs(prior, [a, b, c]);
    expect(prs.get(a.id)).toEqual(['e1rm', 'reps']);
    expect(prs.get(b.id)).toEqual(['weight']);
    expect(prs.has(c.id)).toBe(false);
  });
  it('no records the first time an exercise is logged', () => {
    expect(findPRs([], [set(100, 5)]).size).toBe(0);
  });
});
