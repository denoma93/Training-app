import { uid, type Exercise, type WorkoutTemplate } from './db';
import { normalizeWorkoutTemplates } from './settings';
import {
  isValidMealPlanSlots,
  MAX_MEALS_PER_DAY,
  WEEKDAYS,
  type CardioDayPlan,
  type MealPlanSlot,
  type WeeklyPlan,
  type Weekday,
} from './weeklyPlan';
import { validSupersetPairs } from './supersets';
import { NUTRIENTS, type NutritionValues } from './nutrition';

export const COACH_PLAN_FORMAT = 'training-app-coach-plan';
export const COACH_PLAN_VERSION = 1;
export const MAX_COACH_PLAN_FILE_SIZE = 1_000_000;

export interface CoachExercise {
  id: string;
  name: string;
  muscle: string;
  equipment?: string;
  repMin?: number;
  repMax?: number;
  increment?: number;
}

interface CoachTrainingData {
  workouts: WorkoutTemplate[];
  exercises: CoachExercise[];
  gymDays: Partial<Record<Weekday, string>>;
  cardioDays: Partial<Record<Weekday, CardioDayPlan>>;
}

interface CoachNutritionData {
  mealSlots: MealPlanSlot[];
  nutritionGoals?: NutritionValues;
}

export interface CoachTrainingPlanFile {
  format: typeof COACH_PLAN_FORMAT;
  version: typeof COACH_PLAN_VERSION;
  section: 'training';
  name: string;
  data: CoachTrainingData;
}

export interface CoachNutritionPlanFile {
  format: typeof COACH_PLAN_FORMAT;
  version: typeof COACH_PLAN_VERSION;
  section: 'nutrition';
  name: string;
  data: CoachNutritionData;
}

export type CoachPlanFile = CoachTrainingPlanFile | CoachNutritionPlanFile;

export interface CoachPlanImportPreview {
  section: CoachPlanFile['section'];
  sourceName: string;
  plan: WeeklyPlan;
  exercisesToSave: Exercise[];
  createdExerciseNames: string[];
  updatedExerciseNames: string[];
  workoutCount: number;
  exerciseCount: number;
  mealCount: number;
  mealOptionCount: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    throw new Error(`${label} must be between 1 and ${maxLength} characters.`);
  }
  return value.trim();
}

const identity = (name: string, muscle: string) => `${name.trim().toLocaleLowerCase()}\u0000${muscle.trim().toLocaleLowerCase()}`;

function parseCoachExerciseDetails(value: unknown): CoachExercise[] {
  if (!Array.isArray(value) || value.length > 200) {
    throw new Error('The coach file must include a valid exercise list.');
  }
  const ids = new Set<string>();
  const identities = new Set<string>();
  return value.map((item) => {
    if (!isRecord(item)) throw new Error('An exercise entry in the coach file is invalid.');
    const id = requiredText(item.id, 'Exercise ID', 120);
    if (ids.has(id)) throw new Error('The coach file contains duplicate exercise IDs.');
    ids.add(id);
    const name = requiredText(item.name, 'Exercise name', 100);
    const muscle = requiredText(item.muscle, 'Exercise muscle group', 80);
    const exerciseIdentity = identity(name, muscle);
    if (identities.has(exerciseIdentity)) throw new Error(`The coach file contains duplicate exercise details for "${name}".`);
    identities.add(exerciseIdentity);
    const exercise: CoachExercise = {
      id,
      name,
      muscle,
    };
    if (item.equipment !== undefined) {
      exercise.equipment = requiredText(item.equipment, 'Exercise equipment', 100);
    }
    const hasRepMin = item.repMin !== undefined;
    const hasRepMax = item.repMax !== undefined;
    if (hasRepMin !== hasRepMax) throw new Error(`Exercise "${exercise.name}" needs both minimum and maximum target reps.`);
    if (hasRepMin) {
      if (
        !Number.isInteger(item.repMin) ||
        !Number.isInteger(item.repMax) ||
        (item.repMin as number) < 1 ||
        (item.repMax as number) > 100 ||
        (item.repMin as number) > (item.repMax as number)
      ) throw new Error(`Exercise "${exercise.name}" has an invalid target rep range.`);
      exercise.repMin = item.repMin as number;
      exercise.repMax = item.repMax as number;
    }
    if (item.increment !== undefined) {
      if (typeof item.increment !== 'number' || !Number.isFinite(item.increment) || item.increment <= 0 || item.increment > 100) {
        throw new Error(`Exercise "${exercise.name}" has an invalid weight increment.`);
      }
      exercise.increment = item.increment;
    }
    return exercise;
  });
}

