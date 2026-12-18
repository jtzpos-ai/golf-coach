import { describe, expect, it } from 'vitest';
import { monotonicMs } from './landmarker';

describe('monotonicMs', () => {
  it('keeps timestamps strictly increasing even when frames round to the same ms', () => {
    const ms = monotonicMs();
    expect([0, 0.0002, 0.0167, 0.0168, 0.0333].map(ms)).toEqual([0, 1, 17, 18, 33]);
  });
});
