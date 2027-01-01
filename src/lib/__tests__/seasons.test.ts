import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { DEFAULT_DAILY_TASKS, getDailyChecklistTasks, saveDailyChecklistTasks } from '../dailyChecklist';
import {
  activateSeason,
  createAndActivateSeason,
  deactivateSeason,
  extendReverseSeason,
  prepProgress,
  prepReportProgress,
} from '../seasons';
import { getSeasonState } from '../seasonStorage';
import { createWeeklyPlan, deleteWorkoutFromLibrary, getArchivedWeeklyPlans, getCurrentWeeklyPlan, getInactiveSeasonPlans, getWorkoutLibrary, saveWeeklyPlan } from '../weeklyPlan';

describe('season profiles', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('keeps no-season settings separate and restores them when a phase ends', async () => {
    const manualTasks = DEFAULT_DAILY_TASKS.filter((task) => task.id !== 'meal-5');
    await saveDailyChecklistTasks(manualTasks);
    const manualPlan = createWeeklyPlan('Manual plan');
    await saveWeeklyPlan(manualPlan);

    const prep = await createAndActivateSeason(
      { phase: 'on-prep', name: 'Spring show', competitionDate: '2026-06-01' },
      '2026-01-01',
    );
    expect(prep.checklistTasks).toEqual(manualTasks);
    expect((await getSeasonState()).activeSeasonId).toBe(prep.id);

    const phaseTasks = [{ ...DEFAULT_DAILY_TASKS[0], label: 'Prep check-in' }];
    await saveDailyChecklistTasks(phaseTasks);
    const phasePlan = createWeeklyPlan('Prep plan');
    await saveWeeklyPlan(phasePlan);
    await deactivateSeason();

    expect((await getSeasonState()).activeSeasonId).toBeNull();
    expect(await getDailyChecklistTasks()).toEqual(manualTasks);
    expect((await getCurrentWeeklyPlan())?.name).toBe('Manual plan');

    await activateSeason(prep.id);
    expect(await getDailyChecklistTasks()).toEqual(phaseTasks);
    expect((await getCurrentWeeklyPlan())?.name).toBe('Prep plan');
  });

  it('counts prep days and weeks from activation and allows reverse extensions', async () => {
    const prep = await createAndActivateSeason(
      { phase: 'on-prep', name: 'Show prep', competitionDate: '2026-01-20' },
      '2026-01-01',
    );
    expect(prepProgress(prep, '2026-01-01')).toMatchObject({ day: 1, week: 1, daysOut: 19 });
    expect(prepProgress(prep, '2026-01-08')).toMatchObject({ day: 8, week: 2 });
    expect(prepReportProgress(prep, '2026-01-08')).toMatchObject({ week: 2, weeksOut: 2 });

    const reverse = await createAndActivateSeason(
      { phase: 'reverse', name: 'Reverse', plannedWeeks: 12 },
      '2026-01-01',
    );
    await extendReverseSeason(reverse.id, 2);
    const saved = (await getSeasonState()).profiles.find((profile) => profile.id === reverse.id);
    expect(saved).toMatchObject({ plannedWeeks: 12, extensionWeeks: 2 });
  });

  it('does not restore a deleted workout when switching back to a saved phase', async () => {
    const workout = { id: 'upper', name: 'Upper', exerciseIds: ['row'], setLayouts: { row: [false] } };
    const plan = createWeeklyPlan('Plan', [workout]);
    plan.gymDays.monday = workout.id;
    await saveWeeklyPlan(plan);
    const phase = await createAndActivateSeason({ phase: 'off-season', name: 'Off season' }, '2026-01-01');
    await deactivateSeason();
    await deleteWorkoutFromLibrary(workout.id);
    await activateSeason(phase.id);
    expect(await getWorkoutLibrary()).toEqual([]);
    expect(await getCurrentWeeklyPlan()).toMatchObject({ workouts: [], gymDays: {} });
  });

  it('keeps a phase nutrition plan in previous plans after ending and editing the phase again', async () => {
    const phase = await createAndActivateSeason(
      { phase: 'on-prep', name: 'Prep', competitionDate: '2026-06-01' },
      '2026-01-01',
    );
    const plan = createWeeklyPlan('Prep food');
    plan.mealSlots = [{
      id: 'breakfast',
      name: 'Breakfast',
      options: [{ id: 'oats', name: 'Oats', ingredients: [], instructions: 'Cook.' }],
    }];
    await saveWeeklyPlan(plan);
    await deactivateSeason();

    expect(await getCurrentWeeklyPlan()).toBeNull();
    expect(await getInactiveSeasonPlans()).toMatchObject([{ id: phase.id, plan: { mealSlots: plan.mealSlots } }]);
    expect(await getArchivedWeeklyPlans()).toMatchObject([{ name: 'Prep food', mealSlots: plan.mealSlots }]);

    await activateSeason(phase.id);
    const changed = structuredClone(plan);
    changed.mealSlots[0].options[0].name = 'Overnight oats';
    await saveWeeklyPlan(changed);
    await deactivateSeason();
    const archives = await getArchivedWeeklyPlans();
    expect(archives).toHaveLength(2);
    expect(archives.map((item) => item.mealSlots[0].options[0].name)).toEqual(['Oats', 'Overnight oats']);
    expect(new Set(archives.map((item) => item.id)).size).toBe(2);

    await activateSeason(phase.id);
    await deactivateSeason();
    expect(await getArchivedWeeklyPlans()).toHaveLength(2);
  });

  it('exposes plans from phases ended before archiving was introduced', async () => {
    const phase = await createAndActivateSeason({ phase: 'off-season', name: 'Old phase' }, '2026-01-01');
    const plan = createWeeklyPlan('Saved recipes');
    plan.mealSlots = [{ id: 'lunch', name: 'Lunch', options: [] }];
    await saveWeeklyPlan(plan);
    const state = await getSeasonState();
    await db.settings.put({ key: 'seasonState', value: { ...state, activeSeasonId: null } });

    expect(await getInactiveSeasonPlans()).toMatchObject([{ id: phase.id, name: 'Old phase', plan: { mealSlots: plan.mealSlots } }]);
  });

  it('keeps plans into prep and every replaced version in previous plans', async () => {
    const meals = (name: string) => [{ id: 'breakfast', name, options: [] }];
    const replaceWith = async (name: string) => {
      const current = (await getCurrentWeeklyPlan())!;
      await saveWeeklyPlan({ ...current, id: name, mealSlots: meals(name) });
    };
    const manual = { ...createWeeklyPlan('Plan'), mealSlots: meals('Manual') };
    await saveWeeklyPlan(manual);

    const prep = await createAndActivateSeason(
      { phase: 'on-prep', name: 'Prep', competitionDate: '2026-06-01' },
      '2026-01-01',
    );
    expect((await getCurrentWeeklyPlan())?.mealSlots).toEqual(manual.mealSlots);

    // The prep copy keeps the manual plan's ID, as do both archived versions of it.
    await saveWeeklyPlan({ ...manual, mealSlots: meals('Prep edit') });
    await replaceWith('Coach');
    await deactivateSeason();
    expect((await getCurrentWeeklyPlan())?.mealSlots).toEqual(manual.mealSlots);
    await replaceWith('New');

    const archives = await getArchivedWeeklyPlans();
    expect(archives.map((plan) => plan.mealSlots[0].name)).toEqual(['Prep edit', 'Coach', 'Manual']);
    expect(new Set(archives.map((plan) => plan.id)).size).toBe(3);

    await activateSeason(prep.id);
    expect((await getCurrentWeeklyPlan())?.mealSlots).toEqual(meals('Coach'));
    expect((await getArchivedWeeklyPlans()).map((plan) => plan.mealSlots[0].name)).toContain('New');
  });

  it('archives the outgoing phase when activating another saved phase', async () => {
    const first = await createAndActivateSeason({ phase: 'off-season', name: 'First' }, '2026-01-01');
    const plan = createWeeklyPlan('First plan');
    plan.cardioDays.monday = { minutes: 20 };
    await saveWeeklyPlan(plan);
    const second = await createAndActivateSeason({ phase: 'off-season', name: 'Second' }, '2026-01-01');
    const secondPlan = { ...plan, cardioDays: { friday: { minutes: 30 } } };
    await saveWeeklyPlan(secondPlan);

    await activateSeason(first.id);
    expect((await getSeasonState()).activeSeasonId).toBe(first.id);
    expect(await getArchivedWeeklyPlans()).toMatchObject([
      { cardioDays: { monday: { minutes: 20 } } },
      { cardioDays: { friday: { minutes: 30 } } },
    ]);
    expect((await getInactiveSeasonPlans()).some((item) => item.id === second.id)).toBe(true);
  });
});
