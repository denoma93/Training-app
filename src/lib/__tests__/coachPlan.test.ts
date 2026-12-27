import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, type Exercise } from '../db';
import {
  COACH_PLAN_FORMAT,
  COACH_PLAN_VERSION,
  parseCoachPlan,
  prepareCoachPlanImport,
} from '../coachPlan';
import { createWeeklyPlan, getArchivedWeeklyPlans, getCurrentWeeklyPlan, saveWeeklyPlan } from '../weeklyPlan';

const trainingFile = {
  format: COACH_PLAN_FORMAT,
  version: COACH_PLAN_VERSION,
  section: 'training',
  name: 'Coach strength plan',
  data: {
    workouts: [{
      id: 'coach-upper',
      name: 'Upper body',
      exerciseIds: ['coach-press', 'coach-row'],
      setLayouts: { 'coach-press': [false, false, false], 'coach-row': [false, false] },
      repTargets: { 'coach-press': [[{ min: 5, max: 7 }], [{ min: 8, max: 10 }]] },
      supersetPairs: [['coach-press', 'coach-row']],
    }],
    exercises: [
      { id: 'coach-press', name: 'Bench Press', muscle: 'Chest', repMin: 6, repMax: 8 },
      { id: 'coach-row', name: 'Coach Cable Row', muscle: 'Back', equipment: 'Cable' },
    ],
    gymDays: { monday: 'coach-upper' },
    cardioDays: { friday: { minutes: 25 } },
  },
};

