import Dexie, { type EntityTable } from 'dexie';
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Exercise, type Setting, type Workout, type WorkoutSet } from './db';
import { setSetting } from './settings';
import { MAX_DROP_STAGES } from './dropSets';
import { validSupersetPairs, type SupersetPair } from './supersets';

const VERSION = 1;
/** Fixed name so saving to the same Files folder replaces the previous backup. */
export const BACKUP_FILENAME = 'DsBodyFitSplit-backup.json';

export interface BackupData {
  app: 'training-app';
  version: number;
  exportedAt: string;
  exercises: Exercise[];
  workouts: Workout[];
  sets: WorkoutSet[];
  settings: Setting[];
}

export interface RestoreResult {
  exercises: number;
  workouts: number;
  sets: number;
  /** Unfinished workouts left out of a merge because one is already in progress here. */
  skipped: number;
}

// Settings that belong to this device and shouldn't travel in backups.
const LOCAL_ONLY = new Set(['youtubeApiKey', 'lastBackupAt', 'backupSnoozeUntil']);

export async function backupData(): Promise<BackupData> {
  return db.transaction('r', [db.exercises, db.workouts, db.sets, db.settings], async () => ({
    app: 'training-app' as const,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    exercises: await db.exercises.toArray(),
    workouts: await db.workouts.toArray(),
    sets: await db.sets.toArray(),
    settings: (await db.settings.toArray()).filter((s) => !LOCAL_ONLY.has(s.key)),
  }));
}

export function backupFile(data: BackupData): File {
  return new File([JSON.stringify(data)], BACKUP_FILENAME, { type: 'application/json' });
}

export async function exportBackup(): Promise<Blob> {
  return backupFile(await backupData());
}

/**
 * Parse and sanity-check a backup. Malformed rows are dropped instead of failing the whole restore,
 * and the denormalised `performedAt` is re-derived so restored sets always show up in history.
 */
export function parseBackup(input: unknown): BackupData {
  let data: any = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input.replace(/^\uFEFF/, '').trim());
    } catch {
      throw new Error("This doesn't look like a D's BodyFit Split backup file (it isn't valid JSON).");
    }
  }
  if (data?.app !== 'training-app' || !Array.isArray(data.exercises)) {
    throw new Error("This doesn't look like a D's BodyFit Split backup file.");
  }
  const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

  const exercises: Exercise[] = data.exercises
    .filter((e: any) => str(e?.id) && str(e?.name))
    .map((e: any) => ({ ...e, muscle: e.muscle ?? 'Other', videos: arr(e.videos), createdAt: num(e.createdAt) ? e.createdAt : 0 }));
  const workouts: Workout[] = arr(data.workouts)
    .filter((w: any) => str(w?.id) && num(w?.startedAt))
    .map((w: any) => {
      const exerciseIds = arr(w.exerciseIds).filter(str);
      const supersetPairs: SupersetPair[] | undefined = Array.isArray(w.supersetPairs)
        ? w.supersetPairs.flatMap((pair: any) =>
          Array.isArray(pair) && pair.length === 2 && str(pair[0]) && str(pair[1])
            ? [[pair[0], pair[1]]]
            : [],
        )
        : undefined;
      return {
        ...w,
        endedAt: num(w.endedAt) ? w.endedAt : undefined,
        exerciseIds,
        supersetPairs: supersetPairs && validSupersetPairs(exerciseIds, supersetPairs) ? supersetPairs : undefined,
      };
    });
  const startOf = new Map(workouts.map((w) => [w.id, w.startedAt]));
  const sets: WorkoutSet[] = arr(data.sets)
    .filter((x: any) => str(x?.id) && str(x?.exerciseId) && startOf.has(x?.workoutId))
    .flatMap((x: any) => {
      const dropGroupId = str(x.dropGroupId) ? x.dropGroupId : undefined;
      const dropGroupOrder = num(x.dropGroupOrder) && Number.isInteger(x.dropGroupOrder) && x.dropGroupOrder >= 0
        ? x.dropGroupOrder
        : undefined;
      const dropIndex = num(x.dropIndex) && Number.isInteger(x.dropIndex) && x.dropIndex > 0 && x.dropIndex <= MAX_DROP_STAGES
        ? x.dropIndex
        : undefined;
      const hasDropMetadata = x.dropGroupId != null || x.dropGroupOrder != null || x.dropIndex != null;
      const hasDropGroup = dropGroupId !== undefined && dropGroupOrder !== undefined;
      if (hasDropMetadata && (!hasDropGroup || (x.dropIndex != null && dropIndex === undefined))) return [];
      return [{
        ...x,
        order: num(x.order) ? x.order : 0,
        weight: num(x.weight) ? x.weight : null,
        reps: num(x.reps) ? x.reps : null,
        done: !!x.done,
        dropGroupId: hasDropGroup ? dropGroupId : undefined,
        dropGroupOrder: hasDropGroup ? dropGroupOrder : undefined,
        dropIndex: hasDropGroup ? dropIndex : undefined,
        performedAt: startOf.get(x.workoutId)!,
      }];
    });
  const settings: Setting[] = arr(data.settings).filter((x: any) => str(x?.key) && !LOCAL_ONLY.has(x.key));
  return { app: 'training-app', version: num(data.version) ? data.version : 1, exportedAt: str(data.exportedAt) ? data.exportedAt : '', exercises, workouts, sets, settings };
}

