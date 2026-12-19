import { describe, expect, it } from 'vitest';
import { progressToTime, timeToProgress } from './sync';

const slow = { address: 1, top: 2.2, impact: 2.5, finish: 3.2 };
const fast = { address: 0.5, top: 1.3, impact: 1.55, finish: 2.0 };

describe('phase sync', () => {
  it('maps phase boundaries exactly', () => {
    expect(progressToTime(slow, 0)).toBe(1);
    expect(progressToTime(slow, 1)).toBe(2.2);
    expect(progressToTime(slow, 2)).toBe(2.5);
    expect(progressToTime(slow, 3)).toBe(3.2);
  });

  it('lines up the same moment in two swings with different tempo', () => {
    // Halfway through the downswing in the slow swing...
    const p = timeToProgress(slow, 2.35);
    expect(p).toBeCloseTo(1.5);
    // ...is halfway through the downswing in the fast one.
    expect(progressToTime(fast, p)).toBeCloseTo(1.425);
  });

  it('round-trips and clamps', () => {
    for (const t of [1, 1.7, 2.3, 2.9]) expect(progressToTime(slow, timeToProgress(slow, t))).toBeCloseTo(t);
    expect(timeToProgress(slow, 0)).toBe(0);
    expect(timeToProgress(slow, 9)).toBe(3);
    expect(progressToTime(slow, -1)).toBe(1);
  });
});
