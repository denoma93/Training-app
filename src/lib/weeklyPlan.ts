import { db, uid, type Exercise, type WorkoutTemplate } from './db';
import { normalizeSeasonState, SEASON_STATE_KEY, syncSeasonConfig } from './seasonStorage';
import { normalizeWorkoutTemplates } from './settings';
import { MAX_DROP_STAGES } from './dropSets';
import { validSupersetPairs } from './supersets';
import { isValidNutrition, NUTRIENTS, type NutritionValues } from './nutrition';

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
export const MAX_MEALS_PER_DAY = 12;
export const MAX_MEAL_OPTIONS = 20;
export const MAX_MEAL_INGREDIENTS = 30;

export interface MealIngredient {
  id: string;
  name: string;
  amount: string;
  unit: string;
  nutrition?: NutritionValues;
  nutritionSource?: { id: number; name: string };
}
export interface MealOption {
  id: string;
  name: string;
  ingredients: MealIngredient[];
  instructions: string;
}
export interface MealPlanSlot {
  id: string;
  name: string;
  options: MealOption[];
  plannedOptionId?: string;
}
export interface CardioDayPlan {
  minutes: number;
}
export interface WeeklyPlan {
  id: string;
  name: string;
  workouts: WorkoutTemplate[];
  gymDays: Partial<Record<Weekday, string>>;
  cardioDays: Partial<Record<Weekday, CardioDayPlan>>;
  mealSlots: MealPlanSlot[];
  nutritionGoals?: NutritionValues;
}
export interface ArchivedWeeklyPlan extends WeeklyPlan {
  archivedAt: number;
}

export const CURRENT_WEEKLY_PLAN_KEY = 'currentWeeklyPlan';
const HISTORY_KEY = 'archivedWeeklyPlans';
const WORKOUT_LIBRARY_KEY = 'workoutLibrary';
const WEEKDAY_IDS = WEEKDAYS.map(({ id }) => id);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeNutrition(value: unknown): NutritionValues | undefined {
  if (!isRecord(value)) return undefined;
  const result: NutritionValues = {};
  for (const { key } of NUTRIENTS) {
    const number = value[key];
    if (typeof number === 'number' && Number.isFinite(number) && number >= 0) result[key] = number;
  }
  return Object.keys(result).length ? result : undefined;
}

function normalizeMealSlots(value: unknown): MealPlanSlot[] {
  if (!Array.isArray(value)) return [];
  const mealIds = new Set<string>();
  return value.slice(0, MAX_MEALS_PER_DAY).flatMap((item): MealPlanSlot[] => {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id || mealIds.has(item.id)) return [];
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name) return [];
    mealIds.add(item.id);

    const optionIds = new Set<string>();
    const options = Array.isArray(item.options)
      ? item.options.slice(0, MAX_MEAL_OPTIONS).flatMap((option): MealOption[] => {
          if (!isRecord(option) || typeof option.id !== 'string' || !option.id || optionIds.has(option.id)) return [];
          const optionName = typeof option.name === 'string' ? option.name.trim() : '';
          if (!optionName) return [];
          optionIds.add(option.id);
          const ingredientIds = new Set<string>();
          const ingredients = Array.isArray(option.ingredients)
            ? option.ingredients.slice(0, MAX_MEAL_INGREDIENTS).flatMap((ingredient): MealIngredient[] => {
                if (!isRecord(ingredient) || typeof ingredient.id !== 'string' || !ingredient.id || ingredientIds.has(ingredient.id)) return [];
                if (
                  typeof ingredient.name !== 'string' ||
                  typeof ingredient.amount !== 'string' ||
                  typeof ingredient.unit !== 'string'
                ) return [];
                ingredientIds.add(ingredient.id);
                return [{
                  id: ingredient.id,
                  name: ingredient.name.trim(),
                  amount: ingredient.amount.trim(),
                  unit: ingredient.unit.trim(),
                  ...(normalizeNutrition(ingredient.nutrition) ? { nutrition: normalizeNutrition(ingredient.nutrition) } : {}),
                  ...(isRecord(ingredient.nutritionSource) && typeof ingredient.nutritionSource.id === 'number' &&
                  typeof ingredient.nutritionSource.name === 'string'
                    ? { nutritionSource: { id: ingredient.nutritionSource.id, name: ingredient.nutritionSource.name } } : {}),
                }];
              })
            : [];
          return [{
            id: option.id,
            name: optionName,
            ingredients,
            instructions: typeof option.instructions === 'string' ? option.instructions : '',
          }];
        })
      : [];
    return [{
      id: item.id, name, options,
      ...(typeof item.plannedOptionId === 'string' && options.some((option) => option.id === item.plannedOptionId)
        ? { plannedOptionId: item.plannedOptionId } : {}),
    }];
  });
}

