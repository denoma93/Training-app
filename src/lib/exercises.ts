import { db, uid, type Exercise, type VideoRef } from './db';

export async function findExerciseByName(name: string): Promise<Exercise | undefined> {
  const n = name.trim().toLowerCase();
  return db.exercises.filter((e) => e.name.trim().toLowerCase() === n).first();
}

/** Adds an exercise to "My exercises" (or updates the existing one with the same name). Returns its id. */
export async function upsertExercise(input: {
  name: string;
  muscle: string;
  equipment?: string;
  video?: VideoRef | null;
  favorite?: boolean;
}): Promise<string> {
  const existing = await findExerciseByName(input.name);
  if (existing) {
    const patch: Partial<Exercise> = {};
    if (input.video && !existing.videos.some((v) => v.url === input.video!.url)) {
      patch.videos = [...existing.videos, input.video];
    }
    if (input.favorite) patch.favorite = true;
    if (Object.keys(patch).length) await db.exercises.update(existing.id, patch);
    return existing.id;
  }
  const id = uid();
  await db.exercises.add({
    id,
    name: input.name.trim(),
    muscle: input.muscle,
    equipment: input.equipment,
    videos: input.video ? [input.video] : [],
    favorite: input.favorite || undefined,
    createdAt: Date.now(),
  });
  return id;
}

export function toggleFavorite(ex: Exercise) {
  return db.exercises.update(ex.id, { favorite: !ex.favorite });
}
