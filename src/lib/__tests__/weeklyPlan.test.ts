import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { addRecipeToMeal, createWeeklyPlan, deleteWorkoutFromLibrary, getArchivedWeeklyPlans, getCurrentWeeklyPlan, getWorkoutLibrary, saveWeeklyPlan, saveWorkoutToLibrary, weekdayForDate, workoutTemplateForDay } from '../weeklyPlan';
import { moveSupersetBlock, supersetBlocks, validSupersetPairs } from '../supersets';

describe('weekly plan', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('archives the previous plan when a new current plan is saved', async () => {
    const first = createWeeklyPlan('First');
    first.workouts = [{ id: 'workout-a', name: 'Workout A', exerciseIds: ['squat'], setLayouts: { squat: [false, false, false] } }];
    first.gymDays.monday = 'workout-a';
    await saveWeeklyPlan(first);

    const next = createWeeklyPlan('Next');
    next.cardioDays.friday = { minutes: 25 };
    await saveWeeklyPlan(next);

    expect(await getCurrentWeeklyPlan()).toEqual({ ...next, workouts: first.workouts });
    expect(await getArchivedWeeklyPlans()).toMatchObject([{ ...first, archivedAt: expect.any(Number) }]);
  });

  it('updates the current plan without creating an archive entry', async () => {
    const plan = createWeeklyPlan('Current');
    await saveWeeklyPlan(plan);
    await saveWeeklyPlan({ ...plan, name: 'Updated' });

    expect((await getCurrentWeeklyPlan())?.name).toBe('Updated');
    expect(await getArchivedWeeklyPlans()).toEqual([]);
  });

  it('keeps minutes and ignores legacy cardio variants when loading a plan', async () => {
    await db.settings.put({
      key: 'currentWeeklyPlan',
      value: {
        id: 'legacy-plan',
        name: 'Legacy plan',
        workouts: [],
        gymDays: {},
        cardioDays: { friday: { variant: 'post-workout', minutes: 25 } },
      },
    });

    expect(await getCurrentWeeklyPlan()).toMatchObject({
      cardioDays: { friday: { minutes: 25 } },
    });
    expect((await getCurrentWeeklyPlan())?.cardioDays.friday).not.toHaveProperty('variant');
  });

  it('saves drop-set layouts and adjacent superset links in a plan', async () => {
    const plan = createWeeklyPlan('Superset plan');
    plan.workouts = [{
      id: 'upper',
      name: 'Upper',
      exerciseIds: ['row', 'press'],
      setLayouts: { row: [false, false], press: [false] },
      dropLayouts: { row: [2, 0], press: [0] },
      repTargets: { row: [[{ min: 6, max: 8 }, { min: 10, max: 12 }, null], [{ min: 8, max: 10 }]] },
      supersetPairs: [['row', 'press']],
    }];
    await saveWeeklyPlan(plan);

    expect((await getCurrentWeeklyPlan())?.workouts).toEqual(plan.workouts);
  });

  it('rejects invalid per-set rep targets rather than losing the workout on save', async () => {
    const plan = createWeeklyPlan();
    plan.workouts = [{
      id: 'upper', name: 'Upper', exerciseIds: ['row'],
      setLayouts: { row: [false] },
      repTargets: { row: [[{ min: 12, max: 8 }]] },
    }];
    await expect(saveWeeklyPlan(plan)).rejects.toThrow(/Rep targets/);
  });

  it('saves meal slots with recipe alternatives, ingredients, amounts, and instructions', async () => {
    const plan = createWeeklyPlan('Nutrition');
    plan.mealSlots = [{
      id: 'lunch',
      name: 'Lunch',
      options: [{
        id: 'chicken-bowl',
        name: 'Chicken bowl',
        ingredients: [
          { id: 'chicken', name: 'Chicken', amount: '150', unit: 'g' },
          { id: 'rice', name: 'Rice', amount: '1', unit: 'dl' },
        ],
        instructions: 'Boil the rice and pan-fry the chicken.',
      }],
    }];
    await saveWeeklyPlan(plan);

    expect((await getCurrentWeeklyPlan())?.mealSlots).toEqual(plan.mealSlots);
  });

  it('rejects incomplete ingredient amounts in a meal plan', async () => {
    const plan = createWeeklyPlan('Incomplete nutrition');
    plan.mealSlots = [{
      id: 'breakfast',
      name: 'Breakfast',
      options: [{
        id: 'oats',
        name: 'Oats',
        ingredients: [{ id: 'oats-ingredient', name: 'Oats', amount: '', unit: 'g' }],
        instructions: '',
      }],
    }];

    await expect(saveWeeklyPlan(plan)).rejects.toThrow(/Nutrition plan/);
  });

  it('keeps superset exercises together when reordering workout blocks', () => {
    const ids = ['a', 'b', 'c'];
    const pairs: [string, string][] = [['b', 'c']];
    expect(validSupersetPairs(ids, pairs)).toBe(true);
    expect(supersetBlocks(ids, pairs)).toEqual([['a'], ['b', 'c']]);
    expect(moveSupersetBlock(ids, pairs, 'c', -1)).toEqual(['b', 'c', 'a']);
    expect(validSupersetPairs(ids, [['a', 'c']])).toBe(false);
  });

  it('migrates legacy saved workouts into the library when saving a plan', async () => {
    const workout = {
      id: 'legacy-workout',
      name: 'Legacy workout',
      exerciseIds: ['squat'],
      setLayouts: { squat: [false, false, false] },
    };
    await db.settings.put({ key: 'workoutTemplates', value: [workout] });
    const plan = createWeeklyPlan('Migrated');
    plan.workouts = [workout];
    plan.gymDays.monday = workout.id;

    await saveWeeklyPlan(plan);

    expect(await getCurrentWeeklyPlan()).toMatchObject({ workouts: [workout], gymDays: { monday: workout.id } });
    expect(await getWorkoutLibrary()).toEqual([workout]);
    expect((await db.settings.get('workoutTemplates'))?.value).toEqual([]);
  });

  it('saves and edits a workout independently while keeping its scheduled day linked', async () => {
    const workout = { id: 'upper', name: 'Upper', exerciseIds: ['row'], setLayouts: { row: [false] } };
    await saveWorkoutToLibrary(workout);
    expect(await getCurrentWeeklyPlan()).toBeNull();
    const plan = createWeeklyPlan('Week', await getWorkoutLibrary());
    plan.gymDays.monday = workout.id;
    await saveWeeklyPlan(plan);
    await saveWorkoutToLibrary({ ...workout, name: 'Updated upper' });
    expect(workoutTemplateForDay(await getCurrentWeeklyPlan(), 'monday')?.name).toBe('Updated upper');
    const next = createWeeklyPlan('Next week');
    await saveWeeklyPlan(next);
    expect(await getWorkoutLibrary()).toMatchObject([{ id: workout.id, name: 'Updated upper' }]);
  });

  it('keeps existing workouts on coach-style plan replacement and clears assignments on deletion', async () => {
    const old = { id: 'old', name: 'Old', exerciseIds: ['row'], setLayouts: { row: [false] } };
    const imported = { id: 'imported', name: 'Imported', exerciseIds: ['squat'], setLayouts: { squat: [false] } };
    const first = createWeeklyPlan('First', [old]);
    first.gymDays.monday = old.id;
    await saveWeeklyPlan(first);
    const next = createWeeklyPlan('Imported', [imported]);
    next.gymDays.friday = imported.id;
    await saveWeeklyPlan(next);
    expect((await getWorkoutLibrary()).map((workout) => workout.id)).toEqual(['old', 'imported']);
    await deleteWorkoutFromLibrary(imported.id);
    expect(await getCurrentWeeklyPlan()).toMatchObject({ gymDays: {}, workouts: [old] });
    expect((await getArchivedWeeklyPlans())[0].gymDays.monday).toBe(old.id);
  });

  it('adds a recipe to only the chosen meal of the current plan', async () => {
    const existing = { id: 'oats', name: 'Oats', ingredients: [], instructions: '' };
    const added = { id: 'eggs', name: 'Eggs', ingredients: [], instructions: 'Boil.' };
    const plan = createWeeklyPlan('Current');
    plan.mealSlots = [
      { id: 'breakfast', name: 'Breakfast', options: [existing] },
      { id: 'lunch', name: 'Lunch', options: [] },
    ];
    await saveWeeklyPlan(plan);

    await addRecipeToMeal('breakfast', added);

    expect((await getCurrentWeeklyPlan())?.mealSlots).toEqual([
      { id: 'breakfast', name: 'Breakfast', options: [existing, added] },
      plan.mealSlots[1],
    ]);
    expect(await getArchivedWeeklyPlans()).toEqual([]);
    await expect(addRecipeToMeal('lunch', { ...added, name: ' ' })).rejects.toThrow('name');
    await expect(addRecipeToMeal('dinner', added)).rejects.toThrow('no longer');
    expect((await getCurrentWeeklyPlan())?.mealSlots[1].options).toEqual([]);
  });

  it('maps local calendar dates to weekdays with Monday as the first day', () => {
    expect(weekdayForDate('2026-12-14')).toBe('monday');
    expect(weekdayForDate('2026-12-20')).toBe('sunday');
  });
});
