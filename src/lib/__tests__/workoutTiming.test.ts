import { describe, expect, it } from 'vitest';
import { exerciseTransitionRestSeconds } from '../workoutTiming';

describe('exercise transition rest', () => {
  it('uses five minutes after a completed exercise when timing is enabled and another exercise follows', () => {
    expect(exerciseTransitionRestSeconds(true, true, true)).toBe(300);
  });

  it('does not start the transition rest when timing is disabled or there is no next exercise', () => {
    expect(exerciseTransitionRestSeconds(false, true, true)).toBeNull();
    expect(exerciseTransitionRestSeconds(true, false, true)).toBeNull();
    expect(exerciseTransitionRestSeconds(true, true, false)).toBeNull();
  });
});
