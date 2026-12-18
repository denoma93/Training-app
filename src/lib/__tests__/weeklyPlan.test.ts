import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import { createWeeklyPlan, getArchivedWeeklyPlans, getCurrentWeeklyPlan, saveWeeklyPlan, weekdayForDate } from '../weeklyPlan';

describe('weekly plan', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('archives the previous plan when a new current plan is saved', async () => {
    const first = createWeeklyPlan('First');
    first.workouts = [{ id: 'workout-a', name: 'Workout A', exerciseIds: ['squat'], setLayouts: { squat: [false, false, false] } }];
    first.gymDays.monday = 'workout-a';
    await saveWeeklyPlan(first);

    const next = createWeeklyPlan('Next');
    next.cardioDays.friday = { variant: 'post-workout', minutes: 25 };
    await saveWeeklyPlan(next);

    expect(await getCurrentWeeklyPlan()).toEqual(next);
    expect(await getArchivedWeeklyPlans()).toMatchObject([{ ...first, archivedAt: expect.any(Number) }]);
  });

  it('updates the current plan without creating an archive entry', async () => {
    const plan = createWeeklyPlan('Current');
    await saveWeeklyPlan(plan);
    await saveWeeklyPlan({ ...plan, name: 'Updated' });

    expect((await getCurrentWeeklyPlan())?.name).toBe('Updated');
    expect(await getArchivedWeeklyPlans()).toEqual([]);
  });

  it('moves legacy saved workouts into a plan and clears the separate list', async () => {
    const workout = {
      id: 'legacy-workout',
      name: 'Legacy workout',
      exerciseIds: ['squat'],
      setLayouts: { squat: [false, false, false] },
    };
    await db.settings.put({ key: 'workoutTemplates', value: [workout] });
    const plan = createWeeklyPlan('Migrated');
    plan.workouts = [workout];
    plan.gymDays.monday = workout.id;

    await saveWeeklyPlan(plan);

    expect(await getCurrentWeeklyPlan()).toMatchObject({ workouts: [workout], gymDays: { monday: workout.id } });
    expect((await db.settings.get('workoutTemplates'))?.value).toEqual([]);
  });

  it('maps local calendar dates to weekdays with Monday as the first day', () => {
    expect(weekdayForDate('2026-12-14')).toBe('monday');
    expect(weekdayForDate('2026-12-20')).toBe('sunday');
  });
});
