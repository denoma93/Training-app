import { db, uid } from './db';
import { syncSeasonConfig } from './seasonStorage';
import { getCurrentWeeklyPlan, weekdayForDate, type WeeklyPlan } from './weeklyPlan';

export type DailyTaskType = 'weight' | 'meal' | 'gym' | 'cardio' | 'steps' | 'other' | 'check';
export type CardioPeriod = '' | 'fasted' | 'morning' | 'evening' | 'post-workout';

export interface DailyChecklistTask {
  id: string;
  label: string;
  type: DailyTaskType;
  enabled: boolean;
  target?: number;
}

export interface DailyChecklistEntry {
  date: string;
  completedIds: string[];
  mealChoices: Record<string, string>;
  morningWeight: number | null;
  steps: number | null;
  /** Step goals captured when their tasks were completed. */
  completedStepGoals?: Record<string, number>;
  cardioPeriod: CardioPeriod;
  cardioMachine: string;
  otherTask: string;
}

export interface DailyChecklistTemplate {
  id: string;
  name: string;
  tasks: DailyChecklistTask[];
}

export interface WeeklyWeightAverage {
  weekStart: string;
  average: number;
  days: number;
}

export const DAILY_CHECKLIST_TASKS_KEY = 'dailyChecklistTasks';
const TEMPLATES_KEY = 'dailyChecklistTemplates';
const ENTRY_KEY = 'dailyChecklistEntry';
const entryKey = (date: string) => `${ENTRY_KEY}:${date}`;
const TASK_TYPES: DailyTaskType[] = ['weight', 'meal', 'gym', 'cardio', 'steps', 'other', 'check'];

export const DEFAULT_DAILY_TASKS: DailyChecklistTask[] = [
  { id: 'morning-weight', label: 'Morning weight', type: 'weight', enabled: true },
  ...Array.from({ length: 5 }, (_, i) => ({
    id: `meal-${i + 1}`,
    label: `Meal ${i + 1}`,
    type: 'meal' as const,
    enabled: true,
  })),
  { id: 'gym-training', label: "Today's gym workout", type: 'gym', enabled: true },
  { id: 'cardio', label: 'Cardio', type: 'cardio', enabled: true },
  { id: 'steps', label: 'Steps', type: 'steps', enabled: true, target: 10_000 },
  { id: 'other', label: 'Other task', type: 'other', enabled: true },
];

const LEGACY_DEFAULT_TASK_LABELS: Record<string, string> = {
  'morning-weight': 'Morgonvikt',
  'meal-1': 'Måltid 1',
  'meal-2': 'Måltid 2',
  'meal-3': 'Måltid 3',
  'meal-4': 'Måltid 4',
  'meal-5': 'Måltid 5',
  'gym-training': 'Dagens gymträning',
  steps: 'Antal steg',
  other: 'Övrig punkt',
};

export function localDayKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function weekStartLocalDayKey(date: string): string {
  const weekStart = new Date(`${date}T12:00:00`);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  return localDayKey(weekStart);
}

export function shiftLocalDayKey(date: string, days: number): string {
  const shifted = new Date(`${date}T12:00:00`);
  shifted.setDate(shifted.getDate() + days);
  return localDayKey(shifted);
}

export function weekLocalDayKeys(date: string): string[] {
  const start = weekStartLocalDayKey(date);
  return Array.from({ length: 7 }, (_, index) => shiftLocalDayKey(start, index));
}

export function isoWeekNumber(date: string): number {
  const local = new Date(`${date}T12:00:00`);
  const thursday = new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  return Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function recentLocalDayKeys(count: number, today = new Date()): string[] {
  if (!Number.isInteger(count) || count < 1) throw new Error('Day count must be a positive integer.');
  const end = new Date(today);
  end.setHours(12, 0, 0, 0);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(end);
    date.setDate(end.getDate() - (count - index - 1));
    return localDayKey(date);
  });
}

