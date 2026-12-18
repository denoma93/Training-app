import { db, uid, type WorkoutTemplate } from './db';
import { syncSeasonConfig } from './seasonStorage';
import { normalizeWorkoutTemplates } from './settings';

export const WEEKDAYS = [
  { id: 'monday', label: 'Monday' },
  { id: 'tuesday', label: 'Tuesday' },
  { id: 'wednesday', label: 'Wednesday' },
  { id: 'thursday', label: 'Thursday' },
  { id: 'friday', label: 'Friday' },
  { id: 'saturday', label: 'Saturday' },
  { id: 'sunday', label: 'Sunday' },
] as const;

export type Weekday = typeof WEEKDAYS[number]['id'];
export type CardioVariant = 'fasted' | 'morning' | 'evening' | 'post-workout';
export interface CardioDayPlan {
  variant: CardioVariant;
  minutes: number;
}
export interface WeeklyPlan {
  id: string;
  name: string;
  workouts: WorkoutTemplate[];
  gymDays: Partial<Record<Weekday, string>>;
  cardioDays: Partial<Record<Weekday, CardioDayPlan>>;
}
export interface ArchivedWeeklyPlan extends WeeklyPlan {
  archivedAt: number;
}

export const CURRENT_WEEKLY_PLAN_KEY = 'currentWeeklyPlan';
const HISTORY_KEY = 'archivedWeeklyPlans';
const CARDIO_VARIANTS: CardioVariant[] = ['fasted', 'morning', 'evening', 'post-workout'];
const WEEKDAY_IDS = WEEKDAYS.map(({ id }) => id);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePlan(value: unknown): WeeklyPlan | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') return null;
  const gymDays: WeeklyPlan['gymDays'] = {};
  const cardioDays: WeeklyPlan['cardioDays'] = {};
  if (isRecord(value.gymDays)) {
    for (const day of WEEKDAY_IDS) {
      if (typeof value.gymDays[day] === 'string') gymDays[day] = value.gymDays[day];
    }
  }
  if (isRecord(value.cardioDays)) {
    for (const day of WEEKDAY_IDS) {
      const cardio = value.cardioDays[day];
      if (
        isRecord(cardio) &&
        CARDIO_VARIANTS.includes(cardio.variant as CardioVariant) &&
        Number.isInteger(cardio.minutes) &&
        (cardio.minutes as number) > 0 &&
        (cardio.minutes as number) <= 600
      ) {
        cardioDays[day] = { variant: cardio.variant as CardioVariant, minutes: cardio.minutes as number };
      }
    }
  }
  return {
    id: value.id,
    name: value.name,
    workouts: normalizeWorkoutTemplates(value.workouts),
    gymDays,
    cardioDays,
  };
}

function normalizeArchived(value: unknown): ArchivedWeeklyPlan[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const plan = normalizePlan(item);
    if (!plan || !isRecord(item) || typeof item.archivedAt !== 'number' || !Number.isFinite(item.archivedAt)) return [];
    return [{ ...plan, archivedAt: item.archivedAt }];
  });
}

export function weekdayForDate(date: string): Weekday {
  const dayIndex = new Date(`${date}T12:00:00`).getDay();
  return WEEKDAYS[(dayIndex + 6) % 7].id;
}

export function createWeeklyPlan(name = 'My Plan', workouts: WorkoutTemplate[] = []): WeeklyPlan {
  return { id: uid(), name, workouts, gymDays: {}, cardioDays: {} };
}

export async function getCurrentWeeklyPlan(): Promise<WeeklyPlan | null> {
  const [currentRow, legacyRow] = await Promise.all([
    db.settings.get(CURRENT_WEEKLY_PLAN_KEY),
    db.settings.get('workoutTemplates'),
  ]);
  const current = normalizePlan(currentRow?.value);
  if (!current) return null;
  const workouts = new Map(
    [...normalizeWorkoutTemplates(legacyRow?.value), ...current.workouts].map((workout) => [workout.id, workout]),
  );
  return { ...current, workouts: [...workouts.values()] };
}

export async function getArchivedWeeklyPlans(): Promise<ArchivedWeeklyPlan[]> {
  return normalizeArchived((await db.settings.get(HISTORY_KEY))?.value);
}

export async function saveWeeklyPlan(plan: WeeklyPlan): Promise<void> {
  const name = plan.name.trim();
  if (!name || name.length > 60) throw new Error('Plan name must be between 1 and 60 characters.');
  for (const [day, workoutId] of Object.entries(plan.gymDays)) {
    if (!WEEKDAY_IDS.includes(day as Weekday) || !workoutId.trim()) {
      throw new Error('Each gym day must have a valid weekday and workout.');
    }
  }
  for (const [day, cardio] of Object.entries(plan.cardioDays)) {
    if (
      !WEEKDAY_IDS.includes(day as Weekday) ||
      !CARDIO_VARIANTS.includes(cardio.variant) ||
      !Number.isInteger(cardio.minutes) ||
      cardio.minutes < 1 ||
      cardio.minutes > 600
    ) throw new Error('Cardio needs a valid weekday, variant, and duration between 1 and 600 minutes.');
  }
  const workoutIds = new Set<string>();
  for (const workout of plan.workouts) {
    if (
      !workout.id ||
      workoutIds.has(workout.id) ||
      !workout.name.trim() ||
      workout.name.length > 80 ||
      workout.exerciseIds.length === 0
    ) throw new Error('Each workout needs a unique ID, a name, and at least one exercise.');
    workoutIds.add(workout.id);
  }
  await db.transaction('rw', db.settings, async () => {
    const legacyRow = await db.settings.get('workoutTemplates');
    const legacyWorkouts = normalizeWorkoutTemplates(legacyRow?.value);
    const normalized = normalizePlan({ ...plan, name });
    if (!normalized) throw new Error('The weekly plan is invalid.');
    if (Object.values(normalized.gymDays).some((workoutId) => !normalized.workouts.some((workout) => workout.id === workoutId))) {
      throw new Error('Every scheduled gym day must use a workout saved in this plan.');
    }
    const storedCurrent = normalizePlan((await db.settings.get(CURRENT_WEEKLY_PLAN_KEY))?.value);
    const current = storedCurrent
      ? {
          ...storedCurrent,
          workouts: [...new Map([...legacyWorkouts, ...storedCurrent.workouts].map((workout) => [workout.id, workout])).values()],
        }
      : null;
    const history = normalizeArchived((await db.settings.get(HISTORY_KEY))?.value);
    const archived = current && current.id !== normalized.id
      ? [...history.filter((item) => item.id !== current.id), { ...current, archivedAt: Date.now() }]
      : history;
    await db.settings.put({ key: CURRENT_WEEKLY_PLAN_KEY, value: normalized });
    await db.settings.put({ key: HISTORY_KEY, value: archived });
    if (legacyRow) await db.settings.put({ key: 'workoutTemplates', value: [] });
    await syncSeasonConfig({ weeklyPlan: normalized });
  });
}

export function formatCardioVariant(variant: CardioVariant): string {
  return {
    fasted: 'Fasted',
    morning: 'Morning',
    evening: 'Evening',
    'post-workout': 'Post workout',
  }[variant];
}

export function workoutTemplateForDay(plan: WeeklyPlan | null, day: Weekday) {
  const id = plan?.gymDays[day];
  return id ? plan?.workouts.find((template) => template.id === id) ?? null : null;
}
