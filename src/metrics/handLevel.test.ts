import { describe, expect, it } from 'vitest';
import type { Keypoints } from '../pose/types';
import { handLevel } from './handLevel';

const kp = (pts: Record<string, readonly [number, number]>): Keypoints =>
  Object.fromEntries(Object.entries(pts).map(([k, [x, y]]) => [k, { x, y, c: 0.9 }]));

describe('handLevel', () => {
  it('is 0 on the shoulder line and 1 on the ear line when shoulders are level', () => {
    const base = { lShoulder: [0.4, 0.5], rShoulder: [0.6, 0.5], lEar: [0.48, 0.4], rEar: [0.52, 0.4] } as const;
    expect(handLevel(kp({ ...base, lWrist: [0.3, 0.5], rWrist: [0.3, 0.5] }), 1)!.level).toBeCloseTo(0);
    expect(handLevel(kp({ ...base, lWrist: [0.3, 0.4], rWrist: [0.3, 0.4] }), 1)!.level).toBeCloseTo(1);
    expect(handLevel(kp({ ...base, lWrist: [0.3, 0.55], rWrist: [0.3, 0.55] }), 1)!.level).toBeCloseTo(-0.5);
  });

  it('follows a tilted shoulder line instead of the horizontal', () => {
    // Shoulders tilted 45°: right shoulder higher. Ears 0.1 above the line (perpendicular).
    const s = Math.SQRT1_2;
    const pts = {
      lShoulder: [0.5, 0.5], rShoulder: [0.5 + 0.1 * s, 0.5 - 0.1 * s],
      lEar: [0.5 - 0.1 * s, 0.5 - 0.1 * s], rEar: [0.5 - 0.1 * s, 0.5 - 0.1 * s],
      // Hands far out along the extended shoulder line: level 0, although well above the shoulders.
      lWrist: [0.3, 0.7 - 0.4], rWrist: [0.3, 0.7 - 0.4],
    } as Record<string, [number, number]>;
    // put the hands exactly on the line: x = 0.5 + t*s, y = 0.5 - t*s with t = -0.2 → below-left
    pts.lWrist = pts.rWrist = [0.5 - 0.2 * s, 0.5 + 0.2 * s];
    expect(handLevel(kp(pts), 1)!.level).toBeCloseTo(0);
    pts.lWrist = pts.rWrist = [0.5 - 0.2 * s - 0.05 * s, 0.5 + 0.2 * s - 0.05 * s];
    expect(handLevel(kp(pts), 1)!.level).toBeCloseTo(0.5);
  });

  it('corrects for the frame aspect ratio', () => {
    // Portrait 9:16. In normalized coords the line looks steeper than it is.
    const A = 9 / 16;
    const pts = { lShoulder: [0.4, 0.5], rShoulder: [0.6, 0.45], lEar: [0.5, 0.4], rEar: [0.5, 0.4], lWrist: [0.2, 0.55], rWrist: [0.2, 0.55] } as const;
    const r = handLevel(kp(pts), A)!;
    // hands lie on the extension of the shoulder line in real (aspect-corrected) space
    expect(r.level).toBeCloseTo(0, 5);
  });

  it('needs shoulders, wrists and at least one ear', () => {
    expect(handLevel(kp({ lShoulder: [0.4, 0.5], rShoulder: [0.6, 0.5], lWrist: [0.3, 0.4], rWrist: [0.3, 0.4] }), 1)).toBeNull();
    expect(handLevel(null, 1)).toBeNull();
  });
});