export function weeklyMorningWeightAverages(entries: DailyChecklistEntry[]): WeeklyWeightAverage[] {
  const weeks = new Map<string, number[]>();
  for (const entry of entries) {
    if (entry.morningWeight == null) continue;
    const weekStart = weekStartLocalDayKey(entry.date);
    const weights = weeks.get(weekStart) ?? [];
    weights.push(entry.morningWeight);
    weeks.set(weekStart, weights);
  }
  return [...weeks]
    .map(([weekStart, weights]) => ({
      weekStart,
      average: weights.reduce((sum, weight) => sum + weight, 0) / weights.length,
      days: weights.length,
    }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

export function stepsForStats(entry: DailyChecklistEntry): number | null {
  if (entry.steps != null) return entry.steps;
  for (const id of entry.completedIds) {
    const goal = entry.completedStepGoals?.[id];
    if (goal != null) return goal;
  }
  return null;
}

export function dailyMetricAverages(entries: DailyChecklistEntry[]) {
  const weights = entries.flatMap((entry) => entry.morningWeight == null ? [] : [entry.morningWeight]);
  const steps = entries.flatMap((entry) => {
    const value = stepsForStats(entry);
    return value == null ? [] : [value];
  });
  const summarize = (values: number[]) => ({
    days: values.length,
    average: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
  });
  return { weight: summarize(weights), steps: summarize(steps) };
}

export function setDailyTaskCompletion(
  entry: DailyChecklistEntry,
  task: DailyChecklistTask,
  checked: boolean,
): DailyChecklistEntry {
  const completedIds = checked
    ? [...new Set([...entry.completedIds, task.id])]
    : entry.completedIds.filter((id) => id !== task.id);
  if (task.type !== 'steps') return { ...entry, completedIds };
  const completedStepGoals = { ...entry.completedStepGoals };
  if (checked && !entry.completedIds.includes(task.id)) completedStepGoals[task.id] = task.target ?? 10_000;
  else if (!checked) delete completedStepGoals[task.id];
  return { ...entry, completedIds, completedStepGoals };
}

export function emptyDailyChecklistEntry(date: string): DailyChecklistEntry {
  return {
    date,
    completedIds: [],
    mealChoices: {},
    morningWeight: null,
    steps: null,
    cardioPeriod: '',
    cardioMachine: '',
    otherTask: '',
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function normalizeDailyChecklistEntry(value: unknown, date: string): DailyChecklistEntry {
  if (!isRecord(value) || value.date !== date) return emptyDailyChecklistEntry(date);
  const period = value.cardioPeriod;
  return {
    date,
    completedIds: Array.isArray(value.completedIds)
      ? [...new Set(value.completedIds.filter((id): id is string => typeof id === 'string'))]
      : [],
    mealChoices: isRecord(value.mealChoices)
      ? Object.fromEntries(Object.entries(value.mealChoices).filter(
          (entry): entry is [string, string] => !!entry[0] && typeof entry[1] === 'string' && !!entry[1],
        ))
      : {},
    morningWeight: finiteOrNull(value.morningWeight),
    steps: finiteOrNull(value.steps),
    ...(isRecord(value.completedStepGoals) ? {
      completedStepGoals: Object.fromEntries(Object.entries(value.completedStepGoals).filter(
        (item): item is [string, number] => typeof item[1] === 'number' && Number.isFinite(item[1]) && item[1] > 0,
      )),
    } : {}),
    cardioPeriod: period === 'fasted' || period === 'morning' || period === 'evening' || period === 'post-workout'
      ? period
      : '',
    cardioMachine: typeof value.cardioMachine === 'string' ? value.cardioMachine : '',
    otherTask: typeof value.otherTask === 'string' ? value.otherTask : '',
  };
}

function normalizeTasks(value: unknown): DailyChecklistTask[] {
  if (!Array.isArray(value)) return DEFAULT_DAILY_TASKS.map((task) => ({ ...task }));
  const seen = new Set<string>();
  return value.flatMap((item): DailyChecklistTask[] => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !item.id ||
      seen.has(item.id) ||
      typeof item.label !== 'string' ||
      typeof item.type !== 'string' ||
      !TASK_TYPES.includes(item.type as DailyTaskType) ||
      typeof item.enabled !== 'boolean'
    ) return [];
    seen.add(item.id);
    const defaultTask = DEFAULT_DAILY_TASKS.find((task) => task.id === item.id);
    const label = defaultTask && item.label === LEGACY_DEFAULT_TASK_LABELS[item.id]
      ? defaultTask.label
      : item.label;
    return [{
      id: item.id,
      label,
      type: item.type as DailyTaskType,
      enabled: item.enabled,
      ...(typeof item.target === 'number' && Number.isFinite(item.target) ? { target: item.target } : {}),
    }];
  });
}

export function normalizeDailyChecklistTemplates(value: unknown): DailyChecklistTemplate[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item): DailyChecklistTemplate[] => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !item.id ||
      seen.has(item.id) ||
      typeof item.name !== 'string' ||
      !item.name.trim()
    ) return [];
    seen.add(item.id);
    return [{
      id: item.id,
      name: item.name.trim(),
      tasks: normalizeTasks(item.tasks),
    }];
  });
}