function parseTrainingData(value: unknown): CoachTrainingData {
  if (!isRecord(value)) throw new Error('The training section in the coach file is missing.');
  if (!Array.isArray(value.workouts) || value.workouts.length > 100) {
    throw new Error('The coach file must include a valid workout list.');
  }
  const workouts = normalizeWorkoutTemplates(value.workouts);
  if (workouts.length !== value.workouts.length) {
    throw new Error('One or more workouts in the coach file are invalid.');
  }
  const workoutIds = new Set<string>();
  const exerciseIds = new Set<string>();
  for (const workout of workouts) {
    if (
      !workout.id.trim() ||
      workoutIds.has(workout.id) ||
      !workout.name.trim() ||
      workout.name.length > 80 ||
      !workout.exerciseIds.length ||
      new Set(workout.exerciseIds).size !== workout.exerciseIds.length
    ) throw new Error(`Workout "${workout.name || 'unnamed'}" is invalid.`);
    workoutIds.add(workout.id);
    for (const id of workout.exerciseIds) exerciseIds.add(id);
    for (const id of [
      ...Object.keys(workout.setLayouts),
      ...Object.keys(workout.dropLayouts ?? {}),
      ...Object.keys(workout.repTargets ?? {}),
      ...Object.keys(workout.exerciseVariants ?? {}),
    ]) {
      if (!workout.exerciseIds.includes(id)) {
        throw new Error(`Workout "${workout.name}" contains settings for an exercise it does not include.`);
      }
    }
    if (workout.exerciseVariants !== undefined) {
      if (!isRecord(workout.exerciseVariants)) throw new Error(`Workout "${workout.name}" has invalid exercise variations.`);
      for (const [id, variants] of Object.entries(workout.exerciseVariants)) {
        if (
          !workout.exerciseIds.includes(id) ||
          !isRecord(variants) ||
          !Object.values(variants).every((variant) => typeof variant === 'string')
        ) throw new Error(`Workout "${workout.name}" has invalid exercise variations.`);
      }
    }
  }
  const exercises = parseCoachExerciseDetails(value.exercises);
  const exerciseDetailsIds = new Set(exercises.map(({ id }) => id));
  if (
    exerciseDetailsIds.size !== exerciseIds.size ||
    [...exerciseIds].some((id) => !exerciseDetailsIds.has(id))
  ) throw new Error('The coach file is missing exercise details required by its workouts.');

  if (!isRecord(value.gymDays) || !isRecord(value.cardioDays)) {
    throw new Error('The training schedule in the coach file is invalid.');
  }
  const validDays = new Set<string>(WEEKDAYS.map(({ id }) => id));
  const gymDays: CoachTrainingData['gymDays'] = {};
  for (const [day, workoutId] of Object.entries(value.gymDays)) {
    if (!validDays.has(day) || typeof workoutId !== 'string' || !workoutIds.has(workoutId)) {
      throw new Error('The coach file contains an invalid gym schedule.');
    }
    gymDays[day as Weekday] = workoutId;
  }
  const cardioDays: CoachTrainingData['cardioDays'] = {};
  for (const [day, cardio] of Object.entries(value.cardioDays)) {
    if (
      !validDays.has(day) ||
      !isRecord(cardio) ||
      !Number.isInteger(cardio.minutes) ||
      (cardio.minutes as number) < 1 ||
      (cardio.minutes as number) > 600
    ) throw new Error('The coach file contains an invalid cardio schedule.');
    cardioDays[day as Weekday] = { minutes: cardio.minutes as number };
  }
  if (!workouts.length && !Object.keys(gymDays).length && !Object.keys(cardioDays).length) {
    throw new Error('The coach file does not contain a training plan.');
  }
  return { workouts, exercises, gymDays, cardioDays };
}

function parseNutritionValues(value: unknown, label: string): NutritionValues {
  if (!isRecord(value)) throw new Error(`${label} must contain valid nutrition values.`);
  const result: NutritionValues = {};
  for (const { key } of NUTRIENTS) {
    const number = value[key];
    if (number === undefined) continue;
    if (typeof number !== 'number' || !Number.isFinite(number) || number < 0) {
      throw new Error(`${label} must contain valid nutrition values.`);
    }
    result[key] = number;
  }
  return result;
}

