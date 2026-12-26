import { uid, type Exercise, type WorkoutTemplate } from './db';
import { SEED_EXERCISES } from './seed';

export const WORKOUT_SUGGESTIONS = [
  {
    name: 'Upper body',
    description: 'Chest, back, shoulders and arms',
    exercises: ['Bench Press', 'Lat Pulldown', 'Dumbbell Shoulder Press', 'Seated Cable Row', 'Dumbbell Curl', 'Tricep Pushdown'],
  },
  {
    name: 'Lower body',
    description: 'Legs and glutes',
    exercises: ['Back Squat', 'Romanian Deadlift', 'Leg Press', 'Leg Curl', 'Hip Thrust', 'Calf Raise'],
  },
  {
    name: 'Full body',
    description: 'A mix of upper and lower body',
    exercises: ['Back Squat', 'Bench Press', 'Romanian Deadlift', 'Lat Pulldown', 'Dumbbell Shoulder Press', 'Cable Crunch'],
  },
] as const;

export function prepareWorkoutSuggestion(
  suggestion: typeof WORKOUT_SUGGESTIONS[number],
  exercises: Exercise[],
): { workout: WorkoutTemplate; newExercises: Exercise[] } {
  const newExercises: Exercise[] = [];
  const selected = suggestion.exercises.map((name) => {
    const seed = SEED_EXERCISES.find((item) => item.name === name);
    if (!seed) throw new Error(`Suggested exercise "${name}" is not available.`);
    const matches = exercises.filter((exercise) =>
      exercise.name.trim().toLowerCase() === seed.name.toLowerCase() &&
      exercise.muscle.trim().toLowerCase() === seed.muscle.toLowerCase(),
    );
    const existing = matches.find((exercise) => exercise.equipment === seed.equipment) ?? matches[0];
    if (existing) return existing;
    const created: Exercise = { ...seed, id: uid(), videos: [], createdAt: Date.now() };
    newExercises.push(created);
    return created;
  });
  return {
    workout: {
      id: uid(),
      name: suggestion.name,
      exerciseIds: selected.map((exercise) => exercise.id),
      setLayouts: Object.fromEntries(selected.map((exercise) => [exercise.id, [false, false, false]])),
    },
    newExercises,
  };
}
