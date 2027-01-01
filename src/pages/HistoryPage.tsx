import { useLiveQuery } from 'dexie-react-hooks';
import { useId, useRef, useState, type ChangeEvent } from 'react';
import { ExercisePicker } from '../components/ExercisePicker';
import { Icon } from '../components/Icon';
import { db, uid, type Exercise, type RepTarget, type WorkoutTemplate } from '../lib/db';
import { MAX_COACH_PLAN_FILE_SIZE, parseCoachPlan, prepareCoachPlanImport, type CoachPlanImportPreview } from '../lib/coachPlan';
import {
  addRecipeToMeal,
  createWeeklyPlan,
  deleteWorkoutFromLibrary,
  getArchivedWeeklyPlans,
  getCurrentWeeklyPlan,
  getInactiveSeasonPlans,
  getWorkoutLibrary,
  MAX_MEALS_PER_DAY,
  MAX_MEAL_OPTIONS,
  MAX_MEAL_INGREDIENTS,
  saveWeeklyPlan,
  saveWorkoutToLibrary,
  WEEKDAYS,
  type MealIngredient,
  type MealOption,
  type MealPlanSlot,
  type WeeklyPlan,
  type Weekday,
} from '../lib/weeklyPlan';
import { Sheet } from '../components/Sheet';
import { MAX_DROP_STAGES } from '../lib/dropSets';
import { DEFAULT_REP_MAX, DEFAULT_REP_MIN } from '../lib/progression';
import { RepTargetEditor } from '../components/RepTargetEditor';
import { VariantPicker } from '../components/VariantPicker';
import { cleanVariant } from '../lib/variations';
import { BASIC_FOODS, foodIngredient, MEAL_SUGGESTIONS, NUTRIENTS, nutritionForMeal, nutritionForPlan, suggestedMeal, type NutritionValues } from '../lib/nutrition';
import { prepareWorkoutSuggestion, WORKOUT_SUGGESTIONS } from '../lib/workoutSuggestions';
import {
  isSupersetPair,
  moveSupersetBlock,
  supersetLabel,
  supersetBlocks,
  toggleSupersetPair,
} from '../lib/supersets';

type PlanSection = 'training' | 'nutrition';
type PlanEditorMode = 'create' | 'edit' | 'new';
interface EditingPlan {
  plan: WeeklyPlan;
  section: PlanSection;
  mode: PlanEditorMode;
}