function parseMealSlots(value: unknown): MealPlanSlot[] {
  if (!Array.isArray(value) || value.length > MAX_MEALS_PER_DAY) {
    throw new Error('The nutrition section must include a valid meal list.');
  }
  const meals = value.map((item): MealPlanSlot => {
    if (!isRecord(item) || !Array.isArray(item.options)) {
      throw new Error('A meal entry in the coach file is invalid.');
    }
    const options = item.options.map((option): MealPlanSlot['options'][number] => {
      if (!isRecord(option) || !Array.isArray(option.ingredients)) {
        throw new Error('A meal option in the coach file is invalid.');
      }
      const ingredients = option.ingredients.map((ingredient): MealPlanSlot['options'][number]['ingredients'][number] => {
        if (!isRecord(ingredient)) throw new Error('An ingredient entry in the coach file is invalid.');
        const source = ingredient.nutritionSource;
        if (source !== undefined && (!isRecord(source) || !Number.isInteger(source.id) ||
          typeof source.name !== 'string' || !source.name.trim())) {
          throw new Error('An ingredient nutrition source in the coach file is invalid.');
        }
        return {
          id: requiredText(ingredient.id, 'Ingredient ID', 120),
          name: requiredText(ingredient.name, 'Ingredient name', 100),
          amount: requiredText(ingredient.amount, 'Ingredient amount', 40),
          unit: requiredText(ingredient.unit, 'Ingredient unit', 30),
          ...(ingredient.nutrition !== undefined ? { nutrition: parseNutritionValues(ingredient.nutrition, 'Ingredient nutrition') } : {}),
          ...(isRecord(source) && typeof source.id === 'number' && typeof source.name === 'string'
            ? { nutritionSource: { id: source.id, name: source.name.trim() } } : {}),
        };
      });
      if (typeof option.instructions !== 'string') {
        throw new Error('Meal instructions in the coach file must be text.');
      }
      return {
        id: requiredText(option.id, 'Meal option ID', 120),
        name: requiredText(option.name, 'Meal option name', 100),
        ingredients,
        instructions: option.instructions,
      };
    });
    return {
      id: requiredText(item.id, 'Meal ID', 120),
      name: requiredText(item.name, 'Meal name', 60),
      options,
      ...(item.plannedOptionId !== undefined ? { plannedOptionId: requiredText(item.plannedOptionId, 'Planned option ID', 120) } : {}),
    };
  });
  if (!isValidMealPlanSlots(meals)) {
    throw new Error('The coach file contains invalid nutrition plan entries.');
  }
  return meals;
}

export function parseCoachPlan(text: string): CoachPlanFile {
  if (text.length > MAX_COACH_PLAN_FILE_SIZE) throw new Error('Coach plan files must be smaller than 1 MB.');
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, '').trim());
  } catch {
    throw new Error('This is not a valid coach plan file.');
  }
  if (!isRecord(value) || value.format !== COACH_PLAN_FORMAT) {
    throw new Error('This file is not a supported coach plan.');
  }
  if (value.version !== COACH_PLAN_VERSION) {
    throw new Error(`This coach plan version is not supported (expected version ${COACH_PLAN_VERSION}).`);
  }
  const name = requiredText(value.name, 'Plan name', 60);
  if (!isRecord(value.data)) throw new Error('The coach plan data is missing.');
  if (value.section === 'training') {
    return {
      format: COACH_PLAN_FORMAT,
      version: COACH_PLAN_VERSION,
      section: 'training',
      name,
      data: parseTrainingData(value.data),
    };
  }
  if (value.section === 'nutrition') {
    const mealSlots = parseMealSlots(value.data.mealSlots);
    if (!mealSlots.length) throw new Error('The coach file does not contain a nutrition plan.');
    return {
      format: COACH_PLAN_FORMAT,
      version: COACH_PLAN_VERSION,
      section: 'nutrition',
      name,
      data: {
        mealSlots,
        ...(value.data.nutritionGoals !== undefined
          ? { nutritionGoals: parseNutritionValues(value.data.nutritionGoals, 'Nutrition goals') } : {}),
      },
    };
  }
  throw new Error('Choose a coach file for either a training or nutrition plan.');
}

function remapRecord<T>(record: Record<string, T>, idMap: Map<string, string>): Record<string, T> {
  return Object.fromEntries(Object.entries(record).map(([id, value]) => {
    const mappedId = idMap.get(id);
    if (!mappedId) throw new Error('The coach file references an unknown exercise.');
    return [mappedId, value];
  }));
}

