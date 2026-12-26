import { uid } from './db';
import type { MealIngredient, MealOption, MealPlanSlot } from './weeklyPlan';

export interface NutritionValues {
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

export const NUTRIENTS = [
  { key: 'calories', label: 'Calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbohydrates', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
] as const;

// Livsmedelsverket, Swedish Food Composition Database, CC BY 4.0; accessed 2026-12-26.
// Values are per 100 g edible portion; food numbers identify the source entries.
export const BASIC_FOODS = [
  { id: 702, name: 'Oats, dry', calories: 375, protein: 9.5, carbs: 64.1, fat: 7 },
  { id: 1170, name: 'Chicken breast, pan-fried without skin', calories: 116, protein: 23, carbs: 0, fat: 2.5 },
  { id: 2515, name: 'Long-grain rice, cooked with salt', calories: 113, protein: 2.5, carbs: 24.6, fat: 0.2 },
  { id: 4939, name: 'Broccoli, cooked from frozen', calories: 26, protein: 2.4, carbs: 2, fat: 0.3 },
  { id: 3243, name: 'Plain quark, 0.2% fat', calories: 64, protein: 10, carbs: 5.2, fat: 0.2 },
  { id: 553, name: 'Banana', calories: 95, protein: 1.1, carbs: 21.3, fat: 0.1 },
  { id: 1559, name: 'Peanut butter', calories: 615, protein: 22.6, carbs: 14.3, fat: 51 },
  { id: 2205, name: 'Egg, boiled', calories: 136, protein: 12.1, carbs: 0, fat: 9.8 },
  { id: 556, name: 'Blueberries, frozen', calories: 43, protein: 0.5, carbs: 7.6, fat: 0.5 },
] as const;

export const MEAL_SUGGESTIONS = [
  {
    name: 'Oatmeal with quark and berries',
    ingredients: [[702, 60], [3243, 150], [556, 80]],
    instructions: 'Cook the oats with water. Serve with quark and berries.',
  },
  {
    name: 'Chicken, rice and broccoli',
    ingredients: [[1170, 150], [2515, 180], [4939, 150]],
    instructions: 'Serve pan-fried chicken and cooked rice with cooked broccoli. Weigh these ingredients after cooking.',
  },
  {
    name: 'Quark, banana and peanut butter',
    ingredients: [[3243, 200], [553, 100], [1559, 15]],
    instructions: 'Serve the quark with banana and peanut butter.',
  },
  {
    name: 'Egg and oatmeal',
    ingredients: [[2205, 100], [702, 50], [553, 100]],
    instructions: 'Cook the oats with water. Serve with boiled eggs and banana.',
  },
] as const;

export function foodIngredient(food: typeof BASIC_FOODS[number], grams = 100): MealIngredient {
  return {
    id: uid(), name: food.name, amount: String(grams), unit: 'g',
    nutrition: { calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat },
  };
}

export function suggestedMeal(suggestion: typeof MEAL_SUGGESTIONS[number]): MealOption {
  return {
    id: uid(), name: suggestion.name, instructions: suggestion.instructions,
    ingredients: suggestion.ingredients.map(([id, grams]) => {
      const food = BASIC_FOODS.find((item) => item.id === id);
      if (!food) throw new Error(`Suggested food ${id} is not available.`);
      return foodIngredient(food, grams);
    }),
  };
}

export function isValidNutrition(value: NutritionValues): boolean {
  return NUTRIENTS.every(({ key }) =>
    value[key] === undefined || (typeof value[key] === 'number' && Number.isFinite(value[key]) && value[key] >= 0),
  );
}

export function isCompleteNutrition(value: NutritionValues | undefined): value is Required<NutritionValues> {
  return !!value && isValidNutrition(value) && NUTRIENTS.every(({ key }) => value[key] !== undefined);
}

export function nutritionForMeal(meal: MealOption): { values: Required<NutritionValues>; incomplete: boolean } {
  const values = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  let incomplete = meal.ingredients.length === 0;
  for (const ingredient of meal.ingredients) {
    const text = ingredient.amount.trim().replace(',', '.');
    const grams = /^\d+(?:\.\d+)?$/.test(text) ? Number(text) : NaN;
    if (ingredient.unit.trim().toLowerCase() !== 'g' || !Number.isFinite(grams) || !isCompleteNutrition(ingredient.nutrition)) {
      incomplete = true;
      continue;
    }
    const nutrition = ingredient.nutrition;
    const contributions = NUTRIENTS.map(({ key }) => (nutrition[key] / 100) * grams);
    if (contributions.some((amount, index) => !Number.isFinite(amount + values[NUTRIENTS[index].key]))) {
      incomplete = true;
      continue;
    }
    NUTRIENTS.forEach(({ key }, index) => { values[key] += contributions[index]; });
  }
  return { values, incomplete };
}

export function nutritionForPlan(slots: MealPlanSlot[]): { values: Required<NutritionValues>; incomplete: boolean } {
  const values = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  let incomplete = slots.length === 0;
  for (const slot of slots) {
    const meal = slot.options.find((option) => option.id === slot.plannedOptionId) ?? slot.options[0];
    if (!meal) {
      incomplete = true;
      continue;
    }
    const result = nutritionForMeal(meal);
    incomplete ||= result.incomplete;
    if (NUTRIENTS.some(({ key }) => !Number.isFinite(values[key] + result.values[key]))) {
      incomplete = true;
      continue;
    }
    for (const { key } of NUTRIENTS) values[key] += result.values[key];
  }
  return { values, incomplete };
}
