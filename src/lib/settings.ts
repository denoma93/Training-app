import { useLiveQuery } from 'dexie-react-hooks';
import { db, type WorkoutTemplate } from './db';
import { MAX_DROP_STAGES } from './dropSets';
import { validSupersetPairs, type SupersetPair } from './supersets';

export interface Settings {
  unit: 'kg' | 'lb';
  restSeconds: number;
  youtubeApiKey: string;
  /** weekStart of the last weekly report the user opened */
  reportSeen: number;
  /** When a backup file was last saved outside the app */
  lastBackupAt: number;
  /** Coach-provided notes keyed by the Monday start timestamp of their report week. */
  coachChanges: Record<string, string>;
  workoutTemplates: WorkoutTemplate[];
  backupEvery: 'workout' | 'week' | 'off';
  backupSnoozeUntil: number;
  theme: ThemeName;
  /** Vibrate on button presses and achievements. */
  haptics: boolean;
}

export type ThemeName = 'light' | 'dark' | 'glass';
/**
 * `color` is the phone's status bar colour.
 * `main` (background, surface, text) and `accent` are shown in the theme picker; keep them in step with styles.css.
 */
export const THEMES: { key: ThemeName; label: string; color: string; main: string[]; accent: string[] }[] = [
  { key: 'dark', label: 'Dark', color: '#081a18', main: ['#081a18', '#183631', '#e6f1ec'], accent: ['#50b894'] },
  { key: 'light', label: 'Light', color: '#f4f5f2', main: ['#f4f5f2', '#ffffff', '#17231e'], accent: ['#176b54'] },
  { key: 'glass', label: 'Liquid Glass', color: '#071a18', main: ['#071a18', '#205348', '#ffffff'], accent: ['#6fc9a9'] },
];

/** Older builds stored themes that no longer exist (and 'auto'); map them to the nearest one. */
const RETIRED: Record<string, ThemeName> = { auto: 'dark', classic: 'dark', dawn: 'dark', sunset: 'dark', dusk: 'dark', sunrise: 'light', midday: 'light' };
export function normalizeTheme(t: unknown): ThemeName {
  if (THEMES.some((x) => x.key === t)) return t as ThemeName;
  if (t == null) return 'light';
  return (typeof t === 'string' && RETIRED[t]) || 'dark';
}

/** Applies a theme to the page. Also remembered locally so the next launch starts in it without a flash. */
export function applyTheme(choice: ThemeName) {
  const theme = normalizeTheme(choice);
  const t = THEMES.find((x) => x.key === theme) ?? THEMES[0];
  const root = document.documentElement;
  root.dataset.theme = t.key;
  // Only the glass theme paints a backdrop behind the page.
  if (t.key === 'glass') root.dataset.sky = '';
  else delete root.dataset.sky;
  const color = t.color;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  try {
    localStorage.setItem('theme', choice);
  } catch {
    /* private mode etc. */
  }
}

export function savedTheme(): ThemeName {
  try {
    return normalizeTheme(localStorage.getItem('theme'));
  } catch {
    /* ignore */
  }
  return 'light';
}

export const DEFAULT_SETTINGS: Settings = {
  unit: 'kg',
  restSeconds: 90,
  youtubeApiKey: '',
  reportSeen: 0,
  lastBackupAt: 0,
  coachChanges: {},
  workoutTemplates: [],
  backupEvery: 'week',
  backupSnoozeUntil: 0,
  theme: 'light',
  haptics: true,
};

export function useSettings(): Settings {
  const rows = useLiveQuery(() => db.settings.toArray(), []);
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows ?? []) s[r.key] = r.value;
  s.theme = normalizeTheme(s.theme);
  return s as unknown as Settings;
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  return db.settings.put({ key, value });
}

export async function getWorkoutTemplates(): Promise<WorkoutTemplate[]> {
  return normalizeWorkoutTemplates((await db.settings.get('workoutTemplates'))?.value);
}

export function normalizeWorkoutTemplates(value: unknown): WorkoutTemplate[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is WorkoutTemplate => {
    if (typeof item !== 'object' || item === null) return false;
    const template = item as Record<string, unknown>;
    if (
      typeof template.id !== 'string' ||
      typeof template.name !== 'string' ||
      !Array.isArray(template.exerciseIds) ||
      !template.exerciseIds.every((id) => typeof id === 'string') ||
      typeof template.setLayouts !== 'object' ||
      template.setLayouts === null ||
      Array.isArray(template.setLayouts)
    ) return false;
    const exerciseIds = template.exerciseIds as string[];
    const setLayouts = template.setLayouts as Record<string, unknown>;
    if (!Object.values(setLayouts).every(
      (layout) => Array.isArray(layout) && layout.every((warmup) => typeof warmup === 'boolean'),
    )) return false;

    const dropLayouts = template.dropLayouts;
    if (
      dropLayouts !== undefined &&
      (
        typeof dropLayouts !== 'object' ||
        dropLayouts === null ||
        Array.isArray(dropLayouts) ||
        !Object.entries(dropLayouts).every(([exerciseId, layout]) => {
          const plannedLayout = setLayouts[exerciseId] as boolean[] | undefined;
          return exerciseIds.includes(exerciseId) &&
            Array.isArray(layout) &&
            layout.every((count, index) =>
              typeof count === 'number' &&
              Number.isInteger(count) &&
              count >= 0 &&
              count <= MAX_DROP_STAGES &&
              (count === 0 || plannedLayout?.[index] === false),
            );
        })
      )
    ) return false;

    const repTargets = template.repTargets;
    if (
      repTargets !== undefined &&
      (
        typeof repTargets !== 'object' ||
        repTargets === null ||
        Array.isArray(repTargets) ||
        !Object.entries(repTargets).every(([exerciseId, layouts]) => {
          const plannedLayout = setLayouts[exerciseId] as boolean[] | undefined;
          const drops = (dropLayouts as Record<string, number[]> | undefined)?.[exerciseId] ?? [];
          return exerciseIds.includes(exerciseId) && !!plannedLayout && Array.isArray(layouts) &&
            layouts.length <= plannedLayout.length &&
            layouts.every((stages, index) =>
              Array.isArray(stages) && stages.length <= 1 + (drops[index] ?? 0) &&
              stages.every((target) =>
                target === null ||
                (typeof target === 'object' && target !== null &&
                  Number.isInteger(target.min) && Number.isInteger(target.max) &&
                  target.min >= 1 && target.max <= 100 && target.min <= target.max),
              ),
            );
        })
      )
    ) return false;

    const supersetPairs = template.supersetPairs;
    if (
      supersetPairs !== undefined &&
      (
        !Array.isArray(supersetPairs) ||
        !supersetPairs.every((pair) =>
          Array.isArray(pair) && pair.length === 2 && pair.every((id) => typeof id === 'string'),
        ) ||
        !validSupersetPairs(exerciseIds, supersetPairs as SupersetPair[])
      )
    ) return false;
    return true;
  });
}
