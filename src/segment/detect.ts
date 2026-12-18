import type { JointName, Keypoints, PoseFrame } from '../pose/types';

/**
 * Swing detection for long practice videos.
 *
 * Tuned on a 17-minute down-the-line driver session (41 real swings) that also
 * contained: holding the top position as a drill, slow-motion swing drills
 * (~0.5s downswing), a coach moving the golfer's arms, and a second person
 * walking through the frame with a club.
 */

export interface Spot { x: number; y: number }

export interface Window { start: number; end: number }

export interface DetectedSwing {
  top: number;    // last moment hands were at/above shoulder height before the downswing
  impact: number; // first moment hands reached hip height
  start: number;  // clip start (seconds in source)
  end: number;    // clip end
}

export const DEFAULTS = {
  /** A golfer further than this (normalized) from the hitting spot is someone else. */
  maxSpotDistance: 0.15,
  /** Hand height ≤ this counts as "at/above shoulders" (0 = shoulder line, 1 = hip line). */
  topLevel: 0,
  /** Hand height ≥ this counts as "down at the hips" (impact zone). */
  hipLevel: 0.9,
  /** Real downswings measured 0.10–0.23s; slow drills ~0.47s+. */
  maxDownswing: 0.35,
  /** Fine-scan window around each coarse "hands up" moment. */
  windowBefore: 1.5,
  windowAfter: 2.0,
  /** Saved clip around the swing. */
  clipBeforeTop: 2.0,
  clipAfterImpact: 1.5,
  /** Two detections closer than this are the same swing. */
  minSwingGap: 1.5,
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function avgY(kp: Keypoints, names: JointName[]): number | null {
  const ys = names.flatMap((n) => (kp[n] ? [kp[n]!.y] : []));
  return ys.length ? mean(ys) : null;
}

export function hipCenter(kp: Keypoints): Spot | null {
  const hips = [kp.lHip, kp.rHip].filter((p) => p !== undefined);
  if (!hips.length) return null;
  return { x: mean(hips.map((p) => p.x)), y: mean(hips.map((p) => p.y)) };
}

/**
 * Hand height relative to the torso: 0 at the shoulder line, 1 at the hip line,
 * negative above the shoulders. Independent of distance to the camera.
 */
export function handHeight(kp: Keypoints): number | null {
  const wrist = avgY(kp, ['lWrist', 'rWrist']);
  const shoulder = avgY(kp, ['lShoulder', 'rShoulder']);
  const hip = avgY(kp, ['lHip', 'rHip']);
  if (wrist === null || shoulder === null || hip === null) return null;
  const torso = hip - shoulder;
  if (torso <= 0.01) return null;
  return (wrist - shoulder) / torso;
}

/** Where the golfer stands: median hip position of the most prominent person per frame. */
export function findGolferSpot(frames: PoseFrame[]): Spot | null {
  const centers: Spot[] = [];
  for (const f of frames) {
    let best: { spot: Spot; score: number } | null = null;
    for (const kp of f.people) {
      const spot = hipCenter(kp);
      if (!spot) continue;
      const score = Object.values(kp).reduce((s, p) => s + (p?.c ?? 0), 0);
      if (!best || score > best.score) best = { spot, score };
    }
    if (best) centers.push(best.spot);
  }
  if (!centers.length) return null;
  return { x: median(centers.map((c) => c.x)), y: median(centers.map((c) => c.y)) };
}

export function pickGolfer(people: Keypoints[], spot: Spot, maxDist = DEFAULTS.maxSpotDistance): Keypoints | null {
  let best: Keypoints | null = null;
  let bestDist = maxDist;
  for (const kp of people) {
    const c = hipCenter(kp);
    if (!c) continue;
    const d = Math.hypot(c.x - spot.x, c.y - spot.y);
    if (d < bestDist) { bestDist = d; best = kp; }
  }
  return best;
}

/** Golfer's hand-height time series (frames without a usable golfer are dropped). */
export function handSeries(frames: PoseFrame[], spot: Spot): { t: number; h: number }[] {
  const out: { t: number; h: number }[] = [];
  for (const f of frames) {
    const g = pickGolfer(f.people, spot);
    const h = g && handHeight(g);
    if (h !== null && h !== undefined) out.push({ t: f.t, h });
  }
  return out;
}

/** Coarse pass: windows worth scanning at full frame rate. */
export function candidateWindows(coarse: PoseFrame[], spot: Spot, duration: number, o = DEFAULTS): Window[] {
  const windows: Window[] = [];
  for (const { t, h } of handSeries(coarse, spot)) {
    if (h > o.topLevel) continue;
    const start = Math.max(0, t - o.windowBefore);
    const end = Math.min(duration, t + o.windowAfter);
    const last = windows[windows.length - 1];
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else windows.push({ start, end });
  }
  return windows;
}

/** Fine pass: a swing is a fast drop of the hands from shoulder to hip height. */
export function findSwings(fine: PoseFrame[], spot: Spot, duration: number, o = DEFAULTS): DetectedSwing[] {
  const s = handSeries(fine, spot);
  const swings: DetectedSwing[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i].h > o.topLevel) continue;
    // Only consider the last "up" sample before hands start dropping.
    if (i + 1 < s.length && s[i + 1].h <= o.topLevel) continue;
    for (let j = i + 1; j < s.length && s[j].t - s[i].t <= o.maxDownswing; j++) {
      if (s[j].h < o.hipLevel) continue;
      const top = s[i].t;
      const impact = s[j].t;
      const prev = swings[swings.length - 1];
      if (!prev || top - prev.impact >= o.minSwingGap) {
        swings.push({
          top, impact,
          start: Math.max(0, top - o.clipBeforeTop),
          end: Math.min(duration, impact + o.clipAfterImpact),
        });
      }
      break;
    }
  }
  return swings;
}
