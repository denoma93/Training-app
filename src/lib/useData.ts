import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import type { Data } from './analytics';

/** All workouts, sets and exercises, live. */
export function useAllData(): Data | undefined {
  return useLiveQuery(async () => {
    const [workouts, sets, exercises] = await Promise.all([db.workouts.toArray(), db.sets.toArray(), db.exercises.toArray()]);
    return { workouts, sets, exercises };
  }, []);
}