export async function getDailyChecklistTasks(): Promise<DailyChecklistTask[]> {
  const row = await db.settings.get(DAILY_CHECKLIST_TASKS_KEY);
  return row ? normalizeTasks(row.value) : DEFAULT_DAILY_TASKS.map((task) => ({ ...task }));
}

export async function getDailyChecklistTemplates(): Promise<DailyChecklistTemplate[]> {
  const row = await db.settings.get(TEMPLATES_KEY);
  return row ? normalizeDailyChecklistTemplates(row.value) : [];
}

export async function saveDailyChecklistTemplate(template: DailyChecklistTemplate): Promise<DailyChecklistTemplate[]> {
  const name = template.name.trim();
  if (!template.id || !name || name.length > 60) {
    throw new Error('Template name must be between 1 and 60 characters.');
  }
  const templates = await getDailyChecklistTemplates();
  const cleanedTasks = normalizeTasks(template.tasks);
  if (cleanedTasks.length === 0) throw new Error('A template must contain at least one task.');
  const ids = new Set<string>();
  for (const task of cleanedTasks) {
    if (!task.id || ids.has(task.id) || !task.label.trim() || task.label.length > 80 || !TASK_TYPES.includes(task.type)) {
      throw new Error('Each template task needs a unique ID and a name between 1 and 80 characters.');
    }
    if (task.type === 'steps' && (!Number.isFinite(task.target) || (task.target ?? 0) <= 0)) {
      throw new Error('The step goal in a template must be greater than zero.');
    }
    ids.add(task.id);
  }
  const next = templates.some((item) => item.id === template.id)
    ? templates.map((item) => item.id === template.id ? { id: template.id, name, tasks: cleanedTasks } : item)
    : [...templates, { id: template.id, name, tasks: cleanedTasks }];
  await db.settings.put({ key: TEMPLATES_KEY, value: next });
  return next;
}

export async function deleteDailyChecklistTemplate(id: string): Promise<DailyChecklistTemplate[]> {
  const templates = (await getDailyChecklistTemplates()).filter((template) => template.id !== id);
  await db.settings.put({ key: TEMPLATES_KEY, value: templates });
  return templates;
}

export async function getScheduledDailyTasks(date: string): Promise<DailyChecklistTask[]> {
  const [tasks, plan] = await Promise.all([getDailyChecklistTasks(), getCurrentWeeklyPlan()]);
  return scheduledDailyTasks(tasks, plan, date);
}

export function scheduledDailyTasks(tasks: DailyChecklistTask[], plan: WeeklyPlan | null, date: string): DailyChecklistTask[] {
  const weekday = weekdayForDate(date);
  return tasks.filter((task) =>
    task.enabled &&
    (task.type !== 'gym' || !!plan?.gymDays[weekday]) &&
    (task.type !== 'cardio' || !!plan?.cardioDays[weekday]),
  );
}

export async function saveDailyChecklistTasks(tasks: DailyChecklistTask[]): Promise<void> {
  if (!Array.isArray(tasks)) throw new Error('Checklist tasks must be a list.');
  const ids = new Set<string>();
  const cleaned = tasks.map((task) => {
    const label = task.label.trim();
    if (!task.id || ids.has(task.id) || !label || label.length > 80 || !TASK_TYPES.includes(task.type)) {
      throw new Error('Each task needs a unique ID and a name of 1-80 characters.');
    }
    if (task.type === 'steps' && (!Number.isFinite(task.target) || (task.target ?? 0) <= 0)) {
      throw new Error('The step goal must be greater than zero.');
    }
    ids.add(task.id);
    return { ...task, label };
  });
  await db.transaction('rw', db.settings, async () => {
    await db.settings.put({ key: DAILY_CHECKLIST_TASKS_KEY, value: cleaned });
    await syncSeasonConfig({ checklistTasks: cleaned });
  });
}

