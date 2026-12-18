import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { addExerciseToWorkout, addSet, addWarmupSet, finishWorkout, startWorkout, startWorkoutFromTemplate } from '../workout';
import { e1rm, exerciseHistory, lastSession, latestTopSets, summarize } from '../stats';
import { parseVideo, youtubeId, instagramId } from '../video';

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