export default function HistoryPage() {
  const currentPlan = useLiveQuery(getCurrentWeeklyPlan, []);
  const workouts = useLiveQuery(getWorkoutLibrary, []);
  const archivedPlans = useLiveQuery(getArchivedWeeklyPlans, []);
  const inactiveSeasonPlans = useLiveQuery(getInactiveSeasonPlans, []);
  const [showPreviousPlans, setShowPreviousPlans] = useState(false);
  const [editingPlan, setEditingPlan] = useState<EditingPlan | null>(null);
  const [recipeMeal, setRecipeMeal] = useState<MealPlanSlot | null>(null);
  const [editingWorkout, setEditingWorkout] = useState<WorkoutTemplate | null>(null);
  const [suggestedExercises, setSuggestedExercises] = useState<Exercise[]>([]);
  const [loadingSuggestion, setLoadingSuggestion] = useState(false);
  const [workoutError, setWorkoutError] = useState('');
  const coachFileRef = useRef<HTMLInputElement>(null);
  const coachImportSection = useRef<PlanSection>('training');
  const [coachPreview, setCoachPreview] = useState<(CoachPlanImportPreview & { fileName: string }) | null>(null);
  const [coachImportStatus, setCoachImportStatus] = useState<{ section: PlanSection; message: string; error: boolean } | null>(null);
  const [importingCoachPlan, setImportingCoachPlan] = useState(false);
  const hasTrainingPlan = currentPlan !== undefined && currentPlan !== null &&
    (Object.keys(currentPlan.gymDays).length > 0 || Object.keys(currentPlan.cardioDays).length > 0);
  const hasNutritionPlan = !!currentPlan && (currentPlan.mealSlots.length > 0 || !!currentPlan.nutritionGoals);

  function openPlanEditor(section: PlanSection, mode: PlanEditorMode) {
    if (!workouts) return;
    const base = currentPlan ?? createWeeklyPlan('My Plan', workouts);
    const plan = {
      ...base,
      ...(mode === 'new'
        ? {
            id: uid(),
            ...(section === 'training'
              ? { gymDays: {}, cardioDays: {} }
              : { mealSlots: [], nutritionGoals: undefined }),
          }
        : {}),
      workouts: structuredClone(workouts),
    };
    setEditingPlan({ plan, section, mode });
  }

  async function savePlan(plan: WeeklyPlan) {
    await saveWeeklyPlan(plan);
    setEditingPlan(null);
  }

  async function openSuggestion(suggestion: typeof WORKOUT_SUGGESTIONS[number]) {
    setWorkoutError('');
    setLoadingSuggestion(true);
    try {
      const prepared = prepareWorkoutSuggestion(suggestion, await db.exercises.toArray());
      setSuggestedExercises(prepared.newExercises);
      setEditingWorkout(prepared.workout);
    } catch (reason) {
      setWorkoutError(`Could not open suggestion: ${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setLoadingSuggestion(false);
    }
  }

  function chooseCoachPlanFile(section: PlanSection) {
    coachImportSection.current = section;
    setCoachImportStatus(null);
    setCoachPreview(null);
    coachFileRef.current?.click();
  }

  async function handleCoachPlanFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const section = coachImportSection.current;
    try {
      if (file.size > MAX_COACH_PLAN_FILE_SIZE) throw new Error('Coach plan files must be smaller than 1 MB.');
      const coachPlan = parseCoachPlan(await file.text());
      if (coachPlan.section !== section) {
        throw new Error(`This file contains a ${coachPlan.section} plan. Choose Import from Coach in the ${coachPlan.section} plan section.`);
      }
      if (!workouts) throw new Error('Workouts are still loading. Please try again.');
      const basePlan = currentPlan ?? createWeeklyPlan(coachPlan.name, workouts);
      const prepared = prepareCoachPlanImport(coachPlan, basePlan, await db.exercises.toArray());
      setCoachPreview({
        ...prepared,
        fileName: file.name,
      });
    } catch (reason) {
      setCoachImportStatus({
        section,
        message: reason instanceof Error ? reason.message : String(reason),
        error: true,
      });
    }
  }

  async function confirmCoachPlanImport() {
    if (!coachPreview) return;
    setImportingCoachPlan(true);
    try {
      await saveWeeklyPlan(coachPreview.plan, coachPreview.exercisesToSave);
      setCoachImportStatus({
        section: coachPreview.section,
        message: `${coachPreview.sourceName} imported successfully.`,
        error: false,
      });
      setCoachPreview(null);
    } catch (reason) {
      setCoachImportStatus({
        section: coachPreview.section,
        message: reason instanceof Error ? reason.message : String(reason),
        error: true,
      });
    } finally {
      setImportingCoachPlan(false);
    }
  }

  return (
    <div className="page">
      <h1>My Plans</h1>

      <input
        ref={coachFileRef}
        type="file"
        accept=".coachplan,.json,application/json"
        hidden
        onChange={(event) => void handleCoachPlanFile(event)}
      />
      <section className="weekly-plan-card">
        {currentPlan && <p className="muted small weekly-plan-current-name">Current plan set: {currentPlan.name}</p>}
        <div className="weekly-plan-sections">
          <section className="card weekly-plan-section" aria-label="My Workouts">
            <div className="weekly-plan-section-heading">
              <h2>My Workouts</h2>
              <button
                className="btn btn-ghost btn-small"
                disabled={workouts === undefined}
                onClick={() => {
                  setWorkoutError('');
                  setSuggestedExercises([]);
                  setEditingWorkout({ id: uid(), name: 'New workout', exerciseIds: [], setLayouts: {} });
                }}
              >
                <Icon name="plus" size={16} /> Create workout
              </button>
            </div>
            <p className="muted small">Create workouts here, then assign them to days in your training plan.</p>
            <details className="workout-suggestions">
              <summary>Workout suggestions</summary>
              <p className="muted small">Choose a starting point and edit it before saving. Each exercise starts with three sets.</p>
              <div className="workout-suggestion-list">
                {WORKOUT_SUGGESTIONS.map((suggestion) => (
                  <button
                    className="btn btn-ghost"
                    key={suggestion.name}
                    disabled={loadingSuggestion}
                    onClick={() => void openSuggestion(suggestion)}
                  >
                    <strong>{suggestion.name}</strong>
                    <span className="muted small">{suggestion.description}</span>
                  </button>
                ))}
              </div>
            </details>
            {workouts === undefined ? (
              <p className="muted small">Loading workouts…</p>
            ) : workouts.length ? (
              <ul className="list weekly-plan-workout-list">
                {workouts.map((workout) => (
                  <li className="card weekly-plan-workout" key={workout.id}>
                    <div>
                      <strong>{workout.name}</strong>
                      <p className="muted small">{workout.exerciseIds.length} exercises</p>
                    </div>
                    <div className="chips">
                      <button className="icon-btn" onClick={() => { setWorkoutError(''); setSuggestedExercises([]); setEditingWorkout(structuredClone(workout)); }} aria-label={`Edit ${workout.name}`}>
                        <Icon name="edit" size={16} />
                      </button>
                      <button className="icon-btn danger" onClick={() => {
                        if (!confirm(`Delete “${workout.name}”? Scheduled days using it will be cleared.`)) return;
                        setWorkoutError('');
                        void deleteWorkoutFromLibrary(workout.id).catch((reason: unknown) =>
                          setWorkoutError(`Could not delete workout: ${reason instanceof Error ? reason.message : String(reason)}`));
                      }} aria-label={`Delete ${workout.name}`}>
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="muted small">No workouts yet.</p>}
            {workoutError && <p className="error small" role="alert">{workoutError}</p>}
          </section>
          <section className="card weekly-plan-section" aria-label="Training plan">
            <div className="weekly-plan-section-heading">
              <h2>Training plan</h2>
              <div className="weekly-plan-section-actions">
                <button
                  className="btn btn-ghost btn-small"
                  onClick={() => openPlanEditor('training', hasTrainingPlan ? 'edit' : 'create')}
                  disabled={currentPlan === undefined || workouts === undefined}
                >
                  <Icon name={hasTrainingPlan ? 'edit' : 'plus'} size={16} />
                  {hasTrainingPlan ? 'Edit training plan' : 'Set up training plan'}
                </button>
                {hasTrainingPlan && (
                  <button className="btn btn-ghost btn-small" disabled={workouts === undefined} onClick={() => openPlanEditor('training', 'new')}>
                    <Icon name="plus" size={16} /> New training plan
                  </button>
                )}
                <button
                  className="btn btn-ghost btn-small"
                  onClick={() => chooseCoachPlanFile('training')}
                  disabled={currentPlan === undefined || workouts === undefined}
                >
                  Import from Coach
                </button>
              </div>
            </div>
            <p className="muted small">Ask your coach for a .coachplan file, then review it before importing.</p>
            {currentPlan === undefined ? (
              <p className="muted small">Loading training plan…</p>
            ) : currentPlan ? (
              <TrainingPlanSummary plan={currentPlan} />
            ) : null}
            {coachImportStatus?.section === 'training' && (
              <p className={coachImportStatus.error ? 'error small' : 'muted small'} role={coachImportStatus.error ? 'alert' : 'status'}>
                {coachImportStatus.message}
              </p>
            )}
          </section>
          <section className="card weekly-plan-section" aria-label="My nutrition plan">
            <div className="weekly-plan-section-heading">
              <h2>My nutrition plan</h2>
              <div className="weekly-plan-section-actions">
                <button
                  className="btn btn-ghost btn-small"
                  onClick={() => openPlanEditor('nutrition', hasNutritionPlan ? 'edit' : 'create')}
                  disabled={currentPlan === undefined || workouts === undefined}
                >
                  <Icon name={hasNutritionPlan ? 'edit' : 'plus'} size={16} />
                  {hasNutritionPlan ? 'Edit nutrition plan' : 'Set up nutrition plan'}
                </button>
                {hasNutritionPlan && (
                  <button className="btn btn-ghost btn-small" disabled={workouts === undefined} onClick={() => openPlanEditor('nutrition', 'new')}>
                    <Icon name="plus" size={16} /> New nutrition plan
                  </button>
                )}
                <button
                  className="btn btn-ghost btn-small"
                  onClick={() => chooseCoachPlanFile('nutrition')}
                  disabled={currentPlan === undefined || workouts === undefined}
                >
                  Import from Coach
                </button>
              </div>
            </div>
            <p className="muted small">Ask your coach for a .coachplan file, then review it before importing.</p>
            {currentPlan === undefined ? (
              <p className="muted small">Loading nutrition plan…</p>
            ) : currentPlan ? (
              <NutritionPlanSummary plan={currentPlan} onAddRecipe={setRecipeMeal} />
            ) : null}
            {coachImportStatus?.section === 'nutrition' && (
              <p className={coachImportStatus.error ? 'error small' : 'muted small'} role={coachImportStatus.error ? 'alert' : 'status'}>
                {coachImportStatus.message}
              </p>
            )}
          </section>
        </div>
      </section>

      <section className="weekly-plan-history">
        <button
          className="btn btn-ghost btn-block"
          aria-expanded={showPreviousPlans}
          onClick={() => setShowPreviousPlans((open) => !open)}
        >
          {showPreviousPlans ? 'Hide previous plans' : 'Previous plans'}
        </button>
        {showPreviousPlans && (archivedPlans === undefined || inactiveSeasonPlans === undefined ? (
          <div className="card weekly-plan-empty">
            <p className="muted small">Loading previous plans…</p>
          </div>
        ) : (
          <>
            <PreviousPlanSection section="training" archivedPlans={archivedPlans} seasonPlans={inactiveSeasonPlans} />
            <PreviousPlanSection section="nutrition" archivedPlans={archivedPlans} seasonPlans={inactiveSeasonPlans} />
          </>
        ))}
      </section>
      {editingPlan && (
        <WeeklyPlanEditor
          key={`${editingPlan.plan.id}-${editingPlan.section}-${editingPlan.mode}`}
          initialPlan={editingPlan.plan}
          section={editingPlan.section}
          mode={editingPlan.mode}
          onClose={() => setEditingPlan(null)}
          onSave={savePlan}
        />
      )}
      {recipeMeal && <AddRecipeSheet key={recipeMeal.id} meal={recipeMeal} onClose={() => setRecipeMeal(null)} />}
      {editingWorkout && (
        <Sheet open title="Edit workout" onClose={() => setEditingWorkout(null)} tall>
          <WorkoutInPlanEditor
            workout={editingWorkout}
            suggestedExercises={suggestedExercises}
            onChange={setEditingWorkout}
            onBack={() => setEditingWorkout(null)}
            onSave={async () => {
              await saveWorkoutToLibrary(editingWorkout, suggestedExercises);
              setEditingWorkout(null);
            }}
          />
        </Sheet>
      )}
      {coachPreview && (
        <Sheet
          open
          title={`Review ${coachPreview.section} plan`}
          tall={coachPreview.section === 'nutrition'}
          onClose={() => {
            if (!importingCoachPlan) setCoachPreview(null);
          }}
        >
          <div className="coach-plan-preview">
            <p><strong>{coachPreview.sourceName}</strong></p>
            <p className="muted small">File: {coachPreview.fileName}</p>
            {coachPreview.section === 'training' ? (
              <p className="muted small">
                {coachPreview.workoutCount} workouts · {coachPreview.exerciseCount} exercises
              </p>
            ) : (
              <p className="muted small">
                {coachPreview.mealCount} meals per day · {coachPreview.plan.mealSlots.reduce((count, meal) => count + meal.options.length, 0)} meal options
              </p>
            )}
            {coachPreview.createdExerciseNames.length > 0 && (
              <div>
                <strong>New exercises to add</strong>
                <ul className="list">
                  {coachPreview.createdExerciseNames.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}
                </ul>
              </div>
            )}
            {coachPreview.updatedExerciseNames.length > 0 && (
              <div>
                <strong>Exercise details to update</strong>
                <ul className="list">
                  {coachPreview.updatedExerciseNames.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}
                </ul>
              </div>
            )}
            {coachPreview.section === 'nutrition' && (
              <>
                <p className="muted small">Recipes are imported as provided. You can edit them after importing.</p>
                <RecipeCollection mealSlots={coachPreview.plan.mealSlots} />
              </>
            )}
            <p className="muted small">
              This replaces only the {coachPreview.section} plan. Your other plan and workout history will be kept.
            </p>
            {coachImportStatus?.error && (
              <p className="error small" role="alert">{coachImportStatus.message}</p>
            )}
            <div className="btn-row">
              <button className="btn btn-ghost" onClick={() => setCoachPreview(null)} disabled={importingCoachPlan}>
                Cancel
              </button>
              <button className="btn btn-accent" onClick={() => void confirmCoachPlanImport()} disabled={importingCoachPlan}>
                {importingCoachPlan ? 'Importing…' : `Import ${coachPreview.section} plan`}
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function PreviousPlanSection({
  section,
  archivedPlans,
  seasonPlans,
}: {
  section: PlanSection;
  archivedPlans: Awaited<ReturnType<typeof getArchivedWeeklyPlans>>;
  seasonPlans: Awaited<ReturnType<typeof getInactiveSeasonPlans>>;
}) {
  const [selected, setSelected] = useState('');
  const isTraining = section === 'training';
  const title = isTraining ? 'Previous training plans' : 'Previous nutrition plans';
  const hasContent = (plan: WeeklyPlan) => isTraining
    ? Object.keys(plan.gymDays).length > 0 || Object.keys(plan.cardioDays).length > 0
    : plan.mealSlots.length > 0 || !!plan.nutritionGoals;
  const sectionContent = (plan: WeeklyPlan) => JSON.stringify(isTraining
    ? {
        gymDays: plan.gymDays,
        cardioDays: plan.cardioDays,
        workouts: plan.workouts.filter((workout) => Object.values(plan.gymDays).includes(workout.id)),
      }
    : { mealSlots: plan.mealSlots, nutritionGoals: plan.nutritionGoals });
  const seen = new Set<string>();
  const archived = archivedPlans.filter(hasContent).slice().reverse().filter((plan) => {
    const key = JSON.stringify([plan.name, sectionContent(plan)]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((plan) => ({
    key: `archive-${plan.id}`,
    label: `${plan.name} · ${new Date(plan.archivedAt).toLocaleDateString('en-US')}`,
    detail: `Archived ${new Date(plan.archivedAt).toLocaleDateString('en-US')}`,
    plan,
  }));
  const seasons = seasonPlans.filter(({ plan }) => hasContent(plan) && !archivedPlans.some((archivedPlan) =>
    archivedPlan.name === plan.name && sectionContent(archivedPlan) === sectionContent(plan),
  )).map(({ id, name, plan }) => ({
    key: `season-${id}`,
    label: `${plan.name} · ${name}`,
    detail: `Saved in phase: ${name}`,
    plan,
  }));
  const plans = [...archived, ...seasons];
  const selectedPlan = plans.find((item) => item.key === selected);
  return (
    <section className="card weekly-plan-archive" aria-label={title}>
      <h2 className="section-title flush">{title}</h2>
      {plans.length ? (
        <>
          <select aria-label={`View ${title.toLowerCase()}`} value={selectedPlan?.key ?? ''} onChange={(event) => setSelected(event.target.value)}>
            <option value="">Choose a previous {section} plan</option>
            {plans.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          {selectedPlan && (
            <>
              <strong>{selectedPlan.plan.name}</strong>
              {isTraining ? <TrainingPlanSummary plan={selectedPlan.plan} /> : <NutritionPlanSummary plan={selectedPlan.plan} />}
              <p className="muted small">{selectedPlan.detail}</p>
            </>
          )}
        </>
      ) : <p className="muted small">No previous {section} plans yet.</p>}
    </section>
  );
}

function TrainingPlanSummary({ plan }: { plan: WeeklyPlan }) {
  const workoutNames = new Map(plan.workouts.map((template) => [template.id, template.name]));
  const scheduledDays = WEEKDAYS.filter((day) => plan.gymDays[day.id] || plan.cardioDays[day.id]);
  return (
    scheduledDays.length ? (
      <ul className="list weekly-plan-schedule">
        {scheduledDays.map((day) => {
          const cardio = plan.cardioDays[day.id];
          const workoutId = plan.gymDays[day.id];
          return (
            <li key={day.id}>
              <strong>{day.label}</strong>
              <span>
                {workoutId && `Gym: ${workoutNames.get(workoutId) ?? 'Workout missing'}`}
                {workoutId && cardio && ' · '}
                {cardio && `Cardio: ${cardio.minutes} min`}
              </span>
            </li>
          );
        })}
      </ul>
    ) : (
      <p className="muted small">No training days scheduled yet.</p>
    )
  );
}

function NutritionPlanSummary({ plan, onAddRecipe }: { plan: WeeklyPlan; onAddRecipe?: (meal: MealPlanSlot) => void }) {
  return (
    plan.mealSlots.length > 0 || plan.nutritionGoals ? (
      <>
        {(plan.nutritionGoals || plan.mealSlots.some((meal) =>
          meal.options.some((option) => option.ingredients.some((ingredient) => ingredient.nutrition))
        )) && (
          <NutritionTotals
            label={plan.mealSlots.length > 0 ? 'Planned daily estimate' : 'Daily goals'}
            result={nutritionForPlan(plan.mealSlots)}
            goals={plan.nutritionGoals}
          />
        )}
        {plan.mealSlots.length > 0 ? (
          <RecipeCollection mealSlots={plan.mealSlots} showNutrition onAddRecipe={onAddRecipe} />
        ) : (
          <p className="muted small">No meals or recipes added yet.</p>
        )}
      </>
    ) : (
      <p className="muted small">No recipes added yet.</p>
    )
  );
}

function RecipeCollection({
  mealSlots,
  showNutrition = false,
  onAddRecipe,
}: {
  mealSlots: MealPlanSlot[];
  showNutrition?: boolean;
  onAddRecipe?: (meal: MealPlanSlot) => void;
}) {
  return (
    <div className="weekly-plan-recipe-collection">
      {mealSlots.map((meal) => (
        <details className="card weekly-plan-recipe-meal" key={meal.id}>
          <summary>
            <strong>{meal.name}</strong>
            <span className="muted small">{meal.options.length} {meal.options.length === 1 ? 'recipe' : 'recipes'}</span>
            <Icon name="down" size={18} />
          </summary>
          <div className="weekly-plan-meal-recipes">
            {onAddRecipe && (
              <button
                type="button"
                className="btn btn-ghost btn-small"
                aria-label={`Add recipe to ${meal.name}`}
                disabled={meal.options.length >= MAX_MEAL_OPTIONS}
                onClick={() => onAddRecipe(meal)}
              >
                <Icon name="plus" size={14} /> Add recipe
              </button>
            )}
            {meal.options.length > 0 ? meal.options.map((recipe) => (
              <RecipeItem key={recipe.id} recipe={recipe} showNutrition={showNutrition} />
            )) : <p className="muted small">No recipes in this meal yet.</p>}
          </div>
        </details>
      ))}
    </div>
  );
}

function RecipeItem({ recipe, showNutrition }: { recipe: MealOption; showNutrition: boolean }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  return (
    <article className="weekly-plan-recipe">
      <button
        type="button"
        className="btn btn-ghost weekly-plan-recipe-button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((current) => !current)}
      >
        {recipe.name}
        <Icon name={open ? 'up' : 'down'} size={18} />
      </button>
      <div id={contentId} className="weekly-plan-recipe-details" hidden={!open}>
        {recipe.ingredients.length > 0 && (
          <div>
            <strong>Ingredients</strong>
            <ul>
              {recipe.ingredients.map((ingredient) => (
                <li key={ingredient.id}>
                  {ingredient.name} · {ingredient.amount} {ingredient.unit}
                </li>
              ))}
            </ul>
          </div>
        )}
        {recipe.instructions && (
          <div>
            <strong>Preparation</strong>
            <p>{recipe.instructions}</p>
          </div>
        )}
        {recipe.ingredients.length === 0 && !recipe.instructions && (
          <p className="muted small">Add ingredients and preparation in the editor.</p>
        )}
        {showNutrition && recipe.ingredients.some((ingredient) => ingredient.nutrition) && (
          <NutritionTotals result={nutritionForMeal(recipe)} />
        )}
      </div>
    </article>
  );
}

function NutritionTotals({
  result,
  goals,
  label = 'Meal estimate',
}: {
  result: ReturnType<typeof nutritionForPlan>;
  goals?: NutritionValues;
  label?: string;
}) {
  const format = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 1 });
  return (
    <div className="nutrition-totals">
      <strong>{label}{result.incomplete ? ' (incomplete)' : ''}</strong>
      <div>
        {NUTRIENTS.map(({ key, label: nutrient, unit }) => (
          <span key={key}>
            {nutrient}: {format(result.values[key])}{goals?.[key] !== undefined ? ` / ${format(goals[key])}` : ''} {unit}
          </span>
        ))}
      </div>
      {result.incomplete && <p className="muted small">Incomplete: missing options or ingredients without complete per-100 g values and a numeric amount in grams are excluded.</p>}
    </div>
  );
}

function WeeklyPlanEditor({
  initialPlan,
  section,
  mode,
  onClose,
  onSave,
}: {
  initialPlan: WeeklyPlan;
  section: PlanSection;
  mode: PlanEditorMode;
  onClose: () => void;
  onSave: (plan: WeeklyPlan) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => structuredClone(initialPlan));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  function updateGymDay(day: Weekday, workoutId: string) {
    setDraft((current) => {
      const gymDays = { ...current.gymDays };
      if (workoutId) gymDays[day] = workoutId;
      else delete gymDays[day];
      return { ...current, gymDays };
    });
  }

  function updateCardioDay(day: Weekday, enabled: boolean) {
    setDraft((current) => {
      const cardioDays = { ...current.cardioDays };
      if (enabled) cardioDays[day] = cardioDays[day] ?? { minutes: 30 };
      else delete cardioDays[day];
      return { ...current, cardioDays };
    });
  }

  function updateCardio(day: Weekday, update: Partial<{ minutes: number }>) {
    setDraft((current) => {
      const currentCardio = current.cardioDays[day];
      return currentCardio
        ? { ...current, cardioDays: { ...current.cardioDays, [day]: { ...currentCardio, ...update } } }
        : current;
    });
  }

  async function submit() {
    setSaving(true);
    setError('');
    try {
      await onSave(draft);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open
      title={`${mode === 'edit' ? 'Edit' : mode === 'new' ? 'New' : 'Set up'} ${section} plan`}
      onClose={onClose}
      tall
    >
      <div className="weekly-plan-editor">
          <>
            <label className="weekly-plan-name">
              Plan name
              <input
                value={draft.name}
                maxLength={60}
                onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
            {mode === 'new' && (
              <p className="muted small">
                This starts a new {section} plan and keeps your {section === 'training' ? 'nutrition' : 'training'} plan. The previous plan set will be saved in history.
              </p>
            )}
            {section === 'training' ? (
              <section className="card weekly-plan-editor-section">
                <h3>Training plan</h3>
                <p className="muted small">Assign workouts from My Workouts to gym days. Only scheduled activities appear on Today.</p>
                <div className="weekly-plan-editor-days">
                  {WEEKDAYS.map((day) => {
                    const cardio = draft.cardioDays[day.id];
                    const selectedWorkout = draft.gymDays[day.id] ?? '';
                    return (
                      <section className="weekly-plan-editor-day card" key={day.id}>
                        <h3>{day.label}</h3>
                        <label>
                          Gym workout
                          <select value={selectedWorkout} onChange={(event) => updateGymDay(day.id, event.target.value)}>
                            <option value="">No gym</option>
                            {selectedWorkout && !draft.workouts.some((template) => template.id === selectedWorkout) && (
                              <option value={selectedWorkout}>Workout missing</option>
                            )}
                            {draft.workouts.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                          </select>
                        </label>
                        <label className="weekly-plan-cardio-toggle">
                          <input type="checkbox" checked={!!cardio} onChange={(event) => updateCardioDay(day.id, event.target.checked)} />
                          Cardio
                        </label>
                        {cardio && (
                          <div className="weekly-plan-cardio-fields single-field">
                            <label>
                              Minutes
                              <input
                                type="number"
                                min="1"
                                max="600"
                                step="1"
                                value={cardio.minutes}
                                onChange={(event) => updateCardio(day.id, { minutes: Number(event.target.value) })}
                              />
                            </label>
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              </section>
            ) : (
              <NutritionPlanEditor
                mealSlots={draft.mealSlots}
                goals={draft.nutritionGoals}
                onChange={(mealSlots) => setDraft((current) => ({ ...current, mealSlots }))}
                onGoalsChange={(nutritionGoals) => setDraft((current) => ({ ...current, nutritionGoals }))}
              />
            )}
            <button className="btn btn-accent btn-block" onClick={() => void submit()} disabled={saving}>
              {saving ? 'Saving…' : `Save ${section} plan`}
            </button>
          </>
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    </Sheet>
  );
}

function NutritionPlanEditor({
  mealSlots,
  goals,
  onChange,
  onGoalsChange,
}: {
  mealSlots: MealPlanSlot[];
  goals?: NutritionValues;
  onChange: (mealSlots: MealPlanSlot[]) => void;
  onGoalsChange: (goals: NutritionValues | undefined) => void;
}) {
  function changeMealCount(value: number) {
    const count = Math.max(0, Math.min(MAX_MEALS_PER_DAY, Math.trunc(value) || 0));
    const next = mealSlots.slice(0, count);
    while (next.length < count) {
      next.push({ id: uid(), name: `Meal ${next.length + 1}`, options: [] });
    }
    onChange(next);
  }

  function updateMeal(mealId: string, patch: Partial<MealPlanSlot>) {
    onChange(mealSlots.map((meal) => meal.id === mealId ? { ...meal, ...patch } : meal));
  }

  return (
    <section className="card weekly-plan-editor-section weekly-plan-nutrition">
      <h3>My nutrition plan</h3>
      <p className="muted small">Build a recipe collection organized by meal. Add recipes and their ingredients or preparation.</p>
      <strong>Daily goals (optional)</strong>
      <div className="nutrition-values">
        {NUTRIENTS.map(({ key, label, unit }) => (
          <label key={key}>
            {label} ({unit})
            <input
              type="number" min="0" step="any"
              value={goals?.[key] ?? ''}
              onChange={(event) => {
                const next = { ...goals, [key]: event.target.value === '' ? undefined : event.target.valueAsNumber };
                onGoalsChange(Object.values(next).some((value) => value !== undefined) ? next : undefined);
              }}
            />
          </label>
        ))}
      </div>
      <NutritionTotals label="Planned daily estimate" result={nutritionForPlan(mealSlots)} goals={goals} />
      <p className="muted small">
        Estimates use the selected option for each meal. Values may differ by brand and preparation.
        Weigh foods as described. For your own products, enter values from the label.
      </p>
      <p className="muted small">
        Basic food values adapted from <a href="https://www.livsmedelsverket.se/om-oss/psidata/livsmedelsdatabasen" target="_blank" rel="noreferrer">Swedish Food Agency food composition database</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> (accessed 26 Dec 2026).
      </p>
      <label className="weekly-plan-name">
        Meal categories
        <input
          type="number"
          min="0"
          max={MAX_MEALS_PER_DAY}
          step="1"
          value={mealSlots.length}
          onChange={(event) => changeMealCount(Number(event.target.value))}
        />
      </label>
      {mealSlots.map((meal, mealIndex) => (
        <section className="card weekly-plan-meal-slot" key={meal.id}>
          <label>
            Meal {mealIndex + 1} name
            <input
              value={meal.name}
              maxLength={60}
              onChange={(event) => updateMeal(meal.id, { name: event.target.value })}
            />
          </label>
          {meal.options.length > 1 && (
            <label>
              Option counted in plan totals
              <select
                value={meal.plannedOptionId ?? meal.options[0].id}
                onChange={(event) => updateMeal(meal.id, { plannedOptionId: event.target.value })}
              >
                {meal.options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </label>
          )}
          {meal.options.map((option) => (
            <RecipeFields
              key={option.id}
              option={option}
              onChange={(patch) => updateMeal(meal.id, {
                options: meal.options.map((item) => item.id === option.id ? { ...item, ...patch } : item),
              })}
              onRemove={() => updateMeal(meal.id, {
                options: meal.options.filter((item) => item.id !== option.id),
                ...(meal.plannedOptionId === option.id ? { plannedOptionId: undefined } : {}),
              })}
            />
          ))}
          <button
            className="btn btn-ghost btn-small"
            disabled={meal.options.length >= MAX_MEAL_OPTIONS}
            onClick={() => updateMeal(meal.id, {
              options: [...meal.options, { id: uid(), name: `Option ${meal.options.length + 1}`, ingredients: [], instructions: '' }],
            })}
          >
            <Icon name="plus" size={14} /> Add recipe
          </button>
          <MealSuggestionSelect
            disabled={meal.options.length >= MAX_MEAL_OPTIONS}
            onPick={(option) => updateMeal(meal.id, { options: [...meal.options, option] })}
          />
        </section>
      ))}
    </section>
  );
}

function MealSuggestionSelect({ disabled, onPick }: { disabled?: boolean; onPick: (option: MealOption) => void }) {
  return (
    <label>
      Add meal suggestion
      <select
        value=""
        disabled={disabled}
        onChange={(event) => {
          const suggestion = MEAL_SUGGESTIONS.find((item) => item.name === event.target.value);
          if (suggestion) onPick(suggestedMeal(suggestion));
        }}
      >
        <option value="">Choose a suggestion</option>
        {MEAL_SUGGESTIONS.map((suggestion) => <option key={suggestion.name} value={suggestion.name}>{suggestion.name}</option>)}
      </select>
    </label>
  );
}

function AddRecipeSheet({ meal, onClose }: { meal: MealPlanSlot; onClose: () => void }) {
  const [recipe, setRecipe] = useState<MealOption>(() => ({ id: uid(), name: '', ingredients: [], instructions: '' }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    setError('');
    try {
      await addRecipeToMeal(meal.id, recipe);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  }

  return (
    <Sheet open title={`Add recipe to ${meal.name}`} onClose={onClose} tall>
      <div className="weekly-plan-editor weekly-plan-nutrition">
        <MealSuggestionSelect onPick={setRecipe} />
        <RecipeFields option={recipe} onChange={(patch) => setRecipe((current) => ({ ...current, ...patch }))} />
        {error && <p className="error small" role="alert">{error}</p>}
        <button className="btn btn-accent btn-block" onClick={() => void submit()} disabled={saving}>
          {saving ? 'Saving…' : 'Save recipe'}
        </button>
      </div>
    </Sheet>
  );
}

function RecipeFields({
  option,
  onChange,
  onRemove,
}: {
  option: MealOption;
  onChange: (patch: Partial<MealOption>) => void;
  onRemove?: () => void;
}) {
  function updateIngredient(ingredientId: string, patch: Partial<MealIngredient>) {
    onChange({
      ingredients: option.ingredients.map((ingredient) =>
        ingredient.id === ingredientId ? { ...ingredient, ...patch } : ingredient,
      ),
    });
  }

  return (
            <section className="card weekly-plan-meal-option">
              <div className="weekly-plan-meal-option-heading">
                <label>
                  Recipe
                  <input
                    value={option.name}
                    maxLength={100}
                    onChange={(event) => onChange({ name: event.target.value })}
                  />
                </label>
                {onRemove && (
                  <button className="icon-btn danger" aria-label={`Remove ${option.name}`} onClick={onRemove}>
                    <Icon name="trash" size={16} />
                  </button>
                )}
              </div>
              <NutritionTotals result={nutritionForMeal(option)} />
              <div className="weekly-plan-ingredients">
                <strong>Ingredients</strong>
                {option.ingredients.map((ingredient, ingredientIndex) => (
                  <div className="weekly-plan-ingredient" key={ingredient.id}>
                    <label>
                      Ingredient
                      <input
                        value={ingredient.name}
                        maxLength={100}
                        onChange={(event) => updateIngredient(ingredient.id, { name: event.target.value, nutrition: undefined, nutritionSource: undefined })}
                      />
                    </label>
                    <label>
                      Amount
                      <input
                        value={ingredient.amount}
                        maxLength={40}
                        placeholder="150"
                        onChange={(event) => updateIngredient(ingredient.id, { amount: event.target.value })}
                      />
                    </label>
                    <label>
                      Unit
                      <input
                        value={ingredient.unit}
                        maxLength={30}
                        placeholder="g, tbsp, dl…"
                        onChange={(event) => updateIngredient(ingredient.id, { unit: event.target.value })}
                      />
                    </label>
                    <button
                      className="icon-btn danger"
                      aria-label={`Remove ingredient ${ingredientIndex + 1} from ${option.name}`}
                      onClick={() => onChange({
                        ingredients: option.ingredients.filter((item) => item.id !== ingredient.id),
                      })}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                    <details className="nutrition-ingredient-values">
                      <summary>Nutrition per 100 g</summary>
                      {ingredient.nutritionSource && <p className="muted small">Estimated using {ingredient.nutritionSource.name}.</p>}
                      <p className="muted small">All four values are needed for estimates. Changing the ingredient name clears them.</p>
                      <div className="nutrition-values">
                        {NUTRIENTS.map(({ key, label, unit }) => (
                          <label key={key}>
                            {label} ({unit})
                            <input
                              type="number" min="0" step="any"
                              value={ingredient.nutrition?.[key] ?? ''}
                              onChange={(event) => updateIngredient(ingredient.id, {
                                nutritionSource: undefined,
                                nutrition: {
                                  ...ingredient.nutrition,
                                  [key]: event.target.value === '' ? undefined : event.target.valueAsNumber,
                                },
                              })}
                            />
                          </label>
                        ))}
                      </div>
                    </details>
                  </div>
                ))}
                <button
                  className="btn btn-ghost btn-small"
                  disabled={option.ingredients.length >= MAX_MEAL_INGREDIENTS}
                  onClick={() => onChange({
                    ingredients: [...option.ingredients, { id: uid(), name: '', amount: '', unit: '' }],
                  })}
                >
                  <Icon name="plus" size={14} /> Add ingredient
                </button>
                <label>
                  Add basic food
                  <select
                    value=""
                    disabled={option.ingredients.length >= MAX_MEAL_INGREDIENTS}
                    onChange={(event) => {
                      const food = BASIC_FOODS.find((item) => item.id === Number(event.target.value));
                      if (food) onChange({ ingredients: [...option.ingredients, foodIngredient(food)] });
                    }}
                  >
                    <option value="">Choose a food</option>
                    {BASIC_FOODS.map((food) => <option key={food.id} value={food.id}>{food.name}</option>)}
                  </select>
                </label>
              </div>
              <label>
                Preparation or recipe
                <textarea
                  rows={4}
                  maxLength={5000}
                  value={option.instructions}
                  onChange={(event) => onChange({ instructions: event.target.value })}
                />
              </label>
            </section>
  );
}

function WorkoutInPlanEditor({
  workout,
  suggestedExercises,
  onChange,
  onBack,
  onSave,
}: {
  workout: WorkoutTemplate;
  suggestedExercises: Exercise[];
  onChange: (workout: WorkoutTemplate) => void;
  onBack: () => void;
  onSave: () => Promise<void>;
}) {
  const [pickingExercise, setPickingExercise] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const exercises = useLiveQuery(() => db.exercises.bulkGet(workout.exerciseIds), [workout.exerciseIds.join('|')]) ?? [];
  const exerciseById = new Map([
    ...suggestedExercises.map((exercise) => [exercise.id, exercise] as const),
    ...exercises.filter((exercise): exercise is Exercise => exercise !== undefined).map((exercise) => [exercise.id, exercise] as const),
  ]);

  function changeSetLayout(exerciseId: string, count: number, warmupCount: number) {
    const safeCount = Math.max(1, Math.min(20, Math.trunc(count) || 1));
    const safeWarmupCount = Math.max(0, Math.min(safeCount, Math.trunc(warmupCount) || 0));
    const layout = Array.from({ length: safeCount }, (_, index) => index < safeWarmupCount);
    const oldDropLayout = workout.dropLayouts?.[exerciseId] ?? [];
    const oldLayout = workout.setLayouts[exerciseId] ?? [false, false, false];
    const oldTargets = workout.repTargets?.[exerciseId] ?? [];
    const oldIndexes = layout.map((warmup, index) => {
      const position = layout.slice(0, index + 1).filter((value) => value === warmup).length - 1;
      return oldLayout.map((value, oldIndex) => value === warmup ? oldIndex : -1).filter((oldIndex) => oldIndex >= 0)[position];
    });
    onChange({
      ...workout,
      setLayouts: {
        ...workout.setLayouts,
        [exerciseId]: layout,
      },
      dropLayouts: {
        ...workout.dropLayouts,
        [exerciseId]: layout.map((warmup, index) => warmup ? 0 : oldDropLayout[oldIndexes[index]] ?? 0),
      },
      repTargets: {
        ...workout.repTargets,
        [exerciseId]: layout.map((_, index) => oldTargets[oldIndexes[index]] ?? [null]),
      },
    });
  }

  function changeDropLayout(exerciseId: string, setIndex: number, count: number) {
    const layout = workout.setLayouts[exerciseId] ?? [false, false, false];
    const dropLayout = layout.map((_, index) => workout.dropLayouts?.[exerciseId]?.[index] ?? 0);
    dropLayout[setIndex] = Math.max(0, Math.min(MAX_DROP_STAGES, Math.trunc(count) || 0));
    const targets = (workout.repTargets?.[exerciseId] ?? []).map((stages, index) =>
      index === setIndex ? stages.slice(0, dropLayout[setIndex] + 1) : stages,
    );
    onChange({
      ...workout,
      dropLayouts: { ...workout.dropLayouts, [exerciseId]: dropLayout },
      repTargets: { ...workout.repTargets, [exerciseId]: targets },
    });
  }

  function changeRepTarget(exerciseId: string, setIndex: number, stageIndex: number, target?: RepTarget) {
    const layout = workout.setLayouts[exerciseId] ?? [false, false, false];
    const targets = layout.map((_, index) => [...(workout.repTargets?.[exerciseId]?.[index] ?? [null])]);
    while (targets[setIndex].length <= stageIndex) targets[setIndex].push(null);
    targets[setIndex][stageIndex] = target ?? null;
    onChange({ ...workout, repTargets: { ...workout.repTargets, [exerciseId]: targets } });
  }

  function addExercise(exerciseId: string) {
    setError('');
    onChange({
      ...workout,
      exerciseIds: [...workout.exerciseIds, exerciseId],
      setLayouts: { ...workout.setLayouts, [exerciseId]: [false, false, false] },
      dropLayouts: { ...workout.dropLayouts, [exerciseId]: [0, 0, 0] },
    });
  }

  function removeExercise(exerciseId: string) {
    setError('');
    const { [exerciseId]: _removed, ...setLayouts } = workout.setLayouts;
    const { [exerciseId]: _removedDropLayout, ...dropLayouts } = workout.dropLayouts ?? {};
    const { [exerciseId]: _removedRepTargets, ...repTargets } = workout.repTargets ?? {};
    const { [exerciseId]: _removedVariant, ...exerciseVariants } = workout.exerciseVariants ?? {};
    const supersetPairs = (workout.supersetPairs ?? [])
      .filter(([first, second]) => first !== exerciseId && second !== exerciseId);
    onChange({
      ...workout,
      exerciseIds: workout.exerciseIds.filter((id) => id !== exerciseId),
      setLayouts,
      dropLayouts,
      repTargets,
      exerciseVariants,
      supersetPairs: supersetPairs.length ? supersetPairs : undefined,
    });
  }

  async function saveWorkout() {
    if (!workout.name.trim()) {
      setError('Enter a name for this workout.');
      return;
    }
    if (!workout.exerciseIds.length) {
      setError('Add at least one exercise to this workout.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      await onSave();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  function moveExercise(index: number, offset: -1 | 1) {
    const exerciseIds = moveSupersetBlock(workout.exerciseIds, workout.supersetPairs, workout.exerciseIds[index], offset);
    onChange({ ...workout, exerciseIds });
  }

  function toggleSuperset(first: string, second: string) {
    const supersetPairs = toggleSupersetPair(workout.supersetPairs, first, second);
    onChange({ ...workout, supersetPairs: supersetPairs.length ? supersetPairs : undefined });
  }

  const exerciseBlocks = supersetBlocks(workout.exerciseIds, workout.supersetPairs);

  return (
    <div className="weekly-workout-editor">
      <button className="btn btn-ghost btn-small" onClick={onBack} disabled={saving}>Back to My Workouts</button>
      <label className="weekly-plan-name">
        Workout name
        <input
          value={workout.name}
          maxLength={80}
          onChange={(event) => {
            setError('');
            onChange({ ...workout, name: event.target.value });
          }}
        />
      </label>
      <p className="muted small">Link neighboring exercises as supersets. Drop stages are recorded as separate sets.</p>
      {suggestedExercises.some((exercise) => workout.exerciseIds.includes(exercise.id)) && (
        <p className="muted small">Missing exercises will be added to your exercise list when you save this workout.</p>
      )}
      <div className="weekly-workout-exercises">
        {workout.exerciseIds.map((id, index) => {
          const exercise = exerciseById.get(id);
          const nextId = workout.exerciseIds[index + 1] ?? '';
          const nextExercise = exerciseById.get(nextId);
          const savedLayout = workout.setLayouts[id];
          const layout = savedLayout?.length ? savedLayout : [false, false, false];
          const warmups = layout.filter(Boolean).length;
          const dropLayout = workout.dropLayouts?.[id] ?? [];
          const targets = workout.repTargets?.[id] ?? [];
          const fallback = { min: exercise?.repMin ?? DEFAULT_REP_MIN, max: exercise?.repMax ?? DEFAULT_REP_MAX };
          const label = supersetLabel(workout.exerciseIds, workout.supersetPairs, id);
          const linkedToNext = isSupersetPair(workout.supersetPairs, id, nextId);
          const blockIndex = exerciseBlocks.findIndex((block) => block.includes(id));
          return (
            <div className="weekly-workout-item" key={id}>
              <section className="card weekly-workout-exercise">
                <div className="weekly-workout-exercise-heading">
                  <div className="weekly-workout-exercise-title">
                    <strong>{exercise?.name ?? 'Exercise no longer available'}</strong>
                    {label && <span className="superset-badge">{label}</span>}
                  </div>
                  <div className="chips">
                    <button className="icon-btn" disabled={blockIndex === 0} onClick={() => moveExercise(index, -1)} aria-label="Move exercise up">
                      <Icon name="up" size={16} />
                    </button>
                    <button className="icon-btn" disabled={blockIndex === exerciseBlocks.length - 1} onClick={() => moveExercise(index, 1)} aria-label="Move exercise down">
                      <Icon name="down" size={16} />
                    </button>
                    <button className="icon-btn danger" onClick={() => removeExercise(id)} aria-label={`Remove ${exercise?.name ?? 'exercise'}`}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </div>
                {exercise && (
                  <VariantPicker
                    exercise={exercise}
                    variant={workout.exerciseVariants?.[id] ?? {}}
                    onChange={(variant) => {
                      const clean = cleanVariant(variant);
                      const exerciseVariants = { ...workout.exerciseVariants };
                      if (Object.keys(clean).length) exerciseVariants[id] = clean;
                      else delete exerciseVariants[id];
                      onChange({ ...workout, exerciseVariants });
                    }}
                  />
                )}
                <div className="weekly-workout-set-fields">
                  <label>
                    Sets
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={layout.length}
                      onChange={(event) => changeSetLayout(id, Number(event.target.value), warmups)}
                    />
                  </label>
                  <label>
                    Warm-up sets
                    <input
                      type="number"
                      min="0"
                      max={layout.length}
                      value={warmups}
                      onChange={(event) => changeSetLayout(id, layout.length, Number(event.target.value))}
                    />
                  </label>
                </div>
                {layout.some((warmup) => !warmup) && (
                  <div className="weekly-workout-drop-layout">
                    {layout.map((warmup, setIndex) => {
                      if (warmup) return null;
                      const setNumber = layout.slice(0, setIndex + 1).filter((value) => !value).length;
                      return (
                        <label key={setIndex}>
                          Drop stages · set {setNumber}
                          <select
                            value={dropLayout[setIndex] ?? 0}
                            onChange={(event) => changeDropLayout(id, setIndex, Number(event.target.value))}
                          >
                            <option value={0}>No drop stages</option>
                            {Array.from({ length: MAX_DROP_STAGES }, (_, dropIndex) => (
                              <option key={dropIndex + 1} value={dropIndex + 1}>{dropIndex + 1} drop stages</option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                )}
                <div className="plan-set-targets">
                  {layout.map((warmup, setIndex) => {
                    const number = layout.slice(0, setIndex + 1).filter((value) => value === warmup).length;
                    const setName = warmup ? `Warm-up ${number}` : `Set ${number}`;
                    return Array.from({ length: 1 + (warmup ? 0 : dropLayout[setIndex] ?? 0) }, (_, stageIndex) => {
                      const target = targets[setIndex]?.[stageIndex];
                      const name = stageIndex ? `${setName} · drop stage ${stageIndex}` : setName;
                      return (
                        <details key={`${setIndex}-${stageIndex}`}>
                          <summary>{name} · target {target?.min ?? fallback.min}–{target?.max ?? fallback.max} reps</summary>
                          <RepTargetEditor
                            label={`Target reps · ${name}`}
                            target={target}
                            fallback={fallback}
                            onSave={(value) => changeRepTarget(id, setIndex, stageIndex, value)}
                          />
                        </details>
                      );
                    });
                  })}
                </div>
              </section>
              {index < workout.exerciseIds.length - 1 && (
                <button
                  className={`btn btn-ghost btn-small superset-link ${linkedToNext ? 'is-linked' : ''}`}
                  onClick={() => toggleSuperset(id, nextId)}
                >
                  {linkedToNext ? 'Remove superset link' : `Link with ${nextExercise?.name ?? 'next exercise'} as superset`}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button className="btn btn-ghost btn-block" onClick={() => setPickingExercise(true)}>
        <Icon name="plus" size={16} /> Add exercise
      </button>
      {workout.exerciseIds.length === 0 && <p className="muted small">Add at least one exercise to this workout.</p>}
      {error && <p className="error small" role="alert">{error}</p>}
      <button className="btn btn-accent btn-block" onClick={() => void saveWorkout()} disabled={saving}>
        {saving ? 'Saving…' : 'Save Workout'}
      </button>
      <ExercisePicker
        open={pickingExercise}
        onClose={() => setPickingExercise(false)}
        onPick={addExercise}
        exclude={workout.exerciseIds}
      />
    </div>
  );
}