export async function getDailyChecklistEntry(date: string): Promise<DailyChecklistEntry> {
  const [row, legacyRow] = await Promise.all([
    db.settings.get(entryKey(date)),
    db.settings.get(ENTRY_KEY),
  ]);
  return normalizeDailyChecklistEntry(row?.value ?? legacyRow?.value, date);
}

export async function getDailyChecklistEntriesBetween(startDate: string, endDate: string): Promise<DailyChecklistEntry[]> {
  const rows = await db.settings.toArray();
  const entries = new Map<string, DailyChecklistEntry>();
  const prefix = `${ENTRY_KEY}:`;
  for (const row of rows) {
    if (row.key !== ENTRY_KEY && !row.key.startsWith(prefix)) continue;
    if (!isRecord(row.value) || typeof row.value.date !== 'string') continue;
    const date = row.key === ENTRY_KEY ? row.value.date : row.key.slice(prefix.length);
    if (date < startDate || date > endDate || row.value.date !== date) continue;
    if (row.key === ENTRY_KEY && entries.has(date)) continue;
    entries.set(date, normalizeDailyChecklistEntry(row.value, date));
  }
  return [...entries.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export async function getCompletedCardioPlanMinutesBetween(startDate: string, endDate: string): Promise<number> {
  const [entries, tasks, plan] = await Promise.all([
    getDailyChecklistEntriesBetween(startDate, endDate),
    getDailyChecklistTasks(),
    getCurrentWeeklyPlan(),
  ]);
  const cardioTaskIds = new Set(tasks.filter((task) => task.enabled && task.type === 'cardio').map((task) => task.id));
  return entries.reduce((minutes, entry) => {
    const cardio = plan?.cardioDays[weekdayForDate(entry.date)];
    const completed = entry.completedIds.some((id) => cardioTaskIds.has(id));
    return minutes + (cardio && completed ? cardio.minutes : 0);
  }, 0);
}

export async function updateDailyChecklistEntry(
  date: string,
  update: (entry: DailyChecklistEntry) => DailyChecklistEntry,
): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const [row, legacyRow] = await Promise.all([
      db.settings.get(entryKey(date)),
      db.settings.get(ENTRY_KEY),
    ]);
    const legacyDate = isRecord(legacyRow?.value) && typeof legacyRow.value.date === 'string'
      ? legacyRow.value.date
      : null;
    if (legacyDate && legacyDate !== date) {
      const oldKey = entryKey(legacyDate);
      if (!(await db.settings.get(oldKey))) {
        await db.settings.put({
          key: oldKey,
          value: normalizeDailyChecklistEntry(legacyRow?.value, legacyDate),
        });
      }
    }
    const current = normalizeDailyChecklistEntry(
      row?.value ?? (legacyDate === date ? legacyRow?.value : undefined),
      date,
    );
    const next = normalizeDailyChecklistEntry(update(current), date);
    await db.settings.put({ key: entryKey(date), value: next });
    if (legacyRow) await db.settings.delete(ENTRY_KEY);
  });
}

export async function markDailyGymComplete(date = localDayKey()): Promise<boolean> {
  const tasks = await getScheduledDailyTasks(date);
  if (!tasks.some((task) => task.type === 'gym')) return false;
  const isComplete = (entry: DailyChecklistEntry) =>
    tasks.length > 0 && tasks.every((task) => entry.completedIds.includes(task.id));
  const wasComplete = isComplete(await getDailyChecklistEntry(date));
  await updateDailyChecklistEntry(date, (entry) => ({
    ...entry,
    completedIds: entry.completedIds.includes('gym-training')
      ? entry.completedIds
      : [...entry.completedIds, 'gym-training'],
  }));
  return !wasComplete && isComplete(await getDailyChecklistEntry(date));
}

export function createCustomDailyTask(): DailyChecklistTask {
  return { id: uid(), label: 'New task', type: 'check', enabled: true };
}
