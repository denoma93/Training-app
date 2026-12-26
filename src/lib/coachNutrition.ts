import foodData from './foodComposition.json';
import { uid } from './db';
import { BASIC_FOODS, MEAL_SUGGESTIONS, NUTRIENTS, nutritionForMeal, suggestedMeal, type NutritionValues } from './nutrition';
import type { MealIngredient, MealOption, WeeklyPlan } from './weeklyPlan';

export interface FoodComposition {
  id: number;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export const FOOD_COMPOSITION: FoodComposition[] = foodData;

const normalizedName = (value: string) => value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
export const FOOD_BY_ID = new Map(FOOD_COMPOSITION.map((food) => [food.id, food]));
const FOOD_BY_NAME = new Map<string, FoodComposition[]>();
for (const food of FOOD_COMPOSITION) {
  const name = normalizedName(food.name);
  FOOD_BY_NAME.set(name, [...(FOOD_BY_NAME.get(name) ?? []), food]);
}

export function gramsFromIngredient(ingredient: MealIngredient): number | undefined {
  const text = ingredient.amount.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(text)) return undefined;
  const amount = Number(text);
  const unit = ingredient.unit.trim().toLocaleLowerCase();
  const multiplier = unit === 'g' || unit === 'gram' ? 1 : unit === 'kg' ? 1000 : unit === 'mg' ? 0.001 : undefined;
  return multiplier !== undefined && Number.isFinite(amount * multiplier) ? amount * multiplier : undefined;
}

export function ingredientWithFood(ingredient: MealIngredient, food: FoodComposition): MealIngredient {
  return {
    ...ingredient,
    nutrition: { calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat },
    nutritionSource: { id: food.id, name: food.name },
  };
}

export function prepareCoachNutrition(plan: WeeklyPlan): WeeklyPlan {
  return {
    ...plan,
    mealSlots: plan.mealSlots.map((meal) => ({
      ...meal,
      options: meal.options.map((option) => ({
        ...option,
        ingredients: option.ingredients.map((ingredient) => {
          const name = normalizedName(ingredient.name);
          const alias = BASIC_FOODS.find((food) => normalizedName(food.name) === name);
          const matches = alias ? [FOOD_BY_ID.get(alias.id)].filter((food): food is FoodComposition => !!food) : FOOD_BY_NAME.get(name) ?? [];
          const grams = gramsFromIngredient(ingredient);
          const withAmount = grams === undefined ? ingredient : { ...ingredient, amount: String(grams), unit: 'g' };
          return matches.length === 1 ? ingredientWithFood(withAmount, matches[0]) : withAmount;
        }),
      })),
    })),
  };
}

function scaleForTarget(target: Required<NutritionValues>, source: Required<NutritionValues>, min: number, max: number) {
  if (NUTRIENTS.every(({ key }) => target[key] === 0)) return null;
  let numerator = 0;
  let denominator = 0;
  for (const { key } of NUTRIENTS) {
    const weight = 1 / Math.max(target[key], key === 'calories' ? 100 : 10);
    numerator += source[key] * target[key] * weight * weight;
    denominator += source[key] * source[key] * weight * weight;
  }
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return Math.max(min, Math.min(max, numerator / denominator));
}

function closeEnough(target: Required<NutritionValues>, candidate: Required<NutritionValues>): boolean {
  const minimum = { calories: 50, protein: 5, carbs: 10, fat: 5 };
  return NUTRIENTS.every(({ key }) =>
    Math.abs(target[key] - candidate[key]) <= Math.max(target[key] * 0.25, minimum[key]),
  );
}

export function mealAlternatives(original: MealOption): MealOption[] {
  const target = nutritionForMeal(original);
  if (target.incomplete) return [];
  return MEAL_SUGGESTIONS.map((suggestion) => {
    const meal = suggestedMeal(suggestion);
    const source = nutritionForMeal(meal);
    const scale = scaleForTarget(target.values, source.values, 0.25, 4);
    if (scale === null) return null;
    return {
      ...meal,
      name: `${meal.name} (alternative)`,
      ingredients: meal.ingredients.map((ingredient) => {
        const basic = BASIC_FOODS.find((food) => food.name === ingredient.name);
        const food = basic && FOOD_BY_ID.get(basic.id);
        if (!food) throw new Error(`Food data for "${ingredient.name}" is unavailable.`);
        return ingredientWithFood({
          ...ingredient, amount: String(Math.round(Number(ingredient.amount) * scale * 10) / 10),
        }, food);
      }),
    };
  }).filter((meal): meal is MealOption => {
    if (!meal || !closeEnough(target.values, nutritionForMeal(meal).values)) return false;
    return !(
      meal.ingredients.length === original.ingredients.length &&
      meal.ingredients.every((ingredient, index) =>
        ingredient.nutritionSource?.id === original.ingredients[index].nutritionSource?.id &&
        ingredient.amount === original.ingredients[index].amount &&
        ingredient.unit === original.ingredients[index].unit,
      )
    );
  });
}

export function ingredientAlternatives(ingredient: MealIngredient): MealIngredient[] {
  const result = nutritionForMeal({ id: '', name: '', instructions: '', ingredients: [ingredient] });
  if (result.incomplete) return [];
  return BASIC_FOODS.flatMap((basic) => {
    if (basic.id === ingredient.nutritionSource?.id) return [];
    const food = FOOD_BY_ID.get(basic.id);
    if (!food) return [];
    const scale = scaleForTarget(result.values, food, 0.05, 5);
    if (scale === null) return [];
    const replacement = {
      ...ingredientWithFood({ id: uid(), name: basic.name, amount: String(Math.round(scale * 1000) / 10), unit: 'g' }, food),
    };
    const estimate = nutritionForMeal({ id: '', name: '', instructions: '', ingredients: [replacement] });
    return closeEnough(result.values, estimate.values) ? [replacement] : [];
  });
}

export function reviewComplete(plan: WeeklyPlan): boolean {
  return plan.mealSlots.every((meal) => meal.options.length > 0 &&
    meal.options.every((option) => !nutritionForMeal(option).incomplete &&
      option.ingredients.every((ingredient) => !!ingredient.nutritionSource)));
}
