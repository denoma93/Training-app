import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { searchCatalog } from '../catalog';
import { findExerciseByName, upsertExercise } from '../exercises';

describe('catalog search', () => {
  it('matches word prefixes, aliases and muscle filter', () => {
    expect(searchCatalog('landmine').map((e) => e.name)).toContain('Landmine Press');
    expect(searchCatalog('rdl').map((e) => e.name)).toContain('Dumbbell Romanian Deadlift');
    expect(searchCatalog('incl curl').map((e) => e.name)).toEqual(['Incline Dumbbell Curl']);
    expect(searchCatalog('', 'Core').every((e) => e.muscle === 'Core')).toBe(true);
  });
});

describe('upsertExercise', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('adds a new exercise with video and favorite', async () => {
    const id = await upsertExercise({
      name: 'Landmine Press',
      muscle: 'Shoulders',
      video: { url: 'https://www.youtube.com/shorts/abc', platform: 'youtube' },
      favorite: true,
    });
    const ex = await db.exercises.get(id);
    expect(ex?.favorite).toBe(true);
    expect(ex?.videos).toHaveLength(1);
  });

  it('reuses an existing exercise (case-insensitive) and appends the video once', async () => {
    const bench = await findExerciseByName('bench press');
    const video = { url: 'https://www.youtube.com/shorts/xyz', platform: 'youtube' as const };
    const id1 = await upsertExercise({ name: 'BENCH PRESS', muscle: 'Chest', video });
    const id2 = await upsertExercise({ name: 'Bench Press', muscle: 'Chest', video, favorite: true });
    expect(id1).toBe(bench!.id);
    expect(id2).toBe(bench!.id);
    const ex = await db.exercises.get(bench!.id);
    expect(ex?.videos).toHaveLength(1);
    expect(ex?.favorite).toBe(true);
  });
});