export function prepareCoachPlanImport(
  coachPlan: CoachPlanFile,
  currentPlan: WeeklyPlan,
  localExercises: Exercise[],
): CoachPlanImportPreview {
  const plan: WeeklyPlan = {
    ...currentPlan,
    id: uid(),
  };
  const exerciseUpdates = new Map<string, Exercise>();
  const createdExerciseNames: string[] = [];
  const updatedExerciseNames: string[] = [];
  let workoutCount = 0;
  let exerciseCount = 0;
  let mealOptionCount = 0;

  if (coachPlan.section === 'training') {
    const localById = new Map(localExercises.map((exercise) => [exercise.id, exercise]));
    const localByIdentity = new Map(localExercises.map((exercise) => [identity(exercise.name, exercise.muscle), exercise]));
    const idMap = new Map<string, string>();
    for (const details of coachPlan.data.exercises) {
      const existingById = localById.get(details.id);
      const existing = existingById && identity(existingById.name, existingById.muscle) === identity(details.name, details.muscle)
        ? existingById
        : localByIdentity.get(identity(details.name, details.muscle));
      if (existing) {
        idMap.set(details.id, existing.id);
        if (
          details.repMin !== undefined ||
          details.increment !== undefined ||
          (details.equipment && !existing.equipment)
        ) {
          updatedExerciseNames.push(details.name);
          exerciseUpdates.set(existing.id, {
            ...existing,
            ...(details.repMin !== undefined && details.repMax !== undefined
              ? { repMin: details.repMin, repMax: details.repMax }
              : {}),
            ...(details.increment !== undefined ? { increment: details.increment } : {}),
            ...(!existing.equipment && details.equipment ? { equipment: details.equipment } : {}),
          });
        }
        continue;
      }
      const created: Exercise = {
        id: uid(),
        name: details.name,
        muscle: details.muscle,
        videos: [],
        createdAt: Date.now(),
        ...(details.equipment ? { equipment: details.equipment } : {}),
        ...(details.repMin !== undefined ? { repMin: details.repMin, repMax: details.repMax } : {}),
        ...(details.increment !== undefined ? { increment: details.increment } : {}),
      };
      idMap.set(details.id, created.id);
      localById.set(created.id, created);
      localByIdentity.set(identity(created.name, created.muscle), created);
      exerciseUpdates.set(created.id, created);
      createdExerciseNames.push(created.name);
    }

    const workouts = coachPlan.data.workouts.map((workout) => {
      const exerciseIds = workout.exerciseIds.map((id) => idMap.get(id) ?? '');
      if (!exerciseIds.every(Boolean) || new Set(exerciseIds).size !== exerciseIds.length) {
        throw new Error(`Exercises in "${workout.name}" map to duplicate entries on this device.`);
      }
      const supersetPairs = workout.supersetPairs?.map(([first, second]) => [
        idMap.get(first) ?? '',
        idMap.get(second) ?? '',
      ] as [string, string]);
      if (supersetPairs && !validSupersetPairs(exerciseIds, supersetPairs)) {
        throw new Error(`Superset links in "${workout.name}" could not be mapped safely.`);
      }
      return {
        ...workout,
        exerciseIds,
        setLayouts: remapRecord(workout.setLayouts, idMap),
        ...(workout.dropLayouts ? { dropLayouts: remapRecord(workout.dropLayouts, idMap) } : {}),
        ...(workout.repTargets ? { repTargets: remapRecord(workout.repTargets, idMap) } : {}),
        ...(workout.exerciseVariants ? { exerciseVariants: remapRecord(workout.exerciseVariants, idMap) } : {}),
        ...(supersetPairs ? { supersetPairs } : {}),
      };
    });
    const workoutIds = new Set(workouts.map((workout) => workout.id));
    if (Object.values(coachPlan.data.gymDays).some((workoutId) => workoutId && !workoutIds.has(workoutId))) {
      throw new Error('The coach plan schedule refers to a missing workout.');
    }
    Object.assign(plan, {
      workouts,
      gymDays: structuredClone(coachPlan.data.gymDays),
      cardioDays: structuredClone(coachPlan.data.cardioDays),
    });
    workoutCount = workouts.length;
    exerciseCount = new Set(workouts.flatMap((workout) => workout.exerciseIds)).size;
  } else {
    Object.assign(plan, {
      mealSlots: structuredClone(coachPlan.data.mealSlots),
      ...(coachPlan.data.nutritionGoals !== undefined ? { nutritionGoals: structuredClone(coachPlan.data.nutritionGoals) } : {}),
    });
    mealOptionCount = coachPlan.data.mealSlots.reduce((count, meal) => count + meal.options.length, 0);
  }

  return {
    section: coachPlan.section,
    sourceName: coachPlan.name,
    plan,
    exercisesToSave: [...exerciseUpdates.values()],
    createdExerciseNames,
    updatedExerciseNames,
    workoutCount,
    exerciseCount,
    mealCount: coachPlan.section === 'nutrition' ? coachPlan.data.mealSlots.length : 0,
    mealOptionCount,
  };
}
