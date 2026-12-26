import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, uid } from '../db';
import {
  DEFAULT_DAILY_TASKS,
  deleteDailyChecklistTemplate,
  emptyDailyChecklistEntry,
  getCompletedCardioPlanMinutesBetween,
  getDailyChecklistEntry,
  getDailyChecklistEntriesBetween,
  getDailyChecklistTasks,
  getDailyChecklistTemplates,
  getScheduledDailyTasks,
  markDailyGymComplete,
  saveDailyChecklistTemplate,
  saveDailyChecklistTasks,
  setDailyTaskCompletion,
  stepsForStats,
  updateDailyChecklistEntry,
  weeklyMorningWeightAverages,
} from '../dailyChecklist';
import { createWeeklyPlan, saveWeeklyPlan } from '../weeklyPlan';

describe('daily checklist', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('starts each date with an empty checklist entry', async () => {
    await updateDailyChecklistEntry('2026-12-17', (entry) => ({
      ...entry,
      completedIds: ['meal-1'],
      steps: 10_000,
      cardioPeriod: 'post-workout',
    }));

    expect(await getDailyChecklistEntry('2026-12-17')).toMatchObject({
      date: '2026-12-17',
      completedIds: ['meal-1'],
      steps: 10_000,
      cardioPeriod: 'post-workout',
    });
    expect(await getDailyChecklistEntry('2026-12-18')).toMatchObject({
      date: '2026-12-18',
      completedIds: [],
      morningWeight: null,
      steps: null,
    });
  });

  it('keeps daily metrics available across dates for rolling averages', async () => {
    await updateDailyChecklistEntry('2026-12-17', (entry) => ({ ...entry, morningWeight: 70.5, steps: 8_000 }));
    await updateDailyChecklistEntry('2026-12-18', (entry) => ({ ...entry, morningWeight: 70, steps: 10_000 }));

    expect(await getDailyChecklistEntriesBetween('2026-12-12', '2026-12-18')).toMatchObject([
      { date: '2026-12-17', morningWeight: 70.5, steps: 8_000 },
      { date: '2026-12-18', morningWeight: 70, steps: 10_000 },
    ]);
  });

  it('uses the goal captured when a blank steps task is completed, until it is unchecked', async () => {
    const task = { id: 'steps', label: 'Steps', type: 'steps' as const, enabled: true, target: 8_000 };
    const date = '2026-12-17';
    await updateDailyChecklistEntry(date, (entry) => setDailyTaskCompletion(entry, task, true));

    const [saved] = await getDailyChecklistEntriesBetween(date, date);
    expect(saved.steps).toBeNull();
    expect(stepsForStats(saved)).toBe(8_000);
    expect(stepsForStats({ ...saved, steps: 9_500 })).toBe(9_500);
    expect(stepsForStats({ ...saved, steps: 0 })).toBe(0);

    await updateDailyChecklistEntry(date, (entry) => setDailyTaskCompletion(entry, { ...task, target: 12_000 }, false));
    expect(stepsForStats(await getDailyChecklistEntry(date))).toBeNull();
    await updateDailyChecklistEntry(date, (entry) => setDailyTaskCompletion(entry, { ...task, target: 12_000 }, true));
    expect(stepsForStats(await getDailyChecklistEntry(date))).toBe(12_000);
  });

  it('does not count an unchecked or unrelated task as steps', () => {
    const entry = emptyDailyChecklistEntry('2026-12-17');
    const other = { id: 'other', label: 'Other', type: 'check' as const, enabled: true };
    expect(stepsForStats(entry)).toBeNull();
    expect(stepsForStats(setDailyTaskCompletion(entry, other, true))).toBeNull();
    expect(stepsForStats({ ...entry, completedStepGoals: { steps: 10_000 } })).toBeNull();
  });

  it('stores meal choices separately for each date', async () => {
    await updateDailyChecklistEntry('2026-12-17', (entry) => ({
      ...entry,
      mealChoices: { lunch: 'chicken-bowl' },
    }));
    await updateDailyChecklistEntry('2026-12-18', (entry) => ({
      ...entry,
      mealChoices: { lunch: 'tofu-bowl' },
    }));

    expect((await getDailyChecklistEntry('2026-12-17')).mealChoices).toEqual({ lunch: 'chicken-bowl' });
    expect((await getDailyChecklistEntry('2026-12-18')).mealChoices).toEqual({ lunch: 'tofu-bowl' });
  });

  it('counts completed cardio using the planned minutes for scheduled days only', async () => {
    const plan = createWeeklyPlan();
    plan.cardioDays.monday = { minutes: 30 };
    plan.cardioDays.friday = { minutes: 20 };
    await saveWeeklyPlan(plan);
    await updateDailyChecklistEntry('2026-12-14', (entry) => ({ ...entry, completedIds: ['cardio'] }));
    await updateDailyChecklistEntry('2026-12-15', (entry) => ({ ...entry, completedIds: ['cardio'] }));
    await updateDailyChecklistEntry('2026-12-18', (entry) => ({ ...entry, completedIds: [] }));

    expect(await getCompletedCardioPlanMinutesBetween('2026-12-14', '2026-12-20')).toBe(30);
  });

  it('calculates morning-weight averages by Monday-based week', () => {
    const entries = [
      { ...emptyDailyChecklistEntry('2026-12-14'), morningWeight: 70 },
      { ...emptyDailyChecklistEntry('2026-12-16'), morningWeight: 72 },
      { ...emptyDailyChecklistEntry('2026-12-20'), morningWeight: null },
      { ...emptyDailyChecklistEntry('2026-12-21'), morningWeight: 68 },
    ];

    expect(weeklyMorningWeightAverages(entries)).toEqual([
      { weekStart: '2026-12-14', average: 71, days: 2 },
      { weekStart: '2026-12-21', average: 68, days: 1 },
    ]);
  });

  it('migrates the previous single-day entry when a new date is updated', async () => {
    await db.settings.put({
      key: 'dailyChecklistEntry',
      value: { date: '2026-12-17', completedIds: [], morningWeight: 71, steps: 9_000 },
    });

    await updateDailyChecklistEntry('2026-12-18', (entry) => ({ ...entry, steps: 10_000 }));

    expect((await getDailyChecklistEntry('2026-12-17')).morningWeight).toBe(71);
    expect((await getDailyChecklistEntry('2026-12-18')).steps).toBe(10_000);
    expect(await db.settings.get('dailyChecklistEntry')).toBeUndefined();
  });

  it('saves personal task edits independently from the daily reset', async () => {
    const defaults = await getDailyChecklistTasks();
    expect(defaults).toEqual(DEFAULT_DAILY_TASKS);
    expect(defaults.find((task) => task.type === 'steps')?.target).toBe(10_000);

    const edited = defaults.filter((task) => task.id !== 'meal-5');
    edited[0] = { ...edited[0], label: 'Vikt på morgonen' };
    await saveDailyChecklistTasks(edited);

    expect(await getDailyChecklistTasks()).toEqual(edited);
    expect(await getDailyChecklistEntry('2026-12-18')).toMatchObject({ completedIds: [], steps: null });
    expect(await getDailyChecklistTasks()).toEqual(edited);
  });

  it('translates unchanged legacy defaults while preserving custom task names', async () => {
    const legacyLabels: Record<string, string> = {
      'morning-weight': 'Morgonvikt',
      'meal-1': 'Måltid 1',
      'meal-2': 'Måltid 2',
      'meal-3': 'Måltid 3',
      'meal-4': 'Måltid 4',
      'meal-5': 'Måltid 5',
      'gym-training': 'Dagens gymträning',
      steps: 'Antal steg',
      other: 'Övrig punkt',
    };
    const savedTasks = DEFAULT_DAILY_TASKS.map((task) => ({
      ...task,
      label: legacyLabels[task.id] ?? task.label,
    }));
    savedTasks[0] = { ...savedTasks[0], label: 'My morning weigh-in' };
    await db.settings.put({ key: 'dailyChecklistTasks', value: savedTasks });

    const loadedTasks = await getDailyChecklistTasks();

    expect(loadedTasks.find((task) => task.id === 'meal-1')?.label).toBe('Meal 1');
    expect(loadedTasks.find((task) => task.id === 'morning-weight')?.label).toBe('My morning weigh-in');
  });

  it('creates, updates, loads, and deletes named daily checklist templates', async () => {
    const id = uid();
    const templateTasks = DEFAULT_DAILY_TASKS
      .filter((task) => task.type !== 'gym')
      .map((task) => ({ ...task }));

    await saveDailyChecklistTemplate({ id, name: 'Vilodag', tasks: templateTasks });
    expect(await getDailyChecklistTemplates()).toEqual([
      { id, name: 'Vilodag', tasks: templateTasks },
    ]);

    await saveDailyChecklistTemplate({
      id,
      name: 'Lätt dag',
      tasks: [{ ...DEFAULT_DAILY_TASKS[0], label: 'Kontrollvikt' }],
    });
    expect(await getDailyChecklistTemplates()).toEqual([
      { id, name: 'Lätt dag', tasks: [{ ...DEFAULT_DAILY_TASKS[0], label: 'Kontrollvikt' }] },
    ]);

    await deleteDailyChecklistTemplate(id);
    expect(await getDailyChecklistTemplates()).toEqual([]);
  });

  it('marks gym training complete when a workout finishes', async () => {
    const plan = createWeeklyPlan();
    plan.workouts = [{ id: 'workout-a', name: 'Workout A', exerciseIds: ['squat'], setLayouts: { squat: [false, false, false] } }];
    plan.gymDays.thursday = 'workout-a';
    await saveWeeklyPlan(plan);
    const otherTasks = DEFAULT_DAILY_TASKS
      .filter((task) => task.id !== 'gym-training')
      .map((task) => task.id);
    await updateDailyChecklistEntry('2026-12-17', (entry) => ({ ...entry, completedIds: otherTasks }));

    await markDailyGymComplete('2026-12-17');
    expect((await getDailyChecklistEntry('2026-12-17')).completedIds).toContain('gym-training');
    expect(await markDailyGymComplete('2026-12-17')).toBe(false);
  });

  it('reports when finishing a workout completes the whole daily list', async () => {
    const plan = createWeeklyPlan();
    plan.workouts = [{ id: 'workout-a', name: 'Workout A', exerciseIds: ['squat'], setLayouts: { squat: [false, false, false] } }];
    plan.gymDays.thursday = 'workout-a';
    await saveWeeklyPlan(plan);
    const otherTasks = DEFAULT_DAILY_TASKS
      .filter((task) => task.id !== 'gym-training')
      .map((task) => task.id);
    await updateDailyChecklistEntry('2026-12-17', (entry) => ({ ...entry, completedIds: otherTasks }));

    expect(await markDailyGymComplete('2026-12-17')).toBe(true);
  });

  it('only includes gym and cardio tasks scheduled for the given weekday', async () => {
    const plan = createWeeklyPlan();
    plan.workouts = [{ id: 'workout-a', name: 'Workout A', exerciseIds: ['squat'], setLayouts: { squat: [false, false, false] } }];
    plan.gymDays.monday = 'workout-a';
    plan.cardioDays.friday = { minutes: 25 };
    await saveWeeklyPlan(plan);

    expect(await getScheduledDailyTasks('2026-12-14')).toEqual(
      DEFAULT_DAILY_TASKS.filter((task) => task.enabled && task.type !== 'cardio'),
    );
    expect(await getScheduledDailyTasks('2026-12-18')).toEqual(
      DEFAULT_DAILY_TASKS.filter((task) => task.enabled && task.type !== 'gym'),
    );
    expect(await getScheduledDailyTasks('2026-12-15')).toEqual(
      DEFAULT_DAILY_TASKS.filter((task) => task.enabled && task.type !== 'gym' && task.type !== 'cardio'),
    );
  });

  it('does not mark a gym task complete on an unscheduled day', async () => {
    expect(await markDailyGymComplete('2026-12-17')).toBe(false);
    expect((await getDailyChecklistEntry('2026-12-17')).completedIds).not.toContain('gym-training');
  });
});
