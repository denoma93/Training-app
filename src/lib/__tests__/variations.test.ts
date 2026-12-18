import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { addExerciseToWorkout, addSet, finishWorkout, setExerciseVariant, setWorkoutTimes, startWorkout } from '../workout';
import { cleanVariant, defaultDims, matchesFilter, pickHistory, sensibleOptions, sameVariant, variantLabel, variantsUsed, type Variant } from '../variations';
import { exerciseHistory } from '../stats';

const DAY = 86400000;
let day = 30;

/** Logs a finished workout `day` days ago with the given variation and sets. */
async function log(exerciseId: string, variant: Variant, sets: [number, number][]) {
  const wid = await startWorkout();
  await addExerciseToWorkout(wid, exerciseId);
  await setExerciseVariant(wid, exerciseId, variant);
  const existing = await db.sets.where('workoutId').equals(wid).count();
  for (let i = existing; i < sets.length; i++) await addSet(wid, exerciseId);
  const all = await db.sets.where('workoutId').equals(wid).sortBy('order');
  for (let i = 0; i < all.length; i++)
    if (i < sets.length) await db.sets.update(all[i].id, { weight: sets[i][0], reps: sets[i][1], done: true });
  await finishWorkout(wid);
  const t = Date.now() - day-- * DAY;
  await setWorkoutTimes(wid, t, t + 3600000);
  return wid;
}

describe('variation helpers', () => {
  it('suggests sensible pickers per equipment', () => {
    expect(defaultDims({ name: 'Tricep Pushdown', muscle: 'Triceps', equipment: 'Cable' })).toEqual(['attachment', 'side']);
    expect(defaultDims({ name: 'Lat Pulldown', muscle: 'Back', equipment: 'Cable' })).toEqual(['attachment', 'grip', 'width']);
    expect(defaultDims({ name: 'Bench Press', muscle: 'Chest', equipment: 'Barbell' })).toEqual(['width', 'angle']);
    expect(defaultDims({ name: 'Back Squat', muscle: 'Legs', equipment: 'Barbell' })).toEqual(['stance']);
    expect(defaultDims({ name: 'Pull-up', muscle: 'Back', equipment: 'Bodyweight' })).toEqual(['grip', 'width']);
    expect(defaultDims({ name: 'Incline Bench Press', muscle: 'Chest', equipment: 'Barbell' })).not.toContain('angle');
    expect(defaultDims({ name: 'Dumbbell Bench Press', muscle: 'Chest', equipment: 'Dumbbell' })).not.toContain('side');
  });

  it('only offers options that make sense for the lift', () => {
    const bench = { name: 'Bench Press', muscle: 'Chest', equipment: 'Barbell' };
    expect(sensibleOptions(bench, 'grip')).not.toContain('Hook');
    expect(sensibleOptions({ name: 'Deadlift', muscle: 'Back', equipment: 'Barbell' }, 'grip')).toContain('Hook');
    const dbPress = { name: 'Dumbbell Shoulder Press', muscle: 'Shoulders', equipment: 'Dumbbell' };
    expect(sensibleOptions(dbPress, 'side')).not.toContain('Single-leg');
    expect(sensibleOptions({ name: 'Leg Press', muscle: 'Legs', equipment: 'Machine' }, 'side')).not.toContain('Single-arm');
  });

  it('filters by a single dimension', () => {
    expect(matchesFilter({ width: 'Wide', grip: 'Overhand' }, { width: 'Wide' })).toBe(true);
    expect(matchesFilter({ width: 'Close' }, { width: 'Wide' })).toBe(false);
    expect(matchesFilter({}, {})).toBe(true);
  });

  it('compares and labels variants ignoring blanks and key order', () => {
    expect(sameVariant({ grip: 'Neutral', attachment: 'Rope' }, { attachment: 'Rope', grip: 'Neutral', width: '' })).toBe(true);
    expect(sameVariant({}, undefined)).toBe(true);
    expect(sameVariant({ attachment: 'Rope' }, { attachment: 'Straight bar' })).toBe(false);
    expect(variantLabel({ grip: 'Neutral', attachment: 'Rope' })).toBe('Rope · Neutral');
    expect(cleanVariant({ grip: '' })).toEqual({});
  });

  it('prefers matching sessions and falls back to all', () => {
    const h = [
      { workout: { exerciseVariants: { x: { attachment: 'Rope' } } }, id: 1 },
      { workout: { exerciseVariants: { x: { attachment: 'Straight bar' } } }, id: 2 },
      { workout: {}, id: 3 },
    ];
    expect(pickHistory(h, 'x', { attachment: 'Straight bar' })).toEqual({ sessions: [h[1]], exact: true });
    expect(pickHistory(h, 'x', {})).toEqual({ sessions: [h[2]], exact: true });
    expect(pickHistory(h, 'x', { attachment: 'V-handle' })).toEqual({ sessions: h, exact: false });
    expect(variantsUsed(h, 'x')).toHaveLength(3);
  });
});