const norm = (name: string) => name.trim().toLowerCase();

/**
 * - `replace`: wipe exercises/workouts/sets and restore the backup exactly.
 * - `merge`: keep everything here and add the backup's history. Exercises are matched by id, then by
 *   name, so restoring onto a new phone (whose built-in exercises got new ids) doesn't create
 *   duplicate exercises or history attached to the wrong ones.
 */
async function restoreData(input: unknown, mode: 'replace' | 'merge' = 'replace'): Promise<RestoreResult> {
  const data = parseBackup(input);
  let skipped = 0;
  let setCount = data.sets.length;
  await db.transaction('rw', [db.exercises, db.workouts, db.sets, db.settings], async () => {
    if (mode === 'replace') {
      await Promise.all([db.exercises.clear(), db.workouts.clear(), db.sets.clear()]);
      await db.exercises.bulkPut(data.exercises);
      await db.workouts.bulkPut(data.workouts);
      await db.sets.bulkPut(data.sets);
      if (data.settings.length) await db.settings.bulkPut(data.settings);
      return;
    }

    const local = await db.exercises.toArray();
    const byId = new Map(local.map((e) => [e.id, e]));
    const byName = new Map(local.map((e) => [norm(e.name), e]));
    const idMap = new Map<string, string>();
    const exercises: Exercise[] = [];
    for (const e of data.exercises) {
      const match = byId.get(e.id) ?? byName.get(norm(e.name));
      if (!match) {
        idMap.set(e.id, e.id);
        exercises.push(e);
        byName.set(norm(e.name), e);
        continue;
      }
      idMap.set(e.id, match.id);
      const videos = [...match.videos];
      for (const v of e.videos) if (!videos.some((x) => x.url === v.url)) videos.push(v);
      const customVariants = { ...e.customVariants };
      for (const [k, opts] of Object.entries(match.customVariants ?? {}))
        customVariants[k] = [...new Set([...(customVariants[k] ?? []), ...opts])];
      exercises.push({
        ...e,
        ...match,
        notes: match.notes || e.notes,
        equipment: match.equipment || e.equipment,
        variationDims: match.variationDims ?? e.variationDims,
        customVariants: Object.keys(customVariants).length ? customVariants : undefined,
        videos,
      });
    }
    await db.exercises.bulkPut(exercises);
    const mapEx = (id: string) => idMap.get(id) ?? id;

    const localActive = await db.workouts.filter((w) => w.endedAt == null).first();
    const skip = new Set<string>();
    const workouts: Workout[] = [];
    for (const w of data.workouts) {
      if (w.endedAt == null && localActive && localActive.id !== w.id) {
        skip.add(w.id);
        continue;
      }
      const exerciseNotes = w.exerciseNotes
        ? Object.fromEntries(Object.entries(w.exerciseNotes).map(([k, v]) => [mapEx(k), v]))
        : undefined;
      const exerciseVariants = w.exerciseVariants
        ? Object.fromEntries(Object.entries(w.exerciseVariants).map(([k, v]) => [mapEx(k), v]))
        : undefined;
      workouts.push({ ...w, exerciseIds: [...new Set(w.exerciseIds.map(mapEx))], exerciseNotes, exerciseVariants });
    }
    skipped = skip.size;
    await db.workouts.bulkPut(workouts);
    const sets = data.sets.filter((x) => !skip.has(x.workoutId)).map((x) => ({ ...x, exerciseId: mapEx(x.exerciseId) }));
    await db.sets.bulkPut(sets);
    setCount = sets.length;
  });
  return { exercises: data.exercises.length, workouts: data.workouts.length - skipped, sets: setCount, skipped };
}

