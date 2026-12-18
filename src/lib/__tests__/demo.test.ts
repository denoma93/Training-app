import { describe, expect, it } from 'vitest';
import { generateDemoData } from '../demo';

describe('demo data', () => {
  it('makes 10 finished sessions over 2 weeks', () => {
    const now = new Date('2026-12-07T20:00:00').getTime();
    const d = generateDemoData(now);
    expect(d.workouts).toHaveLength(10);
    expect(d.workouts.every((w) => w.endedAt && w.endedAt > w.startedAt && w.endedAt < now)).toBe(true);
    expect(d.sets.every((s) => s.done && d.workouts.some((w) => w.id === s.workoutId))).toBe(true);
    if (process.env.SHOW_DEMO) {
      for (const w of d.workouts) {
        console.log(`\n${new Date(w.startedAt).toLocaleString('sv-SE')}  ${w.name}`);
        for (const eid of w.exerciseIds) {
          const ex = d.exercises.find((e) => e.id === eid)!;
          const ss = d.sets.filter((s) => s.workoutId === w.id && s.exerciseId === eid && !s.warmup);
          console.log(`  ${ex.name.padEnd(26)} ${ss.map((s) => `${s.weight ?? 'BW'}×${s.reps}`).join('  ')}`);
        }
      }
    }
  });
});
