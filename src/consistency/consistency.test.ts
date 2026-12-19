import { describe, expect, it } from 'vitest';
import type { Metrics } from '../metrics/metrics';
import { consistency, scoreFor } from './consistency';

const swing = (tempo: number, spine: number, reliable = true): Metrics => ({
  tempoRatio: { value: tempo, reliable },
  spineAngleChange: { value: spine, reliable },
});

describe('consistency', () => {
  it('scores 100 at no variation and 50 at the scale', () => {
    expect(scoreFor(0, 4)).toBe(100);
    expect(scoreFor(4, 4)).toBe(50);
    expect(scoreFor(8, 4)).toBe(20);
  });

  it('needs at least 3 swings', () => {
    expect(consistency([swing(3, -10), swing(3, -10)])).toBeNull();
  });

  it('identical swings score 100', () => {
    const r = consistency([swing(3, -10), swing(3, -10), swing(3, -10)])!;
    expect(r.score).toBe(100);
  });

  it('lists the least consistent metric first', () => {
    // Tempo steady; spine angle change jumps around a lot.
    const r = consistency([swing(3.0, -2), swing(3.1, -14), swing(3.0, -6), swing(2.9, -18)])!;
    expect(r.metrics[0].id).toBe('spineAngleChange');
    expect(r.metrics[0].score).toBeLessThan(r.metrics[1].score);
    expect(r.score).toBeLessThan(100);
  });

  it('ignores unreliable values', () => {
    const r = consistency([swing(3, -10), swing(3, -10), swing(3, -10), swing(9, -40, false)])!;
    expect(r.score).toBe(100);
  });
});
