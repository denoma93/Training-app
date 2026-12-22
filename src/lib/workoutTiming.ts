import type { Workout } from './db';

type TimedWorkout = Pick<
  Workout,
  'startedAt' | 'endedAt' | 'timingEnabled' | 'timingStartedAt' | 'timedDurationMs'
>;

export const EXERCISE_TRANSITION_REST_SECONDS = 5 * 60;

export function exerciseTransitionRestSeconds(
  timingEnabled: boolean,
  exerciseComplete: boolean,
  hasNextExercise: boolean,
): number | null {
  return timingEnabled && exerciseComplete && hasNextExercise
    ? EXERCISE_TRANSITION_REST_SECONDS
    : null;
}

export function workoutDurationMs(workout: TimedWorkout, now = Date.now()): number {
  const recorded = Math.max(0, workout.timedDurationMs ?? 0);
  if (workout.endedAt != null) {
    if (workout.timedDurationMs != null) return recorded;
    return workout.timingEnabled === false ? recorded : Math.max(0, workout.endedAt - workout.startedAt);
  }
  if (workout.timingEnabled === false) return recorded;
  return recorded + Math.max(0, now - (workout.timingStartedAt ?? workout.startedAt));
}
