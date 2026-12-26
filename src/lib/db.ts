import Dexie, { type EntityTable } from 'dexie';
import { SEED_EXERCISES } from './seed';

export type VideoPlatform = 'youtube' | 'instagram' | 'other';

export interface VideoRef {
  url: string;
  platform: VideoPlatform;
  title?: string;
}

export interface Exercise {
  id: string;
  name: string;
  muscle: string;
  /** Specific muscle region an exercise targets, when manually selected. */
  targetHead?: string;
  equipment?: string;
  notes?: string;
  videos: VideoRef[];
  favorite?: boolean;
  /** Progression settings: target rep range and weight step. */
  repMin?: number;
  repMax?: number;
  increment?: number;
  /** Variation pickers shown for this exercise (grip, attachment…). Unset = guessed from equipment/name. */
  variationDims?: string[];
  /** User-added options per variation, e.g. { attachment: ['Single rope'] }. */
  customVariants?: Record<string, string[]>;
  createdAt: number;
}

export interface Workout {
  id: string;
  name?: string;
  startedAt: number;
  /** undefined while the workout is in progress */
  endedAt?: number;
  timingEnabled?: boolean;
  timingStartedAt?: number;
  /** Time accumulated while timing was enabled; finalized when the workout ends. */
  timedDurationMs?: number;
  /** The timer was disabled at least once during this workout. */
  timingPaused?: boolean;
  /** Adjacent exercise pairs that form supersets. */
  supersetPairs?: [string, string][];
  /** order of exercises as they were added to the session */
  exerciseIds: string[];
  notes?: string;
  /** Per-exercise notes for this session, keyed by exerciseId. */
  exerciseNotes?: Record<string, string>;
  /** Per-exercise variation for this session (grip, attachment…), keyed by exerciseId. */
  exerciseVariants?: Record<string, Record<string, string>>;
}

export interface WorkoutTemplate {
  id: string;
  name: string;
  exerciseIds: string[];
  /** Set order and warm-up markers, keyed by exercise id. */
  setLayouts: Record<string, boolean[]>;
  /** Number of additional drop stages per planned set, aligned with setLayouts. */
  dropLayouts?: Record<string, number[]>;
  /** Targets by exercise, main-set index, then stage (main set first). Null uses the exercise default. */
  repTargets?: Record<string, (RepTarget | null)[][]>;
  /** Adjacent exercise pairs that form supersets. */
  supersetPairs?: [string, string][];
  exerciseVariants?: Record<string, Record<string, string>>;
}

export interface RepTarget {
  min: number;
  max: number;
}

export interface WorkoutSet {
  id: string;
  workoutId: string;
  exerciseId: string;
  /** position within the exercise in this workout */
  order: number;
  /** Links a planned set and its drop stages; order is the logical set index. */
  dropGroupOrder?: number;
  /** 1-based index for additional drop stages; the main set has no index. */
  dropIndex?: number;
  dropGroupId?: string;
  weight: number | null;
  reps: number | null;
  /** An individual target; the exercise's default applies when unset. */
  repTarget?: RepTarget;
  done: boolean;
  warmup?: boolean;
  /** Rate of perceived exertion, 6–10 */
  rpe?: number;
  note?: string;
  /** timestamp of the workout start, denormalised so history queries are a single index scan */
  performedAt: number;
}

/** A video the user recorded or picked for an exercise. Stored only in this browser's IndexedDB (not in backups). */
export interface Clip {
  id: string;
  exerciseId: string;
  file: Blob;
  name: string;
  /** Set it was attached to, if any. */
  setId?: string;
  createdAt: number;
}

export interface Setting {
  key: string;
  value: unknown;
}

export const db = new Dexie('training-app') as Dexie & {
  exercises: EntityTable<Exercise, 'id'>;
  workouts: EntityTable<Workout, 'id'>;
  sets: EntityTable<WorkoutSet, 'id'>;
  settings: EntityTable<Setting, 'key'>;
  clips: EntityTable<Clip, 'id'>;
};

db.version(1).stores({
  exercises: 'id, name, muscle',
  workouts: 'id, startedAt, endedAt',
  sets: 'id, workoutId, exerciseId, [exerciseId+performedAt], [workoutId+exerciseId]',
  settings: 'key',
});

db.version(2).stores({ clips: 'id, exerciseId' });

db.on('populate', async (tx) => {
  const now = Date.now();
  await tx.table('exercises').bulkAdd(
    SEED_EXERCISES.map((e, i) => ({ ...e, id: uid(), videos: [], createdAt: now + i })),
  );
});

export function uid(): string {
  return crypto.randomUUID();
}