describe('variations in workouts', () => {
  let pushdown: string;
  beforeEach(async () => {
    await db.delete();
    await db.open();
    day = 30;
    pushdown = (await db.exercises.where('name').equals('Tricep Pushdown').first())!.id;
  });

  it('carries the last variation over while starting with blank sets', async () => {
    await log(pushdown, { attachment: 'Straight bar' }, [[40, 10], [40, 10]]);
    await log(pushdown, { attachment: 'Rope' }, [[25, 12], [25, 12]]);
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, pushdown);
    expect((await db.workouts.get(wid))?.exerciseVariants?.[pushdown]).toEqual({ attachment: 'Rope' });
    const sets = await db.sets.where('workoutId').equals(wid).sortBy('order');
    expect(sets).toHaveLength(3);
    expect(sets.every((s) => s.weight == null && s.reps == null)).toBe(true);
  });

  it('switching variation keeps entered sets unchanged', async () => {
    await log(pushdown, { attachment: 'Straight bar' }, [[40, 10], [40, 10], [40, 10]]);
    await log(pushdown, { attachment: 'Rope' }, [[25, 12], [25, 12]]);
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, pushdown);
    await setExerciseVariant(wid, pushdown, { attachment: 'Straight bar' });
    let sets = await db.sets.where('workoutId').equals(wid).sortBy('order');
    expect(sets).toHaveLength(3);
    expect(sets.every((s) => s.weight == null && s.reps == null)).toBe(true);

    await db.sets.update(sets[0].id, { weight: 42, reps: 10, done: true });
    await setExerciseVariant(wid, pushdown, { attachment: 'Rope' });
    sets = await db.sets.where('workoutId').equals(wid).sortBy('order');
    expect(sets).toHaveLength(3);
    expect(sets[0]).toMatchObject({ weight: 42, reps: 10, done: true });
    expect(sets.slice(1).every((s) => s.weight == null && s.reps == null)).toBe(true);
    expect((await db.workouts.get(wid))?.exerciseVariants?.[pushdown]).toEqual({ attachment: 'Rope' });
  });

  it('a never-tried variation keeps the current sets and clearing removes it', async () => {
    await log(pushdown, { attachment: 'Rope' }, [[25, 12]]);
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, pushdown);
    const before = await db.sets.where('workoutId').equals(wid).toArray();
    await setExerciseVariant(wid, pushdown, { attachment: 'V-handle' });
    const after = await db.sets.where('workoutId').equals(wid).toArray();
    expect(after.map((s) => s.id)).toEqual(before.map((s) => s.id));
    await setExerciseVariant(wid, pushdown, { attachment: '' });
    expect((await db.workouts.get(wid))?.exerciseVariants?.[pushdown]).toBeUndefined();
    expect(await exerciseHistory(pushdown)).toHaveLength(1);
  });
});
