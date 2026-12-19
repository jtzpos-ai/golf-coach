import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectPhases, type PhaseFrame, type SwingPhases } from '../phases/phases';
import type { JointName, Keypoints } from '../pose/types';
import { findGolferSpot, pickGolfer } from '../segment/detect';
import { computeMetrics, type MetricContext } from './metrics';

const pt = (x: number, y: number) => ({ x, y, c: 0.9 });
const PHASES: SwingPhases = { address: 0, top: 1, impact: 1.3, finish: 2 };

/** Frames at 0/1/1.3/2s from per-phase keypoints (square video, aspect 1). */
function frames(addr: Keypoints, top: Keypoints, imp: Keypoints, fin: Keypoints = imp): PhaseFrame[] {
  return [{ t: 0, kp: addr }, { t: 1, kp: top }, { t: 1.3, kp: imp }, { t: 2, kp: fin }];
}
const ctx = (over: Partial<MetricContext> = {}): MetricContext =>
  ({ angle: 'dtl', handedness: 'right', heightCm: 175, aspect: 1, ...over });

/** DTL golfer: hips at (hx, 0.6), torso tilted `tilt` degrees toward +x, length 0.2. */
function dtl(tilt: number, hx = 0.4, noseDy = 0): Keypoints {
  const r = (tilt * Math.PI) / 180;
  const sx = hx + 0.2 * Math.sin(r), sy = 0.6 - 0.2 * Math.cos(r);
  return {
    lHip: pt(hx, 0.6), rHip: pt(hx, 0.6), lShoulder: pt(sx, sy), rShoulder: pt(sx, sy),
    nose: pt(sx + 0.03, sy - 0.05 - noseDy), lWrist: pt(hx + 0.12, 0.7), rWrist: pt(hx + 0.12, 0.7),
  };
}

describe('computeMetrics: down the line', () => {
  it('measures spine angle at address and how much it changed', () => {
    const m = computeMetrics(frames(dtl(40), dtl(40), dtl(30)), PHASES, ctx());
    expect(m.spineAngleAddress!.value).toBeCloseTo(40, 0);
    expect(m.spineAngleChange!.value).toBeCloseTo(-10, 0); // stood up 10°
  });

  it('converts hip thrust and head rise to centimetres using height', () => {
    // torso 0.2 units = 0.288 × 175 cm = 50.4 cm → 1 unit = 252 cm
    const m = computeMetrics(frames(dtl(40), dtl(40, 0.4, 0.02), dtl(40, 0.42)), PHASES, ctx());
    expect(m.hipThrustCm!.value).toBeCloseTo(0.02 * 252, 0); // toward the ball (+x)
    expect(m.headRiseTopCm!.value).toBeCloseTo(0.02 * 252, 0);
  });

  it('omits centimetre metrics when height is unknown', () => {
    const m = computeMetrics(frames(dtl(40), dtl(40), dtl(40, 0.42)), PHASES, ctx({ heightCm: null }));
    expect(m.hipThrustCm).toBeUndefined();
    expect(m.spineAngleAddress).toBeDefined();
  });

  it('flags metrics from poorly detected joints as unreliable', () => {
    const weak = (k: Keypoints): Keypoints =>
      Object.fromEntries(Object.entries(k).map(([n, p]) => [n, { ...p!, c: 0.1 }])) as Keypoints;
    const m = computeMetrics(frames(weak(dtl(40)), dtl(40), dtl(35)), PHASES, ctx());
    expect(m.spineAngleAddress!.reliable).toBe(false);
  });

  it('does not report the lead arm from behind (foreshortened)', () => {
    expect(computeMetrics(frames(dtl(40), dtl(40), dtl(40)), PHASES, ctx()).leadArmTop).toBeUndefined();
  });

  it('computes tempo from phases', () => {
    const m = computeMetrics(frames(dtl(40), dtl(40), dtl(40)), { address: 0, top: 0.9, impact: 1.2, finish: 2 }, ctx());
    expect(m.tempoRatio!.value).toBeCloseTo(3, 1);
    expect(m.topPauseSec!.value).toBe(0);
  });

  it('leaves a pause at the top out of the tempo and reports it separately', () => {
    const m = computeMetrics(frames(dtl(40), dtl(40), dtl(40)),
      { address: 0, top: 0.9, downswingStart: 1.2, impact: 1.5, finish: 2 }, ctx());
    expect(m.tempoRatio!.value).toBeCloseTo(3, 1);
    expect(m.topPauseSec!.value).toBeCloseTo(0.3, 2);
    expect(m.downswingSec!.value).toBeCloseTo(0.3, 2);
  });
});