function validateMealSlots(meals: MealPlanSlot[]) {
  if (!Array.isArray(meals) || meals.length > MAX_MEALS_PER_DAY) return false;
  const mealIds = new Set<string>();
  for (const meal of meals) {
    if (!meal.id || mealIds.has(meal.id) || !meal.name.trim() || meal.name.length > 60 || meal.options.length > MAX_MEAL_OPTIONS) return false;
    if (meal.plannedOptionId && !meal.options.some((option) => option.id === meal.plannedOptionId)) return false;
    mealIds.add(meal.id);
    const optionIds = new Set<string>();
    for (const option of meal.options) {
      if (
        !option.id ||
        optionIds.has(option.id) ||
        !option.name.trim() ||
        option.name.length > 100 ||
        typeof option.instructions !== 'string' ||
        option.instructions.length > 5000 ||
        option.ingredients.length > MAX_MEAL_INGREDIENTS
      ) return false;
      optionIds.add(option.id);
      const ingredientIds = new Set<string>();
      for (const ingredient of option.ingredients) {
        if (
          !ingredient.id ||
          ingredientIds.has(ingredient.id) ||
          !ingredient.name.trim() ||
          ingredient.name.length > 100 ||
          !ingredient.amount.trim() ||
          ingredient.amount.length > 40 ||
          !ingredient.unit.trim() ||
          ingredient.unit.length > 30
        ) return false;
        if (ingredient.nutrition !== undefined && (!isRecord(ingredient.nutrition) || !isValidNutrition(ingredient.nutrition))) return false;
        if (ingredient.nutritionSource !== undefined && (
          !isRecord(ingredient.nutritionSource) ||
          !Number.isInteger(ingredient.nutritionSource.id) ||
          typeof ingredient.nutritionSource.name !== 'string' ||
          !ingredient.nutritionSource.name.trim()
        )) return false;
        ingredientIds.add(ingredient.id);
      }
    }
  }
  return true;
}

export function isValidMealPlanSlots(meals: MealPlanSlot[]): boolean {
  return validateMealSlots(meals);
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
        Number.isInteger(cardio.minutes) &&
        (cardio.minutes as number) > 0 &&
        (cardio.minutes as number) <= 600
      ) {
        cardioDays[day] = { minutes: cardio.minutes as number };
      }
    }
  }
  return {
    id: value.id,
    name: value.name,
    workouts: normalizeWorkoutTemplates(value.workouts),
    gymDays,
    cardioDays,
    mealSlots: normalizeMealSlots(value.mealSlots),
    ...(normalizeNutrition(value.nutritionGoals) ? { nutritionGoals: normalizeNutrition(value.nutritionGoals) } : {}),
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
  return { id: uid(), name, workouts, gymDays: {}, cardioDays: {}, mealSlots: [] };
}

export async function getWorkoutLibrary(): Promise<WorkoutTemplate[]> {
  const [library, legacy, current, history, season] = await Promise.all([
    db.settings.get(WORKOUT_LIBRARY_KEY),
    db.settings.get('workoutTemplates'),
    db.settings.get(CURRENT_WEEKLY_PLAN_KEY),
    db.settings.get(HISTORY_KEY),
    db.settings.get(SEASON_STATE_KEY),
  ]);
  if (library) return normalizeWorkoutTemplates(library.value);
  const state = normalizeSeasonState(season?.value);
  const workouts = [
    ...normalizeArchived(history?.value).flatMap((plan) => plan.workouts),
    ...state.profiles.flatMap((profile) => normalizeWorkoutTemplates(profile.weeklyPlan?.workouts)),
    ...normalizeWorkoutTemplates(state.noSeasonConfig?.weeklyPlan?.workouts),
    ...normalizeWorkoutTemplates(legacy?.value),
    ...(normalizePlan(current?.value)?.workouts ?? []),
  ];
  return [...new Map(workouts.map((workout) => [workout.id, workout])).values()];
}

