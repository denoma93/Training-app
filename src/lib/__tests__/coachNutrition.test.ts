import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { FOOD_COMPOSITION, gramsFromIngredient, ingredientAlternatives, ingredientWithFood, mealAlternatives, prepareCoachNutrition, reviewComplete } from '../coachNutrition';
import { nutritionForMeal } from '../nutrition';
import { createWeeklyPlan, getCurrentWeeklyPlan, saveWeeklyPlan, type MealIngredient } from '../weeklyPlan';

describe('coach nutrition review', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('matches exact foods locally, converts known weights and does not guess ambiguous names', () => {
    const plan = createWeeklyPlan();
    plan.mealSlots = [{ id: 'm', name: 'Breakfast', options: [{
      id: 'o', name: 'Meal', instructions: '',
      ingredients: [
        { id: 'oats', name: 'Havregryn fullkorn', amount: '0,06', unit: 'kg' },
        { id: 'whey', name: 'Whey brand', amount: '1', unit: 'scoop' },
      ],
    }] }];
    const preview = prepareCoachNutrition(plan);
    const [oats, whey] = preview.mealSlots[0].options[0].ingredients;
    expect(oats).toMatchObject({ amount: '60', unit: 'g', nutrition: { calories: 375 }, nutritionSource: { id: 702 } });
    expect(whey.nutrition).toBeUndefined();
    expect(gramsFromIngredient(whey)).toBeUndefined();
    expect(reviewComplete(preview)).toBe(false);
    expect(plan.mealSlots[0].options[0].ingredients[0].unit).toBe('kg');
  });

  it('calculates alternatives while retaining the original meal and identifies the source', async () => {
    const food = FOOD_COMPOSITION.find((item) => item.id === 702);
    if (!food) throw new Error('Missing source food.');
    const originalIngredient: MealIngredient = ingredientWithFood({ id: 'i', name: 'Oats', amount: '80', unit: 'g' }, food);
    const plan = createWeeklyPlan();
    const quark = FOOD_COMPOSITION.find((item) => item.id === 3243);
    const berries = FOOD_COMPOSITION.find((item) => item.id === 556);
    if (!quark || !berries) throw new Error('Missing source food.');
    const option = { id: 'o', name: 'Meal', instructions: '', ingredients: [
      originalIngredient,
      ingredientWithFood({ id: 'q', name: 'Quark', amount: '150', unit: 'g' }, quark),
      ingredientWithFood({ id: 'b', name: 'Berries', amount: '80', unit: 'g' }, berries),
    ] };
    plan.mealSlots = [{ id: 'm', name: 'Meal', options: [option] }];
    expect(reviewComplete(plan)).toBe(true);
    const alternatives = mealAlternatives(option);
    expect(alternatives.length).toBeGreaterThan(0);
    expect(alternatives.every((meal) => !nutritionForMeal(meal).incomplete)).toBe(true);
    const target = nutritionForMeal(option).values;
    for (const alternative of alternatives) {
      const actual = nutritionForMeal(alternative).values;
      expect(Math.abs(actual.calories - target.calories)).toBeLessThanOrEqual(Math.max(50, target.calories * 0.25));
      expect(Math.abs(actual.protein - target.protein)).toBeLessThanOrEqual(Math.max(5, target.protein * 0.25));
      expect(Math.abs(actual.carbs - target.carbs)).toBeLessThanOrEqual(Math.max(10, target.carbs * 0.25));
      expect(Math.abs(actual.fat - target.fat)).toBeLessThanOrEqual(Math.max(5, target.fat * 0.25));
    }
    expect(ingredientAlternatives(originalIngredient).some((item) => item.nutritionSource?.id === 702)).toBe(false);
    plan.mealSlots[0].options.push(alternatives[0]);
    await saveWeeklyPlan(plan);
    const saved = await getCurrentWeeklyPlan();
    expect(saved?.mealSlots[0].options[0]).toEqual(option);
    expect(saved?.mealSlots[0].options[1]).toEqual(alternatives[0]);
  });

  it('does not present partial nutrition as a target for alternatives', () => {
    const option = { id: 'o', name: 'Meal', instructions: '', ingredients: [{ id: 'i', name: 'Unknown', amount: '2', unit: 'dl' }] };
    expect(mealAlternatives(option)).toEqual([]);
    expect(ingredientAlternatives(option.ingredients[0])).toEqual([]);
    expect(reviewComplete({ ...createWeeklyPlan(), mealSlots: [{ id: 'm', name: 'Meal', options: [option] }] })).toBe(false);
  });

  it('accepts and saves complete manual values, including zero, without a food match', async () => {
    const ingredient: MealIngredient = {
      id: 'i', name: 'Whey', amount: '30', unit: 'g',
      nutrition: { calories: 400, protein: 80, carbs: 10, fat: 0 },
    };
    const option = { id: 'o', name: 'Whey', instructions: '', ingredients: [ingredient] };
    const plan = createWeeklyPlan();
    plan.mealSlots = [{ id: 'm', name: 'Meal', options: [option] }];

    expect(reviewComplete(plan)).toBe(true);
    expect(nutritionForMeal(option).values).toEqual({ calories: 120, protein: 24, carbs: 3, fat: 0 });
    expect(ingredientAlternatives(ingredient).length).toBeGreaterThan(0);
    await saveWeeklyPlan(plan);
    expect((await getCurrentWeeklyPlan())?.mealSlots).toEqual(plan.mealSlots);
  });

  it('blocks manual values that are incomplete, invalid or lack a gram weight', () => {
    const ingredient: MealIngredient = {
      id: 'i', name: 'Whey', amount: '30', unit: 'g',
      nutrition: { calories: 400, protein: 80, carbs: 10 },
    };
    const plan = createWeeklyPlan();
    plan.mealSlots = [{ id: 'm', name: 'Meal', options: [{ id: 'o', name: 'Whey', instructions: '', ingredients: [ingredient] }] }];
    expect(reviewComplete(plan)).toBe(false);
    ingredient.nutrition!.fat = -1;
    expect(reviewComplete(plan)).toBe(false);
    ingredient.nutrition!.fat = NaN;
    expect(reviewComplete(plan)).toBe(false);
    ingredient.nutrition!.fat = 0;
    ingredient.unit = 'scoop';
    expect(reviewComplete(plan)).toBe(false);
    ingredient.unit = 'g';
    ingredient.amount = '';
    expect(reviewComplete(plan)).toBe(false);
  });
});
