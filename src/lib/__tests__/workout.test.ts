import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import {
  addExerciseToWorkout,
  addDropStage,
  addSet,
  addWarmupSet,
  deleteWorkoutSet,
  finishWorkout,
  replaceExerciseInWorkout,
  setWorkoutTimes,
  setWorkoutTimingEnabled,
  startWorkout,
  startWorkoutFromTemplate,
  templateFromWorkout,
  toggleWorkoutSuperset,
  workoutHasWeightRepChanges,
} from '../workout';
import { e1rm, exerciseHistory, lastSession, latestTopSets, summarize, volume } from '../stats';
import { weeklyStats } from '../analytics';
import { parseVideo, youtubeId, instagramId } from '../video';
import { workoutDurationMs } from '../workoutTiming';

async function logWorkout(exerciseId: string, sets: [number, number][]) {
  const wid = await startWorkout();
  await addExerciseToWorkout(wid, exerciseId);
  const existing = await db.sets.where('workoutId').equals(wid).sortBy('order');
  for (let i = existing.length; i < sets.length; i++) await addSet(wid, exerciseId);
  const all = await db.sets.where('workoutId').equals(wid).sortBy('order');
  for (let i = 0; i < all.length; i++) {
    if (i < sets.length) await db.sets.update(all[i].id, { weight: sets[i][0], reps: sets[i][1], done: true });
  }
  await finishWorkout(wid);
  return wid;
}