export async function getCurrentWeeklyPlan(): Promise<WeeklyPlan | null> {
  const [currentRow, workouts] = await Promise.all([
    db.settings.get(CURRENT_WEEKLY_PLAN_KEY),
    getWorkoutLibrary(),
  ]);
  const current = normalizePlan(currentRow?.value);
  if (!current) return null;
  const gymDays = { ...current.gymDays };
  for (const [day, id] of Object.entries(gymDays)) {
    if (!workouts.some((workout) => workout.id === id)) delete gymDays[day as Weekday];
  }
  return { ...current, workouts, gymDays };
}

export async function getArchivedWeeklyPlans(): Promise<ArchivedWeeklyPlan[]> {
  return normalizeArchived((await db.settings.get(HISTORY_KEY))?.value);
}

export async function getInactiveSeasonPlans(): Promise<{ id: string; name: string; plan: WeeklyPlan }[]> {
  const state = normalizeSeasonState((await db.settings.get(SEASON_STATE_KEY))?.value);
  return state.profiles.flatMap((profile) => {
    const plan = normalizePlan(profile.weeklyPlan);
    return profile.id !== state.activeSeasonId && plan
      ? [{ id: profile.id, name: profile.name, plan }]
      : [];
  });
}

export async function archiveWeeklyPlanSnapshot(plan: WeeklyPlan): Promise<void> {
  const history = await getArchivedWeeklyPlans();
  const content = (item: WeeklyPlan) => JSON.stringify({
    name: item.name,
    workouts: item.workouts,
    gymDays: item.gymDays,
    cardioDays: item.cardioDays,
    mealSlots: item.mealSlots,
    nutritionGoals: item.nutritionGoals,
  });
  if (history.some((item) => content(item) === content(plan))) return;
  const id = history.some((item) => item.id === plan.id) ? uid() : plan.id;
  await db.settings.put({
    key: HISTORY_KEY,
    value: [...history, { ...plan, id, archivedAt: Date.now() }],
  });
}

function validateWorkouts(workouts: WorkoutTemplate[]) {
  const workoutIds = new Set<string>();
  for (const workout of workouts) {
    if (
      !workout.id ||
      workoutIds.has(workout.id) ||
      !workout.name.trim() ||
      workout.name.length > 80 ||
      workout.exerciseIds.length === 0
    ) throw new Error('Each workout needs a unique ID, a name, and at least one exercise.');
    if (
      workout.dropLayouts &&
      Object.entries(workout.dropLayouts).some(([exerciseId, layout]) =>
        !workout.exerciseIds.includes(exerciseId) ||
        !Array.isArray(layout) ||
        layout.some((count, index) =>
          !Number.isInteger(count) ||
          count < 0 ||
          count > MAX_DROP_STAGES ||
          (count > 0 && workout.setLayouts[exerciseId]?.[index] !== false),
        ),
      )
    ) throw new Error(`Drop-set layouts in "${workout.name}" are invalid.`);
    if (workout.repTargets && normalizeWorkoutTemplates([workout]).length !== 1) {
      throw new Error(`Rep targets in "${workout.name}" are invalid.`);
    }
    if (workout.supersetPairs && !validSupersetPairs(workout.exerciseIds, workout.supersetPairs)) {
      throw new Error(`Superset groups in "${workout.name}" must use adjacent exercises.`);
    }
    workoutIds.add(workout.id);
  }
}

export async function saveWorkoutToLibrary(workout: WorkoutTemplate, newExercises: Exercise[] = []): Promise<void> {
  validateWorkouts([workout]);
  await db.transaction('rw', [db.settings, db.exercises], async () => {
    const usedExercises = newExercises.filter((exercise) => workout.exerciseIds.includes(exercise.id));
    if (usedExercises.length) {
      const existing = await db.exercises.toArray();
      if (usedExercises.some((exercise) => existing.some((item) =>
        item.name.trim().toLowerCase() === exercise.name.trim().toLowerCase() &&
        item.muscle.trim().toLowerCase() === exercise.muscle.trim().toLowerCase(),
      ))) throw new Error('An exercise was added while editing. Reopen this suggestion to use the existing exercise.');
      await db.exercises.bulkAdd(usedExercises);
    }
    const workouts = await getWorkoutLibrary();
    const index = workouts.findIndex((item) => item.id === workout.id);
    if (index < 0) workouts.push(workout);
    else workouts[index] = workout;
    await db.settings.put({ key: WORKOUT_LIBRARY_KEY, value: workouts });
  });
}

