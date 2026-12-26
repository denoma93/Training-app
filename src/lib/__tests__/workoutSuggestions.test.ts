import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { getWorkoutLibrary, saveWorkoutToLibrary } from '../weeklyPlan';
import { prepareWorkoutSuggestion, WORKOUT_SUGGESTIONS } from '../workoutSuggestions';

describe('workout suggestions', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('prepares each suggestion using existing exercises without saving a workout', async () => {
    const exercises = await db.exercises.toArray();
    for (const suggestion of WORKOUT_SUGGESTIONS) {
      const { workout, newExercises } = prepareWorkoutSuggestion(suggestion, exercises);
      expect(workout.exerciseIds.map((id) => exercises.find((exercise) => exercise.id === id)?.name)).toEqual([...suggestion.exercises]);
      expect(workout.exerciseIds.every((id) => workout.setLayouts[id].length === 3)).toBe(true);
      expect(newExercises).toEqual([]);
    }
    expect(await getWorkoutLibrary()).toEqual([]);
  });

  it('stages missing exercises and saves only those still in the workout', async () => {
    const missing = await db.exercises.where('name').anyOf(['Bench Press', 'Lat Pulldown']).toArray();
    await db.exercises.bulkDelete(missing.map((exercise) => exercise.id));
    const { workout, newExercises } = prepareWorkoutSuggestion(WORKOUT_SUGGESTIONS[0], await db.exercises.toArray());
    expect(newExercises.map((exercise) => exercise.name)).toEqual(['Bench Press', 'Lat Pulldown']);
    expect(await db.exercises.where('name').equals('Bench Press').count()).toBe(0);

    workout.exerciseIds = workout.exerciseIds.filter((id) => id !== newExercises[1].id);
    await saveWorkoutToLibrary(workout, newExercises);
    expect((await db.exercises.where('name').equals('Bench Press').first())?.id).toBe(newExercises[0].id);
    expect(await db.exercises.where('name').equals('Lat Pulldown').count()).toBe(0);
    expect(await getWorkoutLibrary()).toMatchObject([{ id: workout.id, exerciseIds: workout.exerciseIds }]);
  });

  it('does not save anything if a missing exercise was added while editing', async () => {
    const original = await db.exercises.where('name').equals('Bench Press').first();
    if (!original) throw new Error('Missing seed exercise.');
    await db.exercises.delete(original.id);
    const { workout, newExercises } = prepareWorkoutSuggestion(WORKOUT_SUGGESTIONS[0], await db.exercises.toArray());
    await db.exercises.add(original);
    await expect(saveWorkoutToLibrary(workout, newExercises)).rejects.toThrow(/Reopen this suggestion/);
    expect(await getWorkoutLibrary()).toEqual([]);
    expect(await db.exercises.where('name').equals('Bench Press').count()).toBe(1);
  });
});
