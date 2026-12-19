import { describe, expect, it } from 'vitest';
import { interiorAngle, lineAngle, makeShape } from './annotations';

describe('annotation geometry', () => {
  it('measures a line against horizontal in true proportions', () => {
    // On a 9:16 portrait video, equal normalized dx and dy is NOT 45°.
    expect(lineAngle({ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, 1)).toBeCloseTo(45);
    expect(lineAngle({ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, 9 / 16)).toBeCloseTo((Math.atan2(0.5, 0.5 * 9 / 16) * 180) / Math.PI);
    expect(lineAngle({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 9 / 16)).toBeCloseTo(0);
  });

  it('measures the interior angle at the vertex', () => {
    expect(interiorAngle({ x: 1, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0 }, 1)).toBeCloseTo(90);
    expect(interiorAngle({ x: 0, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.5 }, 1)).toBeCloseTo(180);
  });

  it('builds shapes from tapped points', () => {
    expect(makeShape('angle', [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }])).toMatchObject({ kind: 'angle', vertex: { x: 1, y: 1 } });
  });
});
