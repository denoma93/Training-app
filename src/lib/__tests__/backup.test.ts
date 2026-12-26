import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { autoSnapshot, backupData, importBackup, listSnapshots, parseBackup, restoreSnapshot, takeSnapshot } from '../backup';
import { MAX_DROP_STAGES } from '../dropSets';
import { exerciseHistory } from '../stats';
import { addExerciseToWorkout, deleteWorkout, finishWorkout, startWorkout, startWorkoutFromTemplate } from '../workout';

async function logOne() {
  const bench = (await db.exercises.where('name').equals('Bench Press').first())!;
  const wid = await startWorkout();
  await addExerciseToWorkout(wid, bench.id);
  const [s] = await db.sets.where('workoutId').equals(wid).toArray();
  await db.sets.update(s.id, { weight: 80, reps: 8, done: true });
  await finishWorkout(wid);
  return wid;
}

describe('backups & snapshots', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('finishing a workout takes a snapshot that can undo a deletion', async () => {
    const wid = await logOne();
    expect((await listSnapshots())[0].reason).toBe('Workout finished');
    await deleteWorkout(wid);
    expect(await db.workouts.count()).toBe(0);
    const snaps = await listSnapshots();
    expect(snaps[0].reason).toBe('Before deleting a workout');
    await restoreSnapshot(snaps[0].id!);
    expect(await db.workouts.get(wid)).toBeTruthy();
    // Restoring over existing data snapshots it first, so a restore can be undone too.
    await restoreSnapshot(snaps[0].id!);
    expect((await listSnapshots())[0].reason).toBe('Before restore');
  });

  it('round-trips a backup file and keeps the API key out of it', async () => {
    await db.settings.put({ key: 'youtubeApiKey', value: 'SECRET' });
    const coachChanges = { '2026-12-07': 'Reduce volume on leg day' };
    const workoutTemplates = [{
      id: 'legs',
      name: 'Leg day',
      exerciseIds: ['squat'],
      setLayouts: { squat: [true, false, false] },
    }];
    await db.settings.put({ key: 'coachChanges', value: coachChanges });
    await db.settings.put({ key: 'workoutTemplates', value: workoutTemplates });
    await logOne();
    const data = await backupData();
    expect(JSON.stringify(data)).not.toContain('SECRET');
    const file = new File([JSON.stringify(data)], 'b.json');
    await db.workouts.clear();
    await db.settings.delete('coachChanges');
    await db.settings.delete('workoutTemplates');
    const r = await importBackup(file);
    expect(r.workouts).toBe(1);
    expect(await db.workouts.count()).toBe(1);
    expect((await db.settings.get('youtubeApiKey'))?.value).toBe('SECRET'); // device setting untouched
    expect((await db.settings.get('coachChanges'))?.value).toEqual(coachChanges);
    expect((await db.settings.get('workoutTemplates'))?.value).toEqual(workoutTemplates);
  });

  it('preserves superset and drop-stage metadata in backups', async () => {
    const bench = (await db.exercises.where('name').equals('Bench Press').first())!.id;
    const squat = (await db.exercises.where('name').equals('Back Squat').first())!.id;
    const workoutId = await startWorkoutFromTemplate({
      id: 'superset-drop',
      name: 'Superset and drop set',
      exerciseIds: [bench, squat],
      setLayouts: { [bench]: [false], [squat]: [false] },
      dropLayouts: { [bench]: [2], [squat]: [0] },
      repTargets: { [bench]: [[{ min: 5, max: 7 }, { min: 10, max: 12 }, null]] },
      supersetPairs: [[bench, squat]],
    });

    const restored = parseBackup(await backupData());
    expect(restored.workouts.find((workout) => workout.id === workoutId)?.supersetPairs).toEqual([[bench, squat]]);
    const dropSets = restored.sets.filter((set) => set.exerciseId === bench).sort((a, b) => a.order - b.order);
    expect(dropSets.map((set) => set.dropIndex)).toEqual([undefined, 1, 2]);
    expect(dropSets.map((set) => set.repTarget)).toEqual([{ min: 5, max: 7 }, { min: 10, max: 12 }, undefined]);
    expect(dropSets.every((set) => set.dropGroupId)).toBe(true);
  });

  it('drops invalid superset and drop-stage metadata when parsing backups', async () => {
    const bench = (await db.exercises.where('name').equals('Bench Press').first())!.id;
    const squat = (await db.exercises.where('name').equals('Back Squat').first())!.id;
    await startWorkoutFromTemplate({
      id: 'invalid-superset-drop',
      name: 'Invalid metadata',
      exerciseIds: [bench, squat],
      setLayouts: { [bench]: [false], [squat]: [false] },
      dropLayouts: { [bench]: [1], [squat]: [0] },
      supersetPairs: [[bench, squat]],
    });

    const data = await backupData();
    data.workouts[0].supersetPairs = [['missing', bench]];
    const invalidDrop = data.sets.find((set) => set.dropIndex === 1)!;
    invalidDrop.dropIndex = MAX_DROP_STAGES + 1;

    const restored = parseBackup(data);
    expect(restored.workouts[0].supersetPairs).toBeUndefined();
    expect(restored.sets.some((set) => set.id === invalidDrop.id)).toBe(false);
  });

  it('rejects files that are not backups', async () => {
    await expect(importBackup(new File(['{"hello":1}'], 'x.json'))).rejects.toThrow(/backup/);
    await expect(importBackup(new File(['not json'], 'x.json'))).rejects.toThrow(/backup/);
  });

  it('daily snapshot only once per ~day and keeps at most 14', async () => {
    await logOne();
    const before = (await listSnapshots()).length;
    await autoSnapshot();
    expect((await listSnapshots()).length).toBe(before); // recent one exists
    for (let i = 0; i < 20; i++) await takeSnapshot('test');
    expect((await listSnapshots()).length).toBe(14);
  });

  it('merging onto a new phone matches exercises by name instead of duplicating them', async () => {
    const oldBench = (await db.exercises.where('name').equals('Bench Press').first())!.id;
    await logOne();
    const json = JSON.stringify(await backupData());
    const exerciseCount = await db.exercises.count();

    // New phone: built-in exercises get fresh ids, and a workout was already logged here.
    await db.delete();
    await db.open();
    const newBench = (await db.exercises.where('name').equals('Bench Press').first())!.id;
    expect(newBench).not.toBe(oldBench);
    await logOne();

    const r = await importBackup(json, 'merge');
    expect(r.workouts).toBe(1);
    expect(await db.exercises.count()).toBe(exerciseCount);
    expect(await db.workouts.count()).toBe(2);
    expect(await exerciseHistory(newBench)).toHaveLength(2);
    expect(await db.sets.where('exerciseId').equals(oldBench).count()).toBe(0);
  });

  it('merge never creates a second in-progress workout', async () => {
    await startWorkout();
    const json = JSON.stringify(await backupData());
    await db.workouts.clear();
    await startWorkout();
    const r = await importBackup(json, 'merge');
    expect(r.skipped).toBe(1);
    expect(await db.workouts.filter((w) => w.endedAt == null).count()).toBe(1);
  });

  it('repairs damaged backups instead of failing the whole restore', () => {
    const d = parseBackup(
      '﻿' +
        JSON.stringify({
          app: 'training-app',
          exercises: [{ id: 'e', name: 'X' }, { name: 'no id' }],
          workouts: [{ id: 'w', startedAt: 5, endedAt: 9 }],
          sets: [
            { id: 's', workoutId: 'w', exerciseId: 'e', weight: 10, reps: 5, done: true, performedAt: 123 },
            { id: 'orphan', workoutId: 'gone', exerciseId: 'e' },
          ],
        }),
    );
    expect(d.exercises).toHaveLength(1);
    expect(d.exercises[0].videos).toEqual([]);
    expect(d.sets.map((x) => x.id)).toEqual(['s']);
    expect(d.sets[0].performedAt).toBe(5); // re-derived from the workout so history finds it
  });
});
