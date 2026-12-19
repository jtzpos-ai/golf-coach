import { MP_LANDMARKS, MP_STRIDE } from '../pose/landmarker';

/** Body connections (MediaPipe indices), face and fingers left out. */
const BONES: [number, number][] = [
  [11, 12], [11, 23], [12, 24], [23, 24], // torso
  [11, 13], [13, 15], [12, 14], [14, 16], // arms
  [23, 25], [25, 27], [24, 26], [26, 28], // legs
  [27, 31], [28, 32], [27, 29], [28, 30], // feet
];
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const MIN_VIS = 0.3;

/** Index of the frame whose timestamp is nearest to `t`. */
export function frameAt(times: Float32Array, t: number): number {
  let lo = 0, hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] < t) lo = mid + 1; else hi = mid;
  }
  if (lo > 0 && Math.abs(times[lo - 1] - t) < Math.abs(times[lo] - t)) return lo - 1;
  return lo;
}

/** Draw the golfer's skeleton for `frame` onto a canvas covering the video. */
export function drawSkeleton(ctx: CanvasRenderingContext2D, landmarks: Float32Array, frame: number, clear = true): void {
  const { width: w, height: h } = ctx.canvas;
  if (clear) ctx.clearRect(0, 0, w, h);
  const o = frame * MP_LANDMARKS * MP_STRIDE;
  const pt = (i: number) => {
    const b = o + i * MP_STRIDE;
    const vis = landmarks[b + 3];
    return Number.isNaN(landmarks[b]) || vis < MIN_VIS ? null : { x: landmarks[b] * w, y: landmarks[b + 1] * h };
  };
  const scale = Math.max(w, h) / 640;

  ctx.lineCap = 'round';
  ctx.lineWidth = 3 * scale;
  ctx.strokeStyle = 'rgba(200, 232, 107, 0.9)';
  for (const [a, b] of BONES) {
    const p = pt(a), q = pt(b);
    if (!p || !q) continue;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  for (const i of JOINTS) {
    const p = pt(i);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}