describe('computeMetrics: face on', () => {
  /** Facing camera; shoulders/hips `w` wide centred on cx; ankles `aw` wide. */
  const face = (cx: number, sw: number, hw: number, aw = 0.25, noseX = cx): Keypoints => ({
    lShoulder: pt(cx + sw / 2, 0.35), rShoulder: pt(cx - sw / 2, 0.35),
    lHip: pt(cx + hw / 2, 0.6), rHip: pt(cx - hw / 2, 0.6),
    lAnkle: pt(cx + aw / 2, 0.9), rAnkle: pt(cx - aw / 2, 0.9), nose: pt(noseX, 0.25),
  });
  const c = ctx({ angle: 'faceOn' });

  it('estimates shoulder and hip turn and X-factor from shortening', () => {
    // cos(90°)=0 → shoulders fully turned; cos(45°)≈0.707 → hips 45°
    const m = computeMetrics(frames(face(0.5, 0.2, 0.16), face(0.5, 0.0, 0.16 * Math.SQRT1_2), face(0.5, 0.2, 0.16)), PHASES, c);
    expect(m.shoulderTurn!.value).toBeCloseTo(90, 0);
    expect(m.hipTurn!.value).toBeCloseTo(45, 0);
    expect(m.xFactor!.value).toBeCloseTo(45, 0);
  });

  it('measures a straight vs bent lead arm at the top', () => {
    const top = (bend: boolean): Keypoints => ({
      ...face(0.5, 0.2, 0.16), lShoulder: pt(0.5, 0.4), lElbow: pt(0.4, 0.4), lWrist: bend ? pt(0.4, 0.3) : pt(0.3, 0.4),
    });
    const base = face(0.5, 0.2, 0.16);
    expect(computeMetrics(frames(base, top(false), base), PHASES, c).leadArmTop!.value).toBeCloseTo(180, 0);
    expect(computeMetrics(frames(base, top(true), base), PHASES, c).leadArmTop!.value).toBeCloseTo(90, 0);
  });

  it('measures stance width relative to shoulders', () => {
    const m = computeMetrics(frames(face(0.5, 0.2, 0.16, 0.3), face(0.5, 0.2, 0.16), face(0.5, 0.2, 0.16)), PHASES, c);
    expect(m.stanceRatio!.value).toBeCloseTo(1.5, 1);
  });

  it('measures head sway away from the target and hip shift toward it (right-handed)', () => {
    // Target is image-right for a right-hander facing the camera.
    const m = computeMetrics(
      frames(face(0.5, 0.2, 0.16), face(0.5, 0.2, 0.16, 0.25, 0.48), face(0.53, 0.2, 0.16)), PHASES, c);
    expect(m.headSwayTopCm!.value).toBeGreaterThan(0); // swayed away from target
    expect(m.hipShiftCm!.value).toBeGreaterThan(0); // shifted toward target
  });
});

// ---- Real-data sanity check (local only) ----

const FINE = 'test-media/fine';
const COARSE = 'test-media/IMG_7115.scan5.json';
type Raw = Record<string, [number, number, number]>;
const toKp = (raw: Raw): Keypoints =>
  Object.fromEntries(Object.entries(raw).map(([k, [x, y, c]]) => [k as JointName, { x, y, c }]));
const REAL = ['22.0', '43.4', '105.0', '372.8', '446.6', '635.6', '852.8', '1053.4'];

describe.skipIf(!existsSync(FINE) || !existsSync(COARSE))('metrics on IMG_7115 (DTL, driver)', () => {
  const coarse = (existsSync(COARSE) ? JSON.parse(readFileSync(COARSE, 'utf8')) : { frames: [] }).frames.map((f: { t: number; kp: Raw }) => ({ t: f.t, people: [toKp(f.kp)] }));
  const spot = findGolferSpot(coarse)!;

  it.each(REAL)('%s produces values in physically plausible ranges', (name) => {
    const raw = JSON.parse(readFileSync(`${FINE}/${name}.json`, 'utf8')).frames as { t: number; people: Raw[] }[];
    const fr = raw.map((f) => ({ t: f.t, kp: pickGolfer(f.people.map(toKp), spot) }));
    const phases = detectPhases(fr)!;
    const m = computeMetrics(fr, phases, { angle: 'dtl', handedness: 'right', heightCm: 175, aspect: 1080 / 1920 });
    console.log(name, Object.entries(m).map(([k, v]) => `${k}=${v!.value}${v!.reliable ? '' : '?'}`).join(' '));
    expect(m.spineAngleAddress!.value).toBeGreaterThan(15);
    expect(m.spineAngleAddress!.value).toBeLessThan(60);
    expect(Math.abs(m.spineAngleChange!.value)).toBeLessThan(35);
    expect(Math.abs(m.hipThrustCm!.value)).toBeLessThan(40);
    expect(Math.abs(m.headRiseTopCm!.value)).toBeLessThan(30);
    expect(m.topPauseSec!.value).toBeGreaterThanOrEqual(0);
    expect(m.topPauseSec!.value).toBeLessThan(0.8);
  });
});
