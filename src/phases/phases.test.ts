import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Keypoints } from '../pose/types';
import { findGolferSpot, pickGolfer } from '../segment/detect';
import { handHeight } from '../segment/detect';
import { detectPhases, type PhaseFrame } from './phases';

const handH = (kp: Keypoints) => handHeight(kp)!;

/** Golfer with hands at height `h` (0 = shoulders, 1 = hips) and horizontal offset `hx`. */
function golfer(h: number, hx = 0): Keypoints {
  const sy = 0.3, hy = 0.5, x = 0.2;
  const p = (px: number, y: number) => ({ x: px, y, c: 0.9 });
  const wy = sy + h * (hy - sy);
  return {
    lShoulder: p(x, sy), rShoulder: p(x + 0.02, sy), lHip: p(x, hy), rHip: p(x + 0.02, hy),
    lWrist: p(x + 0.05 + hx, wy), rWrist: p(x + 0.05 + hx, wy),
  };
}

/**
 * Synthetic swing at 60fps: still at address until 1.0s, backswing to the top at 2.0s,
 * downswing to impact at 2.2s, up to finish at 2.8s, then still.
 */
function syntheticSwing(): PhaseFrame[] {
  const frames: PhaseFrame[] = [];
  const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k));
  for (let i = 0; i <= 4 * 60; i++) {
    const t = i / 60;
    let h: number;
    if (t < 1) h = 1.25;
    else if (t < 2) h = lerp(1.25, -0.4, (t - 1) / 1);
    else if (t < 2.2) h = lerp(-0.4, 1.3, (t - 2) / 0.2);
    else if (t < 2.8) h = lerp(1.3, -0.3, (t - 2.2) / 0.6);
    else h = -0.3;
    frames.push({ t, kp: golfer(h) });
  }
  return frames;
}

describe('detectPhases', () => {
  it('finds address, top, impact and finish in order on a synthetic swing', () => {
    const p = detectPhases(syntheticSwing())!;
    expect(p).not.toBeNull();
    expect(p.address).toBeGreaterThan(0.8);
    expect(p.address).toBeLessThanOrEqual(1.05);
    // "Arrival" is within 5% of the peak height, so slightly before the exact peak.
    expect(p.top).toBeGreaterThan(1.88);
    expect(p.top).toBeLessThanOrEqual(2.02);
    expect(p.downswingStart! - p.top).toBeLessThan(0.15); // no real pause in this swing
    expect(p.impact).toBeCloseTo(2.2, 1);
    expect(p.finish).toBeGreaterThanOrEqual(2.75);
    expect(p.finish).toBeLessThan(3.0);
  });

  it('returns null when there is no fast downswing', () => {
    const frames: PhaseFrame[] = [];
    for (let i = 0; i < 120; i++) frames.push({ t: i / 60, kp: golfer(1.2 - i / 100) });
    expect(detectPhases(frames)).toBeNull();
  });

  it('separates a pause at the top from the backswing and downswing', () => {
    // Same swing, but hands hold the top (with ±0.03 jitter) from 2.0s to 2.3s.
    const frames = syntheticSwing().map((f) => {
      const t = f.t;
      if (t < 2.0) return f;
      const shifted = t < 2.3 ? 2.0 : t - 0.3;
      const base = syntheticSwing().find((g) => Math.abs(g.t - shifted) < 1e-6)!;
      const jitter = t < 2.3 ? 0.03 * Math.sin(t * 90) : 0;
      return { t, kp: golfer(handH(base.kp!) + jitter) };
    });
    const p = detectPhases(frames)!;
    expect(p.top).toBeGreaterThan(1.88);
    expect(p.top).toBeLessThanOrEqual(2.02);
    expect(p.downswingStart!).toBeGreaterThan(2.25);
    expect(p.impact).toBeCloseTo(2.5, 1);
  });

  it('tolerates missing frames', () => {
    const frames = syntheticSwing().map((f, i) => (i % 7 === 3 ? { ...f, kp: null } : f));
    const p = detectPhases(frames)!;
    expect(p.impact).toBeCloseTo(2.2, 1);
  });
});

// ---- Real-data check on the fine scans (local only) ----

const FINE = 'test-media/fine';
const COARSE = 'test-media/IMG_7115.scan5.json';
type Raw = Record<string, [number, number, number]>;
const toKp = (raw: Raw): Keypoints =>
  Object.fromEntries(Object.entries(raw).map(([k, [x, y, c]]) => [k, { x, y, c }]));

// Fine-scan windows that contain exactly one real swing (named by coarse start time).
const REAL = ['22.0', '43.4', '105.0', '372.8', '446.6', '635.6', '852.8', '1053.4'];

describe.skipIf(!existsSync(FINE) || !existsSync(COARSE))('detectPhases on IMG_7115', () => {
  const coarse = (existsSync(COARSE) ? JSON.parse(readFileSync(COARSE, 'utf8')) : { frames: [] }).frames.map((f: { t: number; kp: Raw }) => ({ t: f.t, people: [toKp(f.kp)] }));
  const spot = findGolferSpot(coarse)!;
  const files = (existsSync(FINE) ? readdirSync(FINE) : []).filter((f) => REAL.includes(f.replace('.json', '')));

  it.each(files)('%s has plausible phase timing', (file) => {
    const raw = JSON.parse(readFileSync(`${FINE}/${file}`, 'utf8')).frames as { t: number; people: Raw[] }[];
    const frames = raw.map((f) => ({ t: f.t, kp: pickGolfer(f.people.map(toKp), spot) }));
    const p = detectPhases(frames)!;
    expect(p).not.toBeNull();
    const backswing = p.top - p.address, downswing = p.impact - p.downswingStart!, follow = p.finish - p.impact;
    console.log(file, JSON.stringify(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, +v.toFixed(2)]))),
      `tempo ${(backswing / downswing).toFixed(1)}:1 pause ${(p.downswingStart! - p.top).toFixed(2)}s`);
    expect(backswing).toBeGreaterThan(0.5);
    expect(backswing).toBeLessThan(2.0);
    expect(downswing).toBeGreaterThan(0.1);
    expect(downswing).toBeLessThan(0.6);
    expect(backswing / downswing).toBeGreaterThan(1.2);
    expect(follow).toBeGreaterThan(0.2);
    expect(follow).toBeLessThan(1.6);
  });
});