/** Restore from a file, pasted text or an already-parsed backup. Snapshots first so it can be undone. */
export async function importBackup(
  input: File | string | BackupData,
  mode: 'replace' | 'merge' = 'replace',
): Promise<RestoreResult> {
  const data = parseBackup(input instanceof Blob ? await input.text() : input);
  await takeSnapshot('Before import'); // so an import can be undone
  const r = await restoreData(data, mode);
  await takeSnapshot('Restored from file');
  return r;
}

export function markBackedUp() {
  return setSetting('lastBackupAt', Date.now());
}

/** Keeps a ready-to-share backup file. See saveBackupFile for why it has to exist before the tap. */
export function useBackupFile(): File | undefined {
  const data = useLiveQuery(backupData, []);
  return useMemo(() => (data ? backupFile(data) : undefined), [data]);
}

/**
 * Save a backup file outside the app. On iPhone this opens the share sheet:
 * "Save to Files" → pick the same folder each time and it replaces the old backup.
 *
 * Call this straight from the tap with a file prepared earlier (useBackupFile). iOS only allows the
 * share sheet during the tap itself, so reading the database first made it fail. The old fallback
 * download doesn't work in a home-screen app, but the backup was still marked as saved.
 * Only a confirmed share or download now counts as a backup.
 */
export function saveBackupFile(file: File): Promise<'saved' | 'cancelled' | 'failed'> {
  if (navigator.canShare?.({ files: [file] })) {
    return navigator
      .share({ files: [file], title: "D's BodyFit Split backup" })
      .then(async () => {
        await markBackedUp();
        return 'saved' as const;
      })
      .catch((e: Error) => {
        if (e.name === 'AbortError') return 'cancelled' as const;
        return onIOS() ? ('failed' as const) : download(file);
      });
  }
  return onIOS() ? Promise.resolve('failed') : download(file);
}

// Checked lazily (not imported from device.ts) so this module also loads outside a browser, e.g. in tests.
const onIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function download(file: File): Promise<'saved'> {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  await markBackedUp();
  return 'saved';
}

/** Last-resort backup: copy the JSON so it can be pasted into Notes or a message. */
export async function copyBackupText(file: File): Promise<void> {
  await navigator.clipboard.writeText(await file.text());
  await markBackedUp();
}

// ---------------- Automatic in-app snapshots ----------------
// A separate database with rolling copies of everything. Protects against mistakes
// (deleted workout, bad import). NOTE: deleting the app from the home screen also
// deletes these, which is why the Files backup above still matters.

interface Snapshot {
  id?: number;
  createdAt: number;
  reason: string;
  workouts: number;
  json: string;
}

const snapDb = new Dexie('training-app-snapshots') as Dexie & { snapshots: EntityTable<Snapshot, 'id'> };
snapDb.version(1).stores({ snapshots: '++id, createdAt' });

const KEEP = 14;

export async function takeSnapshot(reason: string): Promise<void> {
  const data = await backupData();
  if (!data.workouts.length && !data.sets.length) return; // nothing worth keeping
  await snapDb.snapshots.add({ createdAt: Date.now(), reason, workouts: data.workouts.length, json: JSON.stringify(data) });
  const all = await snapDb.snapshots.reverse().primaryKeys(); // newest first (auto-increment id)
  if (all.length > KEEP) await snapDb.snapshots.bulkDelete(all.slice(KEEP) as number[]);
}

/** Daily snapshot: taken on app start if the newest one is older than ~20 hours. */
export async function autoSnapshot(): Promise<void> {
  const last = await snapDb.snapshots.toCollection().last();
  if (!last || Date.now() - last.createdAt > 20 * 3600000) await takeSnapshot('Daily');
}

export async function listSnapshots(): Promise<Omit<Snapshot, 'json'>[]> {
  const all = await snapDb.snapshots.reverse().toArray();
  return all.map(({ json: _json, ...rest }) => rest);
}

export async function restoreSnapshot(id: number) {
  const snap = await snapDb.snapshots.get(id);
  if (!snap) throw new Error('Snapshot not found.');
  await takeSnapshot('Before restore');
  return restoreData(snap.json);
}

/** Delete everything stored on this device: workouts, exercises, settings and snapshots. */
export async function clearLocalData(): Promise<void> {
  await Promise.all([db.delete(), snapDb.delete()]);
  localStorage.clear();
}

/** Ask the browser to keep our data even under storage pressure. Returns whether it's protected. */
export async function ensurePersistent(): Promise<boolean | null> {
  if (!navigator.storage?.persisted) return null;
  if (await navigator.storage.persisted()) return true;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