export async function deleteWorkoutFromLibrary(workoutId: string): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const workouts = (await getWorkoutLibrary()).filter((workout) => workout.id !== workoutId);
    const plan = normalizePlan((await db.settings.get(CURRENT_WEEKLY_PLAN_KEY))?.value);
    if (plan) {
      const gymDays = { ...plan.gymDays };
      for (const [day, id] of Object.entries(gymDays)) {
        if (id === workoutId) delete gymDays[day as Weekday];
      }
      const updated = { ...plan, gymDays, workouts };
      await db.settings.put({ key: CURRENT_WEEKLY_PLAN_KEY, value: updated });
      await syncSeasonConfig({ weeklyPlan: updated });
    }
    await db.settings.put({ key: WORKOUT_LIBRARY_KEY, value: workouts });
  });
}

export async function saveWeeklyPlan(plan: WeeklyPlan, exercisesToSave: Exercise[] = []): Promise<void> {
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
      !Number.isInteger(cardio.minutes) ||
      cardio.minutes < 1 ||
      cardio.minutes > 600
    ) throw new Error('Cardio needs a valid weekday and duration between 1 and 600 minutes.');
  }
  if (!validateMealSlots(plan.mealSlots ?? [])) {
    throw new Error('Nutrition plan entries need valid names and complete ingredient amounts and units.');
  }
  if (plan.nutritionGoals !== undefined && (!isRecord(plan.nutritionGoals) || !isValidNutrition(plan.nutritionGoals))) {
    throw new Error('Nutrition goals must be non-negative numbers.');
  }
  validateWorkouts(plan.workouts);
  await db.transaction('rw', [db.settings, db.exercises], async () => {
    if (exercisesToSave.length) await db.exercises.bulkPut(exercisesToSave);
    const legacyRow = await db.settings.get('workoutTemplates');
    const library = await getWorkoutLibrary();
    const workouts = [...new Map([...library, ...plan.workouts].map((workout) => [workout.id, workout])).values()];
    const normalized = normalizePlan({ ...plan, name, workouts });
    if (!normalized) throw new Error('The weekly plan is invalid.');
    if (Object.values(normalized.gymDays).some((workoutId) => !normalized.workouts.some((workout) => workout.id === workoutId))) {
      throw new Error('Every scheduled gym day must use a workout saved in this plan.');
    }
    const storedCurrent = normalizePlan((await db.settings.get(CURRENT_WEEKLY_PLAN_KEY))?.value);
    const current = storedCurrent ? { ...storedCurrent, workouts: library } : null;
    // Season copies share the plan ID, so never replace an earlier archive entry by ID.
    if (current && current.id !== normalized.id) await archiveWeeklyPlanSnapshot(current);
    await db.settings.put({ key: CURRENT_WEEKLY_PLAN_KEY, value: normalized });
    await db.settings.put({ key: WORKOUT_LIBRARY_KEY, value: workouts });
    if (legacyRow) await db.settings.put({ key: 'workoutTemplates', value: [] });
    await syncSeasonConfig({ weeklyPlan: normalized });
  });
}

export async function addRecipeToMeal(mealId: string, recipe: MealOption): Promise<void> {
  await db.transaction('rw', [db.settings, db.exercises], async () => {
    const plan = await getCurrentWeeklyPlan();
    const meal = plan?.mealSlots.find((item) => item.id === mealId);
    if (!plan || !meal) throw new Error('This meal is no longer in your nutrition plan.');
    if (!recipe.name.trim()) throw new Error('Give the recipe a name.');
    if (meal.options.length >= MAX_MEAL_OPTIONS) throw new Error(`A meal can hold at most ${MAX_MEAL_OPTIONS} recipes.`);
    await saveWeeklyPlan({
      ...plan,
      mealSlots: plan.mealSlots.map((item) => item.id === mealId ? { ...item, options: [...item.options, recipe] } : item),
    });
  });
}

export function workoutTemplateForDay(plan: WeeklyPlan | null, day: Weekday) {
  const id = plan?.gymDays[day];
  return id ? plan?.workouts.find((template) => template.id === id) ?? null : null;
}
