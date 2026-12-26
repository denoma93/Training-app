import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { BASIC_FOODS, foodIngredient, MEAL_SUGGESTIONS, nutritionForMeal, nutritionForPlan, suggestedMeal } from '../nutrition';
import { createWeeklyPlan, getArchivedWeeklyPlans, getCurrentWeeklyPlan, saveWeeklyPlan, type MealPlanSlot } from '../weeklyPlan';

describe('nutrition planning', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('calculates a suggestion using the specified gram amounts and source values', () => {
    const result = nutritionForMeal(suggestedMeal(MEAL_SUGGESTIONS[0]));
    expect(result.incomplete).toBe(false);
    expect(result.values.calories).toBeCloseTo(355.4);
    expect(result.values.protein).toBeCloseTo(21.1);
    expect(result.values.carbs).toBeCloseTo(52.34);
    expect(result.values.fat).toBeCloseTo(4.9);
  });

  it('marks unknown, non-gram and invalid amounts incomplete instead of treating them as zero', () => {
    const oats = foodIngredient(BASIC_FOODS[0], 50);
    const meal = {
      id: 'm', name: 'Meal', instructions: '',
      ingredients: [
        oats,
        { id: 'unknown', name: 'Whey', amount: '30', unit: 'g' },
        { ...foodIngredient(BASIC_FOODS[5]), unit: 'pieces' },
        { ...foodIngredient(BASIC_FOODS[5]), amount: '1/2' },
      ],
    };
    const result = nutritionForMeal(meal);
    expect(result.incomplete).toBe(true);
    expect(result.values.calories).toBeCloseTo(187.5);
    meal.ingredients[1].nutrition = { calories: 400, protein: 80, carbs: 10, fat: 5 };
    expect(nutritionForMeal(meal).values.calories).toBeCloseTo(307.5);
  });

  it('counts only the chosen alternative and flags meals with no options', () => {
    const first = suggestedMeal(MEAL_SUGGESTIONS[0]);
    const second = suggestedMeal(MEAL_SUGGESTIONS[1]);
    const slots: MealPlanSlot[] = [{ id: 'slot', name: 'Lunch', options: [first, second], plannedOptionId: second.id }];
    expect(nutritionForPlan(slots).values.calories).toBeCloseTo(nutritionForMeal(second).values.calories);
    expect(nutritionForPlan([...slots, { id: 'empty', name: 'Snack', options: [] }]).incomplete).toBe(true);
  });

  it('persists goals, custom values and selected options through edits and archival', async () => {
    const first = suggestedMeal(MEAL_SUGGESTIONS[0]);
    const second = suggestedMeal(MEAL_SUGGESTIONS[1]);
    first.ingredients.push({
      id: 'whey', name: 'Whey', amount: '30', unit: 'g',
      nutrition: { calories: 400, protein: 80, carbs: 10, fat: 5 },
    });
    const plan = createWeeklyPlan('Nutrition');
    plan.nutritionGoals = { calories: 2200, protein: 150, carbs: 250, fat: 0 };
    plan.mealSlots = [{ id: 'meal', name: 'Meal', options: [first, second], plannedOptionId: second.id }];
    await saveWeeklyPlan(plan);
    expect(await getCurrentWeeklyPlan()).toMatchObject({ nutritionGoals: plan.nutritionGoals, mealSlots: plan.mealSlots });
    await saveWeeklyPlan(createWeeklyPlan('Next'));
    expect(await getArchivedWeeklyPlans()).toMatchObject([{ nutritionGoals: plan.nutritionGoals, mealSlots: plan.mealSlots }]);
  });

  it('rejects invalid nutrient values and keeps legacy meals without nutrient data', async () => {
    const plan = createWeeklyPlan('Old');
    plan.mealSlots = [{ id: 'm', name: 'Meal', options: [{
      id: 'o', name: 'Old option', instructions: '',
      ingredients: [{ id: 'i', name: 'Food', amount: '1', unit: 'portion' }],
    }] }];
    await saveWeeklyPlan(plan);
    expect((await getCurrentWeeklyPlan())?.mealSlots).toEqual(plan.mealSlots);
    plan.nutritionGoals = { protein: -1 };
    await expect(saveWeeklyPlan(plan)).rejects.toThrow(/Nutrition goals/);
    delete plan.nutritionGoals;
    plan.mealSlots[0].options[0].ingredients[0].nutrition = { fat: NaN };
    await expect(saveWeeklyPlan(plan)).rejects.toThrow(/Nutrition plan/);
  });
});
