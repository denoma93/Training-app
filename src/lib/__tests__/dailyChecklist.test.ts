import 'fake-indexeddb/auto';
import { liveQuery } from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, uid } from '../db';
import {
  dailyMetricAverages,
  DEFAULT_DAILY_TASKS,
  deleteDailyChecklistTemplate,
  emptyDailyChecklistEntry,
  getCompletedCardioPlanMinutesBetween,
  getDailyChecklistEntry,
  getDailyChecklistEntriesBetween,
  getDailyChecklistTasks,
  getDailyChecklistTemplates,
  getScheduledDailyTasks,
  isoWeekNumber,
  markDailyGymComplete,
  recentLocalDayKeys,
  saveDailyChecklistTemplate,
  saveDailyChecklistTasks,
  scheduledDailyTasks,
  setDailyTaskCompletion,
  shiftLocalDayKey,
  stepsForStats,
  updateDailyChecklistEntry,
  weeklyMorningWeightAverages,
  weekLocalDayKeys,
} from '../dailyChecklist';
import { createWeeklyPlan, saveWeeklyPlan } from '../weeklyPlan';

describe('daily checklist', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('navigates Monday-based weeks across year and daylight-saving boundaries', () => {
    expect(weekLocalDayKeys('2027-01-01')).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
      '2027-01-01', '2027-01-02', '2027-01-03',
    ]);
    expect(isoWeekNumber('2027-01-01')).toBe(53);
    expect(isoWeekNumber('2027-01-04')).toBe(1);
    expect(shiftLocalDayKey('2026-03-23', 7)).toBe('2026-03-30');
    expect(weekLocalDayKeys('2026-03-29')[6]).toBe('2026-03-29');
  });

  it('uses the selected date and current schedule for each day in the week', async () => {
    const plan = createWeeklyPlan();
    plan.workouts = [{ id: 'legs', name: 'Legs', exerciseIds: ['squat'], setLayouts: { squat: [false] } }];
    plan.gymDays.monday = 'legs';
    plan.cardioDays.friday = { minutes: 25 };
    const monday = scheduledDailyTasks(DEFAULT_DAILY_TASKS, plan, '2026-12-14');
    const friday = scheduledDailyTasks(DEFAULT_DAILY_TASKS, plan, '2026-12-18');
    expect(monday.some((task) => task.type === 'gym')).toBe(true);
    expect(monday.some((task) => task.type === 'cardio')).toBe(false);
    expect(friday.some((task) => task.type === 'gym')).toBe(false);
    expect(friday.some((task) => task.type === 'cardio')).toBe(true);

    await updateDailyChecklistEntry('2026-12-14', (entry) => ({ ...entry, completedIds: ['meal-1'] }));
    await updateDailyChecklistEntry('2026-12-18', (entry) => ({ ...entry, completedIds: ['meal-1', 'cardio'] }));
    const entries = await getDailyChecklistEntriesBetween('2026-12-14', '2026-12-20');
    expect(monday.filter((task) => entries[0].completedIds.includes(task.id))).toHaveLength(1);
    expect(friday.filter((task) => entries[1].completedIds.includes(task.id))).toHaveLength(2);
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
    await updateDailyChecklistEntry('2026-12-20', (entry) => ({ ...entry, morningWeight: 70.5, steps: 8_000 }));
    await updateDailyChecklistEntry('2026-12-21', (entry) => ({ ...entry, morningWeight: 70, steps: 10_000 }));
    const days = recentLocalDayKeys(7, new Date('2026-12-21T12:00:00'));

    expect(await getDailyChecklistEntriesBetween(days[0], days[6])).toMatchObject([
      { date: '2026-12-20', morningWeight: 70.5, steps: 8_000 },
      { date: '2026-12-21', morningWeight: 70, steps: 10_000 },
    ]);
  });

  it('averages recorded days separately and uses captured step goals only when no count is entered', () => {
    const task = { id: 'steps', label: 'Steps', type: 'steps' as const, enabled: true, target: 8_000 };
    const entries = [
      { ...emptyDailyChecklistEntry('2026-12-15'), morningWeight: 70, steps: 6_000 },
      { ...setDailyTaskCompletion(emptyDailyChecklistEntry('2026-12-16'), task, true), morningWeight: 72 },
      { ...emptyDailyChecklistEntry('2026-12-17'), steps: 0 },
      emptyDailyChecklistEntry('2026-12-18'),
    ];
    expect(dailyMetricAverages(entries)).toEqual({
      weight: { average: 71, days: 2 },
      steps: { average: 14_000 / 3, days: 3 },
    });
    expect(dailyMetricAverages([])).toEqual({
      weight: { average: null, days: 0 },
      steps: { average: null, days: 0 },
    });
  });

  it('uses the selected week and updates averages when its entries are saved or edited', async () => {
    const previousDays = weekLocalDayKeys('2026-12-20');
    const days = weekLocalDayKeys('2026-12-21');
    await updateDailyChecklistEntry('2026-12-20', (entry) => ({ ...entry, morningWeight: 100, steps: 1 }));
    await updateDailyChecklistEntry('2026-12-21', (entry) => ({ ...entry, morningWeight: 70, steps: 8_000 }));
    expect(dailyMetricAverages(await getDailyChecklistEntriesBetween(previousDays[0], previousDays[6]))).toEqual({
      weight: { average: 100, days: 1 }, steps: { average: 1, days: 1 },
    });
    let result: ReturnType<typeof dailyMetricAverages> | undefined;
    let queryError: unknown;
    const subscription = liveQuery(async () =>
      dailyMetricAverages(await getDailyChecklistEntriesBetween(days[0], days[6])),
    ).subscribe({
      next: (value) => { result = value; },
      error: (error) => { queryError = error; },
    });
    try {
      await vi.waitFor(() => {
        expect(queryError).toBeUndefined();
        expect(result).toEqual({ weight: { average: 70, days: 1 }, steps: { average: 8_000, days: 1 } });
      });
      await updateDailyChecklistEntry('2026-12-22', (entry) => ({ ...entry, morningWeight: 74, steps: 12_000 }));
      await vi.waitFor(() => expect(result).toEqual({
        weight: { average: 72, days: 2 }, steps: { average: 10_000, days: 2 },
      }));
      await updateDailyChecklistEntry('2026-12-22', (entry) => ({ ...entry, morningWeight: 76, steps: 14_000 }));
      await vi.waitFor(() => expect(result).toEqual({
        weight: { average: 73, days: 2 }, steps: { average: 11_000, days: 2 },
      }));
    } finally {
      subscription.unsubscribe();
    }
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