describe('coach plan files', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('maps known exercises, creates unknown ones, and keeps nutrition when preparing training import', async () => {
    const bench: Exercise = {
      id: 'local-bench',
      name: 'Bench Press',
      muscle: 'Chest',
      videos: [],
      createdAt: 1,
    };
    const current = createWeeklyPlan('Current');
    current.mealSlots = [{ id: 'lunch', name: 'Lunch', options: [] }];
    await saveWeeklyPlan(current);

    const parsed = parseCoachPlan(JSON.stringify(trainingFile));
    const preview = prepareCoachPlanImport(parsed, current, [bench]);

    expect(preview.plan.id).not.toBe(current.id);
    expect(preview.plan.mealSlots).toEqual(current.mealSlots);
    expect(preview.plan.gymDays).toEqual({ monday: 'coach-upper' });
    expect(preview.plan.cardioDays).toEqual({ friday: { minutes: 25 } });
    expect(preview.plan.workouts[0].exerciseIds[0]).toBe(bench.id);
    expect(preview.plan.workouts[0].setLayouts[bench.id]).toEqual([false, false, false]);
    expect(preview.plan.workouts[0].repTargets?.[bench.id]).toEqual([[{ min: 5, max: 7 }], [{ min: 8, max: 10 }]]);
    expect(preview.plan.workouts[0].supersetPairs).toEqual([[bench.id, preview.plan.workouts[0].exerciseIds[1]]]);
    expect(preview.createdExerciseNames).toEqual(['Coach Cable Row']);
    expect(preview.updatedExerciseNames).toEqual(['Bench Press']);
    expect(preview.exercisesToSave.find((exercise) => exercise.id === bench.id)).toMatchObject({ repMin: 6, repMax: 8 });

    await saveWeeklyPlan(preview.plan, preview.exercisesToSave);
    expect(await db.exercises.get(preview.plan.workouts[0].exerciseIds[1])).toMatchObject({
      name: 'Coach Cable Row',
      muscle: 'Back',
      equipment: 'Cable',
    });
    expect(await getCurrentWeeklyPlan()).toMatchObject({ mealSlots: current.mealSlots });
    expect(await getArchivedWeeklyPlans()).toMatchObject([{ id: current.id }]);
  });

  it('replaces nutrition while retaining the current training plan', () => {
    const current = createWeeklyPlan('Current');
    current.workouts = [{
      id: 'local-workout',
      name: 'Workout',
      exerciseIds: ['local-exercise'],
      setLayouts: { 'local-exercise': [false] },
    }];
    current.gymDays.monday = 'local-workout';
    const nutritionFile = {
      format: COACH_PLAN_FORMAT,
      version: COACH_PLAN_VERSION,
      section: 'nutrition',
      name: 'Coach meals',
      data: {
        mealSlots: [{
          id: 'breakfast',
          name: 'Breakfast',
          options: [{
            id: 'oats',
            name: 'Oats',
            ingredients: [{ id: 'oats-ingredient', name: 'Oats', amount: '80', unit: 'g' }],
            instructions: 'Cook with milk.',
          }],
        }],
      },
    };
    const preview = prepareCoachPlanImport(parseCoachPlan(JSON.stringify(nutritionFile)), current, []);

    expect(preview.plan.id).not.toBe(current.id);
    expect(preview.plan.workouts).toEqual(current.workouts);
    expect(preview.plan.gymDays).toEqual(current.gymDays);
    expect(preview.plan.mealSlots).toEqual(nutritionFile.data.mealSlots);
    expect(preview.mealOptionCount).toBe(1);
  });

  it('imports recipes without food matching and keeps them editable', async () => {
    const current = createWeeklyPlan('Current');
    current.cardioDays.friday = { minutes: 25 };
    current.nutritionGoals = { calories: 1800 };
    await saveWeeklyPlan(current);
    const nutritionFile = {
      format: COACH_PLAN_FORMAT,
      version: COACH_PLAN_VERSION,
      section: 'nutrition',
      name: 'Coach recipes',
      data: {
        nutritionGoals: { calories: 2200, protein: 130 },
        mealSlots: [{
          id: 'breakfast',
          name: 'Breakfast',
          plannedOptionId: 'shake',
          options: [{
            id: 'shake',
            name: 'Shake',
            ingredients: [
              { id: 'product', name: 'Unknown branded product', amount: '1,5', unit: 'scoops' },
              {
                id: 'milk', name: 'Milk', amount: '250', unit: 'ml',
                nutrition: { calories: 45, protein: 3.5 },
                nutritionSource: { id: 33, name: 'Milk composition' },
              },
            ],
            instructions: 'Mix and serve.',
          }, {
            id: 'other', name: 'Other', ingredients: [], instructions: 'Prepare as desired.',
          }],
        }],
      },
    };

    const preview = prepareCoachPlanImport(parseCoachPlan(JSON.stringify(nutritionFile)), current, []);
    expect(preview.plan.mealSlots).toEqual(nutritionFile.data.mealSlots);
    expect(preview.plan.nutritionGoals).toEqual(nutritionFile.data.nutritionGoals);
    await saveWeeklyPlan(preview.plan);
    const saved = await getCurrentWeeklyPlan();
    expect(saved).toMatchObject({
      cardioDays: current.cardioDays,
      mealSlots: nutritionFile.data.mealSlots,
      nutritionGoals: nutritionFile.data.nutritionGoals,
    });

    if (!saved) throw new Error('Imported plan was not saved.');
    saved.mealSlots[0].options[0].ingredients[0].amount = '2';
    saved.mealSlots[0].options[0].instructions = 'Blend and serve.';
    await saveWeeklyPlan(saved);
    expect((await getCurrentWeeklyPlan())?.mealSlots[0].options[0]).toMatchObject({
      ingredients: [{ amount: '2', unit: 'scoops' }, { amount: '250', unit: 'ml' }],
      instructions: 'Blend and serve.',
    });
  });

  it('rejects invalid supplied nutrition data instead of silently dropping it', () => {
    const file = {
      format: COACH_PLAN_FORMAT,
      version: COACH_PLAN_VERSION,
      section: 'nutrition',
      name: 'Meals',
      data: {
        mealSlots: [{
          id: 'breakfast',
          name: 'Breakfast',
          options: [{
            id: 'oats',
            name: 'Oats',
            ingredients: [{ id: 'oats', name: 'Oats', amount: '80', unit: 'g', nutrition: { calories: -1 } }],
            instructions: '',
          }],
        }],
      },
    };
    expect(() => parseCoachPlan(JSON.stringify(file))).toThrow(/Ingredient nutrition/);
    file.data.mealSlots[0].options[0].ingredients[0].nutrition.calories = 100;
    expect(() => parseCoachPlan(JSON.stringify({ ...file, data: { ...file.data, nutritionGoals: { protein: 'high' } } }))).toThrow(/Nutrition goals/);
  });

  it('rejects unsupported versions and incomplete meal ingredients', () => {
    expect(() => parseCoachPlan(JSON.stringify({ ...trainingFile, version: 2 }))).toThrow(/version is not supported/);

    const invalidNutrition = {
      format: COACH_PLAN_FORMAT,
      version: COACH_PLAN_VERSION,
      section: 'nutrition',
      name: 'Incomplete meals',
      data: {
        mealSlots: [{
          id: 'breakfast',
          name: 'Breakfast',
          options: [{
            id: 'oats',
            name: 'Oats',
            ingredients: [{ id: 'oats-ingredient', name: 'Oats', amount: '', unit: 'g' }],
            instructions: '',
          }],
        }],
      },
    };
    expect(() => parseCoachPlan(JSON.stringify(invalidNutrition))).toThrow(/Ingredient amount/);
  });
});
