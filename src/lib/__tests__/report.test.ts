import { describe, expect, it } from 'vitest';
import type { Exercise, Workout, WorkoutSet } from '../db';
import { startOfWeek, type Data } from '../analytics';
import { headSets, latestReport, weeklyReport } from '../report';

const DAY = 86400000;
// "Now" is a Wednesday; last week = the Mon–Sun before it.
const NOW = new Date('2026-12-09T18:00:00').getTime();
const THIS_WEEK = startOfWeek(NOW);
const LAST_WEEK = startOfWeek(THIS_WEEK - 3 * DAY);

const EX: Exercise[] = [
  ['Barbell Curl', 'Biceps', 'Barbell'],
  ['Hammer Curl', 'Biceps', 'Dumbbell'],
  ['Tricep Pushdown', 'Triceps', 'Cable'],
  ['Back Squat', 'Legs', 'Barbell'],
  ['Romanian Deadlift', 'Legs', 'Barbell'],
  ['Bench Press', 'Chest', 'Barbell'],
  ['Barbell Row', 'Back', 'Barbell'],
  ['Overhead Press', 'Shoulders', 'Barbell'],
  ['Hip Thrust', 'Glutes', 'Barbell'],
  ['Plank', 'Core', 'Bodyweight'],
].map(([name, muscle, equipment]) => ({ id: name, name, muscle, equipment, videos: [], createdAt: 0 }));

let n = 0;
function add(data: Data, start: number, name: string, items: [string, number][], open = false) {
  const id = `w${++n}`;
  data.workouts.push({ id, name, startedAt: start, endedAt: open ? undefined : start + 3600000, exerciseIds: items.map((i) => i[0]) } as Workout);
  for (const [ex, count] of items)
    for (let i = 0; i < count; i++)
      data.sets.push({ id: `s${++n}`, workoutId: id, exerciseId: ex, order: i, weight: 50, reps: 10, done: !open, performedAt: start } as WorkoutSet);
  return id;
}

/** A normal week: arms twice (curls + pushdowns), legs, push, pull. */
function normalWeek(data: Data, ws: number, skipTricepsOnThursday = false) {
  add(data, ws + 9 * 3600000, 'Arms', [['Barbell Curl', 3], ['Tricep Pushdown', 3]]);
  add(data, ws + 1 * DAY + 9 * 3600000, 'Legs', [['Back Squat', 3], ['Romanian Deadlift', 3], ['Hip Thrust', 3], ['Plank', 3]]);
  add(data, ws + 2 * DAY + 9 * 3600000, 'Upper', [['Bench Press', 3], ['Barbell Row', 3], ['Overhead Press', 3]]);
  add(data, ws + 3 * DAY + 9 * 3600000, 'Arms', skipTricepsOnThursday ? [['Barbell Curl', 3], ['Hammer Curl', 3]] : [['Hammer Curl', 3], ['Tricep Pushdown', 3]]);
}

function build(lastWeekSkips: boolean): Data {
  const data: Data = { workouts: [], sets: [], exercises: EX };
  for (let w = 5; w >= 2; w--) normalWeek(data, startOfWeek(LAST_WEEK - (w - 1) * 7 * DAY + DAY));
  normalWeek(data, LAST_WEEK, lastWeekSkips);
  return data;
}

