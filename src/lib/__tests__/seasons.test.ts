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
import { createWeeklyPlan, deleteWorkoutFromLibrary, getCurrentWeeklyPlan, getWorkoutLibrary, saveWeeklyPlan } from '../weeklyPlan';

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
});
