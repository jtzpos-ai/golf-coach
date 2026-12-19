import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Keypoints, PoseFrame } from '../pose/types';
import { candidateWindows, findGolferSpot, findSwings, handHeight } from './detect';

/** A person at hip x=`x`, hands at `h` (0 = shoulders, 1 = hips). */
function person(h: number, x = 0.15): Keypoints {
  const sy = 0.3, hy = 0.5;
  const wy = sy + h * (hy - sy);
  const p = (px: number, y: number) => ({ x: px, y, c: 0.9 });
  return {
    lShoulder: p(x, sy), rShoulder: p(x + 0.02, sy),
    lHip: p(x, hy), rHip: p(x + 0.02, hy),
    lWrist: p(x + 0.05, wy), rWrist: p(x + 0.05, wy),
  };
}

/** Build frames at `fps` from a hand-height function of time. */
function track(seconds: number, fps: number, h: (t: number) => number, extra?: (t: number) => Keypoints[]): PoseFrame[] {
  const frames: PoseFrame[] = [];
  for (let i = 0; i <= seconds * fps; i++) {
    const t = i / fps;
    frames.push({ t, people: [person(h(t)), ...(extra?.(t) ?? [])] });
  }
  return frames;
}

/** Address at 1.2, top reached at `top`, held for `hold`, downswing of `down` seconds, finish. */
function swing(top: number, down: number, hold = 0) {
  return (t: number) => {
    if (t < top - 1) return 1.2;
    if (t < top) return 1.2 - 1.5 * (t - (top - 1)); // backswing up to -0.3
    if (t < top + hold) return -0.3;
    const d = t - top - hold;
    if (d < down) return -0.3 + 1.6 * (d / down); // down to 1.3
    if (d < down + 0.3) return 1.3 - 5 * (d - down);
    return -0.2; // finish
  };
}

describe('handHeight', () => {
  it('is 0 at shoulders, 1 at hips, negative above', () => {
    expect(handHeight(person(0))).toBeCloseTo(0);
    expect(handHeight(person(1))).toBeCloseTo(1);
    expect(handHeight(person(-0.3))!).toBeLessThan(0);
  });
});

describe('findSwings', () => {
  const spot = { x: 0.16, y: 0.5 };

  it('detects a normal swing', () => {
    const s = findSwings(track(6, 30, swing(3, 0.2)), spot, 6);
    expect(s).toHaveLength(1);
    expect(s[0].top).toBeCloseTo(3, 1);
    expect(s[0].start).toBeCloseTo(1, 1);
  });

  it('ignores a slow-motion drill', () => {
    // Real drills measured ~0.47s from shoulder to hip height (0.8s top-to-bottom here).
    expect(findSwings(track(6, 30, swing(3, 0.8)), spot, 6)).toHaveLength(0);
  });

  it('ignores holding the top position', () => {
    expect(findSwings(track(8, 30, (t) => (t < 2 ? 1.2 : -0.3)), spot, 8)).toHaveLength(0);
  });

  it('detects a swing made after holding the top position', () => {
    const s = findSwings(track(9, 30, swing(3, 0.2, 3)), spot, 9);
    expect(s).toHaveLength(1);
    expect(s[0].top).toBeCloseTo(6, 1);
  });

  it('ignores someone else swinging away from the hitting spot', () => {
    const frames = track(6, 30, () => 1.2, (t) => [person(swing(3, 0.2)(t), 0.6)]);
    expect(findSwings(frames, spot, 6)).toHaveLength(0);
  });
});

describe('candidateWindows', () => {
  it('merges nearby hands-up moments into one window', () => {
    const coarse = track(10, 5, (t) => (t > 3 && t < 4) || (t > 5 && t < 5.5) ? -0.2 : 1.2);
    const w = candidateWindows(coarse, { x: 0.16, y: 0.5 }, 10);
    expect(w).toHaveLength(1);
    expect(w[0].start).toBeLessThan(3.2);
    expect(w[0].end).toBeGreaterThan(5.4);
  });
});

// ---- Real-data check (local only; test-media/ is not in git) ----

const MEDIA = 'test-media';
const COARSE = `${MEDIA}/IMG_7115.scan5.json`;
const FINE = `${MEDIA}/fine`;
const hasMedia = existsSync(COARSE) && existsSync(FINE);

type Raw = Record<string, [number, number, number]>;
const toKp = (raw: Raw): Keypoints =>
  Object.fromEntries(Object.entries(raw).map(([k, [x, y, c]]) => [k, { x, y, c }]));

function loadCoarse(): PoseFrame[] {
  const d = (existsSync(COARSE) ? JSON.parse(readFileSync(COARSE, 'utf8')) : { frames: [] }) as { frames: { t: number; kp: Raw }[] };
  return d.frames.map((f) => ({ t: f.t, people: [toKp(f.kp)] }));
}
function loadFine(file: string): PoseFrame[] {
  const d = JSON.parse(readFileSync(`${FINE}/${file}`, 'utf8')) as { frames: { t: number; people: Raw[] }[] };
  return d.frames.map((f) => ({ t: f.t, people: f.people.map(toKp) }));
}

/** Hand-verified from the video: 41 real swings (approximate top-of-backswing seconds). */
const TRUE_SWINGS = [
  22, 43, 62, 83, 105, 123, 145, 163, 188, 373, 394, 418, 447, 463, 476, 491, 513, 525, 541, 555,
  608, 622, 636, 650, 686, 725, 742, 761, 778, 798, 853, 877, 893, 918, 934, 952, 971, 1001, 1016, 1028, 1053,
];

describe.skipIf(!hasMedia)('IMG_7115 (17-min driver session)', () => {
  const DURATION = 1060.75;

  it('finds exactly the 41 real swings in the fine-scanned windows', () => {
    const coarse = loadCoarse();
    const spot = findGolferSpot(coarse)!;
    const found: number[] = [];
    for (const f of (existsSync(FINE) ? readdirSync(FINE) : [])) {
      for (const s of findSwings(loadFine(f), spot, DURATION)) {
        if (!found.some((t) => Math.abs(t - s.top) < 1.5)) found.push(s.top);
      }
    }
    found.sort((a, b) => a - b);
    expect(found).toHaveLength(TRUE_SWINGS.length);
    found.forEach((t, i) => expect(Math.abs(t - TRUE_SWINGS[i])).toBeLessThan(1.5));
  });

  it('coarse windows cover every real swing', () => {
    const coarse = loadCoarse();
    const w = candidateWindows(coarse, findGolferSpot(coarse)!, DURATION);
    for (const t of TRUE_SWINGS) {
      expect(w.some((x) => x.start <= t && t + 0.5 <= x.end), `swing at ${t}s`).toBe(true);
    }
    const covered = w.reduce((s, x) => s + x.end - x.start, 0);
    console.log(`windows=${w.length}, fine-scan seconds=${covered.toFixed(0)} of ${DURATION.toFixed(0)}`);
  });
});