describe('workouts', () => {
  let bench: string;
  beforeEach(async () => {
    await db.delete();
    await db.open();
    bench = (await db.exercises.where('name').equals('Bench Press').first())!.id;
  });

  it('seeds exercises', async () => {
    expect(await db.exercises.count()).toBeGreaterThan(20);
  });

  it('only one active workout at a time', async () => {
    const a = await startWorkout();
    const b = await startWorkout();
    expect(a).toBe(b);
  });

  it('a first-time exercise starts with 3 working sets; warm-ups go on top', async () => {
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    let sets = await db.sets.where('workoutId').equals(wid).sortBy('order');
    expect(sets.map((s) => !!s.warmup)).toEqual([false, false, false]);

    await db.sets.update(sets[0].id, { weight: 100, reps: 5 });
    await addWarmupSet(wid, bench);
    sets = await db.sets.where('workoutId').equals(wid).sortBy('order');
    expect(sets.map((s) => !!s.warmup)).toEqual([true, false, false, false]);
    expect([sets[0].weight, sets[0].reps]).toEqual([50, 5]);
  });

  it('starts new session sets blank while keeping previous results available', async () => {
    await logWorkout(bench, [[60, 10], [70, 8], [80, 5]]);
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    const pre = await db.sets.where('workoutId').equals(wid).sortBy('order');
    expect(pre.map((s) => [s.weight, s.reps, s.done])).toEqual([
      [null, null, false],
      [null, null, false],
      [null, null, false],
    ]);

    const last = await lastSession(bench, wid);
    expect(last?.sets.map((s) => s.weight)).toEqual([60, 70, 80]);
  });

  it('starts a saved plan with its exercise order and set layout, but blank weights and reps', async () => {
    const squat = (await db.exercises.where('name').equals('Back Squat').first())!.id;
    const wid = await startWorkoutFromTemplate({
      id: 'legs',
      name: 'Leg day',
      exerciseIds: [squat, bench],
      setLayouts: {
        [squat]: [true, false, false, false],
        [bench]: [false, false],
      },
    });

    const workout = await db.workouts.get(wid);
    expect(workout?.name).toBe('Leg day');
    expect(workout?.exerciseIds).toEqual([squat, bench]);
    const sets = await db.sets.where('workoutId').equals(wid).toArray();
    expect(sets.filter((set) => set.exerciseId === squat).sort((a, b) => a.order - b.order).map((set) => !!set.warmup))
      .toEqual([true, false, false, false]);
    expect(sets.filter((set) => set.exerciseId === bench)).toHaveLength(2);
    expect(sets.every((set) => set.weight == null && set.reps == null && !set.done)).toBe(true);
  });

  it('applies individual targets even when a plan has the default three-set layout', async () => {
    const wid = await startWorkoutFromTemplate({
      id: 'target-plan', name: 'Targets', exerciseIds: [bench],
      setLayouts: { [bench]: [false, false, false] },
      repTargets: { [bench]: [[{ min: 4, max: 6 }], [null], [{ min: 12, max: 15 }]] },
    });
    const sets = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    expect(sets.map((set) => set.repTarget)).toEqual([{ min: 4, max: 6 }, undefined, { min: 12, max: 15 }]);
  });

  it('creates planned drop stages and counts each stage in workout statistics', async () => {
    const squat = (await db.exercises.where('name').equals('Back Squat').first())!.id;
    const wid = await startWorkoutFromTemplate({
      id: 'superset-drop',
      name: 'Superset and drop set',
      exerciseIds: [bench, squat],
      setLayouts: { [bench]: [false, false], [squat]: [false] },
      dropLayouts: { [bench]: [1, 0], [squat]: [0] },
      supersetPairs: [[bench, squat]],
    });

    const workout = (await db.workouts.get(wid))!;
    expect(workout.supersetPairs).toEqual([[bench, squat]]);
    const benchSets = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    expect(benchSets).toHaveLength(3);
    expect(benchSets[0].dropGroupOrder).toBe(0);
    expect(benchSets[1].dropIndex).toBe(1);

    for (const [index, set] of benchSets.entries()) {
      await db.sets.update(set.id, { weight: 100 - index * 10, reps: 8, done: true });
    }
    const squatSet = await db.sets.where('[workoutId+exerciseId]').equals([wid, squat]).first();
    await db.sets.update(squatSet!.id, { weight: 80, reps: 8, done: true });
    await finishWorkout(wid);

    const sets = await db.sets.where('workoutId').equals(wid).toArray();
    const stats = weeklyStats({
      workouts: [(await db.workouts.get(wid))!],
      sets,
      exercises: await db.exercises.toArray(),
    }, 1)[0];
    expect(stats.sets).toBe(4);
    expect(stats.volume).toBe(volume(sets));
  });

  it('edits drop stages and supersets during a workout without losing other set data', async () => {
    const squat = (await db.exercises.where('name').equals('Back Squat').first())!.id;
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    await addExerciseToWorkout(wid, squat);
    const original = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    await db.sets.update(original[1].id, { reps: 7, repTarget: { min: 6, max: 8 } });
    await toggleWorkoutSuperset(wid, bench, squat);
    expect((await db.workouts.get(wid))?.supersetPairs).toEqual([[bench, squat]]);
    await addDropStage(original[0].id);
    await addDropStage(original[0].id);
    let sets = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    expect(sets.map((set) => set.dropIndex ?? 0)).toEqual([0, 1, 2, 0, 0]);
    await db.sets.update(sets[2].id, { weight: 20, reps: 12 });
    await deleteWorkoutSet(sets[1].id);
    await addWarmupSet(wid, bench);
    sets = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    expect(sets.map((set) => [set.dropGroupOrder, set.dropIndex])).toEqual([
      [undefined, undefined], [1, undefined], [1, 1], [undefined, undefined], [undefined, undefined],
    ]);
    expect(sets[2]).toMatchObject({ weight: 20, reps: 12 });
    expect(sets[3]).toMatchObject({ id: original[1].id, reps: 7, repTarget: { min: 6, max: 8 } });
    await deleteWorkoutSet(sets[1].id);
    expect(await db.sets.get(sets[2].id)).toBeUndefined();
    await toggleWorkoutSuperset(wid, bench, squat);
    expect((await db.workouts.get(wid))?.supersetPairs).toBeUndefined();
  });

  it('preserves independent set and drop-stage rep targets when saving and starting a plan', async () => {
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    let sets = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    await db.sets.update(sets[0].id, { repTarget: { min: 5, max: 7 } });
    await db.sets.update(sets[1].id, { repTarget: { min: 10, max: 12 } });
    await addDropStage(sets[0].id);
    sets = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    await db.sets.update(sets[1].id, { repTarget: { min: 12, max: 15 } });
    const template = templateFromWorkout((await db.workouts.get(wid))!, await db.sets.where('workoutId').equals(wid).toArray(), 'plan', 'Plan');
    expect(template.repTargets?.[bench]).toEqual([
      [{ min: 5, max: 7 }, { min: 12, max: 15 }],
      [{ min: 10, max: 12 }],
      [null],
    ]);
    await finishWorkout(wid);
    const next = await startWorkoutFromTemplate(template);
    const plannedSets = await db.sets.where('[workoutId+exerciseId]').equals([next, bench]).sortBy('order');
    expect(plannedSets.map((set) => set.repTarget)).toEqual([
      { min: 5, max: 7 }, { min: 12, max: 15 }, { min: 10, max: 12 }, undefined,
    ]);
    expect(plannedSets.every((set) => set.reps == null)).toBe(true);
  });

  it('can edit a finished workout when only a drop stage was logged', async () => {
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    const [main] = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    await addDropStage(main.id);
    const sets = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).sortBy('order');
    await db.sets.update(sets[1].id, { reps: 12, weight: 20, done: true });
    await db.sets.update(sets[2].id, { reps: 8, weight: 30, done: true });
    await finishWorkout(wid);
    await deleteWorkoutSet(sets[2].id);
    expect(await db.sets.get(sets[1].id)).toMatchObject({ reps: 12, weight: 20, dropIndex: 1 });
  });

  it('replaces an exercise in the active workout and keeps its logged sets on the replacement', async () => {
    const squat = (await db.exercises.where('name').equals('Back Squat').first())!.id;
    const dumbbellFly = (await db.exercises.where('name').equals('Dumbbell Fly').first())!.id;
    const wid = await startWorkoutFromTemplate({
      id: 'chest-plan',
      name: 'Chest',
      exerciseIds: [bench, squat],
      setLayouts: { [bench]: [false], [squat]: [false] },
      supersetPairs: [[bench, squat]],
    });
    const [benchSet] = await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).toArray();
    await db.sets.update(benchSet.id, { weight: 24, reps: 10, done: true });

    await replaceExerciseInWorkout(wid, bench, dumbbellFly);

    const workout = (await db.workouts.get(wid))!;
    expect(workout.exerciseIds).toEqual([dumbbellFly, squat]);
    expect(workout.supersetPairs).toEqual([[dumbbellFly, squat]]);
    expect(await db.sets.where('[workoutId+exerciseId]').equals([wid, bench]).count()).toBe(0);
    expect(await db.sets.where('[workoutId+exerciseId]').equals([wid, dumbbellFly]).toArray()).toMatchObject([
      { weight: 24, reps: 10, done: true },
    ]);
  });

  it('finishing drops unchecked sets and records duration', async () => {
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    await addSet(wid, bench);
    const [first] = await db.sets.where('workoutId').equals(wid).sortBy('order');
    await db.sets.update(first.id, { weight: 100, reps: 3, done: true });
    await finishWorkout(wid);
    const w = await db.workouts.get(wid);
    expect(w?.endedAt).toBeGreaterThanOrEqual(w!.startedAt);
    expect(await db.sets.where('workoutId').equals(wid).count()).toBe(1);
  });

  it('saves an optional note when a workout is finished', async () => {
    const wid = await startWorkout();
    await finishWorkout(wid, { notes: 'Felt strong today.' });

    expect((await db.workouts.get(wid))?.notes).toBe('Felt strong today.');
  });

  it('counts only the intervals when workout timing is enabled', async () => {
    const wid = await startWorkout();
    const startedAt = (await db.workouts.get(wid))!.startedAt;
    await setWorkoutTimingEnabled(wid, false, startedAt + 1000);
    await setWorkoutTimingEnabled(wid, true, startedAt + 5000);

    const resumed = (await db.workouts.get(wid))!;
    expect(workoutDurationMs(resumed, startedAt + 9000)).toBe(5000);

    await setWorkoutTimingEnabled(wid, false, startedAt + 11000);
    expect(workoutDurationMs((await db.workouts.get(wid))!, startedAt + 20000)).toBe(7000);
  });

  it('asks before reusing previous weight and reps when the workout is unchanged', async () => {
    const previousId = await logWorkout(bench, [[60, 10], [70, 8], [80, 5]]);
    const previous = (await db.workouts.get(previousId))!;
    await setWorkoutTimes(previousId, previous.startedAt - 60_000, previous.endedAt! - 60_000);

    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    expect(await workoutHasWeightRepChanges(wid)).toBe(false);

    const current = await db.sets.where('workoutId').equals(wid).sortBy('order');
    await db.sets.update(current[0].id, { weight: 60, reps: 10 });
    expect(await workoutHasWeightRepChanges(wid)).toBe(false);
    await db.sets.update(current[0].id, { weight: 61 });
    expect(await workoutHasWeightRepChanges(wid)).toBe(true);

    await db.sets.update(current[0].id, { weight: null, reps: null });
    await finishWorkout(wid, { unchangedSets: 'copy-previous', preserveExerciseIds: true });
    const finished = await db.sets.where('workoutId').equals(wid).sortBy('order');
    expect(finished.map(({ weight, reps, done }) => [weight, reps, done])).toEqual([
      [60, 10, true],
      [70, 8, true],
      [80, 5, true],
    ]);
  });

  it('completes an unchanged workout without counting its previous sets when declined', async () => {
    const previousId = await logWorkout(bench, [[60, 10], [70, 8], [80, 5]]);
    const previous = (await db.workouts.get(previousId))!;
    await setWorkoutTimes(previousId, previous.startedAt - 60_000, previous.endedAt! - 60_000);

    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    await finishWorkout(wid, { unchangedSets: 'discard', preserveExerciseIds: true });

    const workout = (await db.workouts.get(wid))!;
    expect(workout.endedAt).toBeGreaterThanOrEqual(workout.startedAt);
    expect(workout.exerciseIds).toEqual([bench]);
    expect(await db.sets.where('workoutId').equals(wid).count()).toBe(0);
    expect(await exerciseHistory(bench)).toHaveLength(1);
  });

  it('filled-in sets count as done without ticking them', async () => {
    const wid = await startWorkout();
    await addExerciseToWorkout(wid, bench);
    const [a, b] = await db.sets.where('workoutId').equals(wid).sortBy('order');
    await db.sets.update(a.id, { weight: 100, reps: 5 });
    await db.sets.update(b.id, { weight: 100, reps: 4 });
    await finishWorkout(wid);
    const saved = await db.sets.where('workoutId').equals(wid).sortBy('order');
    expect(saved.map((s) => [s.weight, s.reps, s.done])).toEqual([
      [100, 5, true],
      [100, 4, true],
    ]);
    expect((await db.workouts.get(wid))?.exerciseIds).toEqual([bench]);
  });

  it('summarises bests and latest top sets', async () => {
    await logWorkout(bench, [[80, 5]]);
    await logWorkout(bench, [[85, 3], [75, 8]]);
    const hist = await exerciseHistory(bench);
    expect(hist).toHaveLength(2);
    const sum = summarize(hist)!;
    expect(sum.bestWeight?.weight).toBe(85);
    expect(sum.bestE1rm?.value).toBeCloseTo(e1rm(75, 8));
    const latest = await latestTopSets();
    expect(latest.get(bench)?.set.weight).toBe(85);
  });
});

describe('video urls', () => {
  it('parses YouTube and Instagram links', () => {
    expect(youtubeId('https://youtube.com/shorts/abcDEF12345?si=x')).toBe('abcDEF12345');
    expect(youtubeId('https://www.youtube.com/watch?v=abcDEF12345')).toBe('abcDEF12345');
    expect(youtubeId('https://youtu.be/abcDEF12345')).toBe('abcDEF12345');
    expect(instagramId('https://www.instagram.com/reel/C1a2B3c4D5e/?igsh=x')).toBe('C1a2B3c4D5e');
    expect(parseVideo('https://youtube.com/shorts/abcDEF12345').vertical).toBe(true);
    expect(parseVideo('https://example.com/x').embedUrl).toBeNull();
  });
});