describe('weekly report', () => {
  it('counts a custom exercise under its explicitly selected target area', () => {
    const custom: Exercise = {
      id: 'custom-fly',
      name: 'Custom Fly',
      muscle: 'Chest',
      targetHead: 'chest.upper',
      videos: [],
      createdAt: 0,
    };
    const data: Data = {
      exercises: [custom],
      workouts: [{ id: 'w1', startedAt: 1, endedAt: 2, exerciseIds: [custom.id] }],
      sets: [{
        id: 's1',
        workoutId: 'w1',
        exerciseId: custom.id,
        order: 0,
        weight: 20,
        reps: 10,
        done: true,
        performedAt: 1,
      }],
    };

    expect(headSets(data, 0, 3)).toEqual({ 'chest.upper': 1 });
  });

  it('makes the current week available as soon as it has a completed workout', () => {
    const data = build(false);
    add(data, THIS_WEEK + DAY + 9 * 3600000, 'Arms', [['Barbell Curl', 3]]);
    expect(latestReport(data, NOW)?.weekStart).toBe(THIS_WEEK);
  });

  it('counts a completed workout without set updates but excludes its untimed duration', () => {
    const data = build(false);
    data.workouts.push({
      id: 'no-changes',
      startedAt: THIS_WEEK + DAY,
      endedAt: THIS_WEEK + DAY + 3600000,
      timingEnabled: false,
      timedDurationMs: 0,
      exerciseIds: ['Barbell Curl'],
    });

    const report = weeklyReport(data, THIS_WEEK)!;
    expect(report.workouts).toBe(1);
    expect(report.minutes).toBe(0);
    expect(report.sets).toBe(0);
  });

  it('totals completed working-set weight times reps for finished workouts in the selected week', () => {
    const data: Data = { workouts: [], sets: [], exercises: EX };
    const currentId = add(data, THIS_WEEK + DAY, 'Current', [['Barbell Curl', 1]]);
    const currentSet = data.sets.find((set) => set.workoutId === currentId)!;
    data.sets.push(
      { ...currentSet, id: 'warmup', warmup: true, weight: 100 },
      { ...currentSet, id: 'incomplete', done: false, weight: 100 },
      { ...currentSet, id: 'drop', weight: 20, reps: 5, dropIndex: 1 },
      { ...currentSet, id: 'missing-reps', reps: null },
    );
    add(data, LAST_WEEK + DAY, 'Previous', [['Barbell Curl', 1]]);
    const openId = add(data, THIS_WEEK + 2 * DAY, 'Open', [['Barbell Curl', 1]], true);
    data.sets.find((set) => set.workoutId === openId)!.done = true;

    expect(weeklyReport(data, THIS_WEEK)?.volume).toBe(600);
    expect(weeklyReport(data, LAST_WEEK)?.volume).toBe(500);
  });

  it('includes notes only from completed workouts in the selected week', () => {
    const data = build(false);
    data.workouts.push(
      {
        id: 'workout-note',
        name: 'Upper',
        startedAt: THIS_WEEK + DAY,
        endedAt: THIS_WEEK + DAY + 3600000,
        exerciseIds: [],
        notes: 'Felt strong today.',
      },
      {
        id: 'unfinished-note',
        name: 'Unfinished',
        startedAt: THIS_WEEK + 2 * DAY,
        exerciseIds: [],
        notes: 'Should not appear.',
      },
      {
        id: 'previous-week-note',
        name: 'Previous week',
        startedAt: LAST_WEEK + DAY,
        endedAt: LAST_WEEK + DAY + 3600000,
        exerciseIds: [],
        notes: 'Outside the selected week.',
      },
    );

    expect(weeklyReport(data, THIS_WEEK)?.workoutNotes).toEqual([
      {
        workoutId: 'workout-note',
        workoutName: 'Upper',
        startedAt: THIS_WEEK + DAY,
        notes: 'Felt strong today.',
      },
    ]);
  });

  it('flags triceps hit once instead of the usual twice', () => {
    const data = build(true);
    const r = weeklyReport(data, LAST_WEEK)!;
    expect(r.workouts).toBe(4);
    expect(r.usual?.muscleFreq.Triceps).toBe(2);
    const tri = r.lacking.find((m) => m.muscle === 'Triceps')!;
    expect(tri.status).toBe('low');
    expect(tri.reason).toBe('Hit 1× (usually 2×)');
    expect(r.lacking.map((m) => m.muscle)).toEqual(['Triceps']);
    expect(r.allGood).toBe(false);
  });

  it('first week: only flags muscles that were not hit at all', () => {
    const data: Data = { workouts: [], sets: [], exercises: EX };
    add(data, LAST_WEEK + 9 * 3600000, 'Arms', [['Barbell Curl', 3], ['Tricep Pushdown', 3]]);
    const r = weeklyReport(data, LAST_WEEK)!;
    expect(r.usual).toBeNull();
    expect(r.lacking.map((m) => m.muscle)).not.toContain('Biceps');
    expect(r.lacking.map((m) => m.muscle)).toContain('Legs');
    expect(r.lacking.every((m) => m.status === 'missed')).toBe(true);
  });

  it('reports a weekly estimated 1RM decline from the previous completed session', () => {
    const data = build(false);
    const currentWorkoutId = add(data, THIS_WEEK + DAY + 9 * 3600000, 'Arms', [['Barbell Curl', 3]]);
    for (const set of data.sets.filter((item) => item.workoutId === currentWorkoutId)) set.weight = 40;
    const unfinishedWorkoutId = add(data, THIS_WEEK + 2 * DAY + 9 * 3600000, 'Arms', [['Barbell Curl', 3]], true);
    for (const set of data.sets.filter((item) => item.workoutId === unfinishedWorkoutId)) {
      set.weight = 20;
      set.done = true;
    }

    const report = weeklyReport(data, THIS_WEEK)!;
    expect(report.weaknesses).toHaveLength(1);
    expect(report.weaknesses[0].exercise.id).toBe('Barbell Curl');
    expect(report.weaknesses[0].before).toBeCloseTo(50 * (1 + 10 / 30));
    expect(report.weaknesses[0].after).toBeCloseTo(40 * (1 + 10 / 30));
    expect(report.weaknesses[0].pct).toBeCloseTo(-20);
  });
});
