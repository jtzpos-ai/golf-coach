import type { Keypoints } from '../pose/types';
import { handHeight } from '../segment/detect';

export interface SwingPhases {
  address: number; // seconds (clip time)
  top: number;
  /**
   * When the hands actually start down. Equal to `top` without a pause; later
   * when the golfer holds the top. Optional for swings saved before it existed.
   */
  downswingStart?: number;
  impact: number;
  finish: number;
}

export interface PhaseFrame { t: number; kp: Keypoints | null }

/** Hand speed thresholds (normalized screen units per second), measured on real swings. */
const ADDRESS_STILL = 0.08;
const FINISH_STILL = 0.15;

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function handPos(kp: Keypoints): { x: number; y: number } | null {
  const w = [kp.lWrist, kp.rWrist].filter((p) => p !== undefined);
  return w.length ? { x: mean(w.map((p) => p.x)), y: mean(w.map((p) => p.y)) } : null;
}

/** Light moving-average smoothing over a numeric series, skipping nulls. */
function smooth(xs: (number | null)[], radius: number): (number | null)[] {
  return xs.map((x, i) => {
    if (x === null) return null;
    const win: number[] = [];
    for (let j = Math.max(0, i - radius); j <= Math.min(xs.length - 1, i + radius); j++) {
      if (xs[j] !== null) win.push(xs[j]!);
    }
    return mean(win);
  });
}

/**
 * Find the four key moments of a single swing from per-frame golfer keypoints.
 * Returns null when the clip doesn't contain a recognizable swing.
 *
 * - impact: the hands' lowest point right after the fast downswing
 * - top: when the hands first reach their highest plateau (end of the backswing)
 * - downswingStart: the end of that plateau, where the hands start down
 * - address: the last moment the hands were still before the takeaway
 * - finish: the moment the hands come to rest after the follow-through
 */
export function detectPhases(frames: PhaseFrame[]): SwingPhases | null {
  if (frames.length < 10) return null;
  const t = frames.map((f) => f.t);
  const fps = (frames.length - 1) / (t[t.length - 1] - t[0]);
  const r = Math.max(1, Math.round(fps / 30)); // ~1 frame at 30fps
  const h = smooth(frames.map((f) => (f.kp ? handHeight(f.kp) : null)), r);
  const pos = frames.map((f) => (f.kp ? handPos(f.kp) : null));
  const idx = (pred: (i: number) => boolean, from: number, to: number, step: 1 | -1) => {
    for (let i = from; step > 0 ? i <= to : i >= to; i += step) if (pred(i)) return i;
    return -1;
  };
  const within = (i: number, seconds: number, dir: 1 | -1) =>
    idx((j) => Math.abs(t[j] - t[i]) > seconds, i, dir > 0 ? t.length - 1 : 0, dir);

  // 1. Fastest drop in hand height over ~0.15s marks the downswing.
  const span = Math.max(1, Math.round(0.15 * fps));
  let downswing = -1, best = 0;
  for (let i = 0; i + span < h.length; i++) {
    const a = h[i], b = h[i + span];
    if (a === null || b === null) continue;
    if (b - a > best) { best = b - a; downswing = i; }
  }
  if (downswing < 0 || best < 0.5) return null;

  // 2. Impact: lowest hands (max h) within 0.4s after the downswing starts.
  const impactEnd = within(downswing, 0.4, 1);
  let impact = downswing;
  for (let i = downswing; i <= (impactEnd < 0 ? h.length - 1 : impactEnd); i++) {
    if (h[i] !== null && h[i]! > (h[impact] ?? -Infinity)) impact = i;
  }

  // 3. Top: highest hands (min h) within 1.0s before impact.
  const topStart = Math.max(0, within(impact, 1.0, -1));
  let highest = impact;
  for (let i = topStart; i < impact; i++) {
    if (h[i] !== null && h[i]! < (h[highest] ?? Infinity)) highest = i;
  }
  if (highest === impact) return null;
  // Golfers often pause at the top (one real swing held still for 0.3s), so
  // the plateau is split: top = first arrival, downswingStart = departure.
  // Thresholds are fractions of this swing's top-to-impact hand drop, which
  // rides over MediaPipe's jitter during the pause.
  const hMin = h[highest]!;
  const drop = Math.max(0.3, h[impact]! - hMin);
  let top = idx((i) => h[i] !== null && h[i]! <= hMin + 0.05 * drop, topStart, highest, 1);
  if (top < 0) top = highest;
  let downswingStart = idx((i) => h[i] !== null && h[i]! <= hMin + 0.15 * drop, impact - 1, highest, -1);
  if (downswingStart < 0) downswingStart = highest;

  // Hand speed in normalized units per second, measured over ~0.1s.
  const k = Math.max(1, Math.round(0.1 * fps));
  const speed = (i: number, j: number) => {
    const p = pos[i], q = pos[j];
    return p && q && t[i] !== t[j] ? Math.hypot(p.x - q.x, p.y - q.y) / Math.abs(t[i] - t[j]) : null;
  };

  // 4. Address: walking back from the top, the first moment the hands are
  //    still (takeaway starts above ~0.1/s; address measured 0.02–0.07/s).
  //    Must also be down at address height, since hands are still during a pause at the top.
  let addressHeight = -Infinity;
  for (let i = 0; i < top; i++) if (h[i] !== null) addressHeight = Math.max(addressHeight, h[i]!);
  const atAddress = (i: number) => h[i] !== null && h[i]! >= addressHeight - 0.15;
  let address = idx((i) => atAddress(i) && (speed(i, i - k) ?? 1) < ADDRESS_STILL, top - 1, k, -1);
  if (address < 0) address = 0;

  // 5. Finish: after the hands' highest point following impact, the first
  //    moment they come to rest (or the latest frame we have).
  const finishEnd = within(impact, 2.0, 1);
  const last = finishEnd < 0 ? h.length - 1 : finishEnd;
  let peak = impact;
  for (let i = impact; i <= last; i++) {
    if (h[i] !== null && h[i]! < (h[peak] ?? Infinity)) peak = i;
  }
  let finish = idx((i) => (speed(i + k, i) ?? 1) < FINISH_STILL, peak, Math.min(last, h.length - 1 - k), 1);
  if (finish < 0) finish = last;

  return { address: t[address], top: t[top], downswingStart: t[downswingStart], impact: t[impact], finish: t[finish] };
}
