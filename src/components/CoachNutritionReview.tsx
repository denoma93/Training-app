import { useState } from 'react';
import { uid } from '../lib/db';
import { FOOD_BY_ID, FOOD_COMPOSITION, gramsFromIngredient, ingredientAlternatives, ingredientWithFood, mealAlternatives } from '../lib/coachNutrition';
import { isCompleteNutrition, NUTRIENTS, nutritionForMeal } from '../lib/nutrition';
import { MAX_MEAL_OPTIONS, type MealIngredient, type MealOption, type WeeklyPlan } from '../lib/weeklyPlan';

export function CoachNutritionReview({ plan, onChange }: { plan: WeeklyPlan; onChange: (plan: WeeklyPlan) => void }) {
  const [searches, setSearches] = useState<Record<string, string>>({});
  const [manualEntries, setManualEntries] = useState<Record<string, boolean>>({});
  const [addedOptions, setAddedOptions] = useState<string[]>([]);

  function updateOption(mealId: string, optionId: string, update: (option: MealOption) => MealOption) {
    onChange({
      ...plan,
      mealSlots: plan.mealSlots.map((meal) => meal.id !== mealId ? meal : {
        ...meal, options: meal.options.map((option) => option.id === optionId ? update(option) : option),
      }),
    });
  }

  function updateIngredient(mealId: string, optionId: string, ingredientId: string, update: (ingredient: MealIngredient) => MealIngredient) {
    updateOption(mealId, optionId, (option) => ({
      ...option,
      ingredients: option.ingredients.map((ingredient) => ingredient.id === ingredientId ? update(ingredient) : ingredient),
    }));
  }

  function addOption(mealId: string, option: MealOption) {
    setAddedOptions((current) => [...current, option.id]);
    onChange({
      ...plan,
      mealSlots: plan.mealSlots.map((meal) => meal.id === mealId
        ? { ...meal, options: [...meal.options, option] }
        : meal),
    });
  }

  return (
    <div className="coach-nutrition-review">
      <p className="muted small">
        Review each food and its weight. Search and calculations stay on this device.
        Amounts are for the food as described, including whether it is raw or cooked. Choose a representative match;
        branded products such as whey may differ and unrelated foods will not give a valid estimate. If no suitable match
        exists, enter the product's nutrition values per 100 g manually.
      </p>
      <p className="muted small">
        Alternatives are approximate, not guaranteed to match every target. Check ingredients, allergens and suitability before adding them.
        Source: <a href="https://www.livsmedelsverket.se/om-oss/psidata/livsmedelsdatabasen" target="_blank" rel="noreferrer">Swedish Food Agency food composition database</a>, version 2026-07-01, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.
      </p>
      <p className="muted small">Alternatives use the app's basic foods and recipes. Values are within 25% of each target or within 50 kcal, 5 g protein, 10 g carbs and 5 g fat, whichever is larger. Suitable matches may not exist.</p>
      {plan.mealSlots.map((meal) => (
        <section className="card coach-nutrition-meal" key={meal.id}>
          <strong>{meal.name}</strong>
          {meal.options.length === 0 && <p className="error small">This meal has no options. Add one to the coach file before importing.</p>}
          {meal.options.map((option) => {
            const result = nutritionForMeal(option);
            const mealSuggestions = result.incomplete ? [] : mealAlternatives(option);
            return (
              <section className="card coach-nutrition-option" key={option.id}>
                <strong>{option.name}</strong>
                {option.instructions ? (
                  <p className="muted small">Preparation: {option.instructions}</p>
                ) : <p className="muted small">No preparation instructions.</p>}
                {addedOptions.includes(option.id) && <button className="btn btn-ghost btn-small" onClick={() => onChange({
                  ...plan,
                  mealSlots: plan.mealSlots.map((item) => item.id === meal.id ? {
                    ...item,
                    options: item.options.filter((entry) => entry.id !== option.id),
                    ...(item.plannedOptionId === option.id ? { plannedOptionId: undefined } : {}),
                  } : item),
                })}>Remove this alternative</button>}
                <NutritionEstimate values={result.values} incomplete={result.incomplete} />
                {option.ingredients.length === 0 && <p className="error small">This option has no ingredients. Add them to the coach file before importing.</p>}
                {option.ingredients.map((ingredient) => {
                  const key = `${meal.id}:${option.id}:${ingredient.id}`;
                  const search = searches[key] ?? '';
                  const chosen = ingredient.nutritionSource && FOOD_BY_ID.get(ingredient.nutritionSource.id);
                  const manual = manualEntries[key] ?? (!!ingredient.nutrition && !ingredient.nutritionSource);
                  const completeNutrition = isCompleteNutrition(ingredient.nutrition);
                  const matches = search.trim()
                    ? FOOD_COMPOSITION.filter((food) => food.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).slice(0, 30)
                    : [];
                  const options = chosen && !matches.some((food) => food.id === chosen.id) ? [chosen, ...matches] : matches;
                  const grams = gramsFromIngredient(ingredient);
                  const alternatives = ingredientAlternatives(ingredient);
                  return (
                    <div className="coach-nutrition-ingredient" key={ingredient.id}>
                      <strong>{ingredient.name}</strong>
                      <span className="muted small">Plan amount: {ingredient.amount} {ingredient.unit}</span>
                      {manual ? (
                        <>
                          <strong className="small">Nutrition per 100 g</strong>
                          <div className="nutrition-values">
                            {NUTRIENTS.map(({ key: nutrient, label, unit }) => (
                              <label key={nutrient}>
                                {label} ({unit})
                                <input
                                  type="number" min="0" step="any"
                                  value={ingredient.nutrition?.[nutrient] ?? ''}
                                  onChange={(event) => {
                                    const value = event.target.value === '' ? undefined : event.target.valueAsNumber;
                                    updateIngredient(meal.id, option.id, ingredient.id, (current) => ({
                                      ...current,
                                      nutritionSource: undefined,
                                      nutrition: { ...current.nutrition, [nutrient]: value },
                                    }));
                                  }}
                                />
                              </label>
                            ))}
                          </div>
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => setManualEntries((current) => ({ ...current, [key]: false }))}>
                            Search foods instead
                          </button>
                        </>
                      ) : (
                        <>
                          <label>
                            Search foods
                            <input
                              value={search}
                              placeholder="Search in Swedish"
                              onChange={(event) => setSearches((current) => ({ ...current, [key]: event.target.value }))}
                            />
                          </label>
                          <label>
                            Matching food
                            <select
                              value={chosen?.id ?? ''}
                              onChange={(event) => {
                                const food = FOOD_BY_ID.get(Number(event.target.value));
                                updateIngredient(meal.id, option.id, ingredient.id, (current) => food
                                  ? ingredientWithFood(current, food)
                                  : { ...current, nutrition: undefined, nutritionSource: undefined });
                              }}
                            >
                              <option value="">{search ? 'Choose a matching food' : 'Search to choose a food'}</option>
                              {options.map((food) => <option value={food.id} key={food.id}>{food.name}</option>)}
                            </select>
                          </label>
                          {search && matches.length === 0 && <p className="muted small">No foods found. Try another Swedish search term.</p>}
                          {!chosen && ingredient.nutrition && <p className="muted small">Using manually entered nutrition values.</p>}
                          <button type="button" className="btn btn-ghost btn-small" onClick={() => {
                            if (ingredient.nutritionSource) {
                              updateIngredient(meal.id, option.id, ingredient.id, (current) => ({
                                ...current, nutrition: undefined, nutritionSource: undefined,
                              }));
                            }
                            setManualEntries((current) => ({ ...current, [key]: true }));
                          }}>
                            Enter nutrition manually
                          </button>
                        </>
                      )}
                      <label>
                        Weight in grams
                        <input
                          type="number" min="0" step="any"
                          value={grams ?? ''}
                          placeholder="Enter grams"
                          onChange={(event) => updateIngredient(meal.id, option.id, ingredient.id, (current) => ({
                            ...current, amount: event.target.value, unit: 'g',
                          }))}
                        />
                      </label>
                      {chosen && <p className="muted small">Per 100 g: {chosen.calories} kcal · {chosen.protein} g protein · {chosen.carbs} g carbs · {chosen.fat} g fat</p>}
                      {grams === undefined && <p className="error small">Enter a numeric weight in grams; portions and volume cannot be converted reliably.</p>}
                      {!completeNutrition && <p className="error small">Choose a matching food or enter all four valid nutrition values before importing.</p>}
                      {completeNutrition && grams !== undefined && alternatives.length > 0 && (
                        <label>
                          Add ingredient replacement as a new meal option
                          <select
                            value=""
                            disabled={meal.options.length >= MAX_MEAL_OPTIONS}
                            onChange={(event) => {
                              const replacement = alternatives.find((item) => item.nutritionSource?.id === Number(event.target.value));
                              if (!replacement) return;
                              addOption(meal.id, {
                                ...option,
                                id: uid(),
                                name: `${option.name} – ${replacement.name}`.slice(0, 100),
                                instructions: '',
                                ingredients: option.ingredients.map((item) => item.id === ingredient.id
                                  ? replacement : { ...item, id: uid() }),
                              });
                            }}
                          >
                            <option value="">Choose an alternative</option>
                            {alternatives.map((item) => {
                              const estimate = nutritionForMeal({ id: '', name: '', instructions: '', ingredients: [item] });
                              return <option key={item.nutritionSource?.id} value={item.nutritionSource?.id}>
                                {item.name} · {item.amount} g · {Math.round(estimate.values.calories)} kcal · {Math.round(estimate.values.protein)} g protein · {Math.round(estimate.values.carbs)} g carbs · {Math.round(estimate.values.fat)} g fat
                              </option>;
                            })}
                          </select>
                        </label>
                      )}
                      {completeNutrition && grams !== undefined && alternatives.length === 0 && <p className="muted small">No close ingredient replacements found in the basic foods.</p>}
                    </div>
                  );
                })}
                {!result.incomplete && mealSuggestions.length > 0 && (
                  <label>
                    Add a whole-meal alternative
                    <select
                      value=""
                      disabled={meal.options.length >= MAX_MEAL_OPTIONS}
                      onChange={(event) => {
                        const alternative = mealSuggestions[Number(event.target.value)];
                        if (alternative) addOption(meal.id, alternative);
                      }}
                    >
                      <option value="">Choose an alternative</option>
                      {mealSuggestions.map((alternative, index) => {
                        const estimate = nutritionForMeal(alternative);
                        return <option key={index} value={index}>
                          {alternative.name} · {Math.round(estimate.values.calories)} kcal · {Math.round(estimate.values.protein)} g protein · {Math.round(estimate.values.carbs)} g carbs · {Math.round(estimate.values.fat)} g fat
                        </option>;
                      })}
                    </select>
                  </label>
                )}
                {!result.incomplete && mealSuggestions.length === 0 && <p className="muted small">No close whole-meal alternatives found in the basic recipes.</p>}
              </section>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function NutritionEstimate({ values, incomplete }: { values: Required<import('../lib/nutrition').NutritionValues>; incomplete: boolean }) {
  return (
    <p className="muted small">
      {incomplete ? 'Incomplete estimate' : 'Estimated meal'}:{' '}
      {NUTRIENTS.map(({ key, label, unit }) => `${label} ${values[key].toLocaleString('en-US', { maximumFractionDigits: 1 })} ${unit}`).join(' · ')}
    </p>
  );
}
