import type { ClipPose } from '../pose/analyzeClip';
import { MP_LANDMARKS, MP_STRIDE } from '../pose/landmarker';
import type { SwingPhases } from '../phases/phases';
import { drawSkeleton, frameAt } from './skeleton';
import { keypointsAt } from '../pose/clipFrames';
import { handLevel } from '../metrics/handLevel';

export type Layer = 'skeleton' | 'hands' | 'head' | 'hips' | 'reference' | 'handLevel';

export const LAYERS: { id: Layer; label: string }[] = [
  { id: 'skeleton', label: '骨架' },
  { id: 'hands', label: '手部軌跡' },
  { id: 'head', label: '頭部軌跡' },
  { id: 'hips', label: '臀部軌跡' },
  { id: 'reference', label: '站位參考線' },
  { id: 'handLevel', label: '頂點手高' },
];

/** Trace colors per swing segment. */
export const SEGMENT_COLORS = {
  backswing: '#4fc3f7',
  downswing: '#ff8a3d',
  follow: 'rgba(200, 210, 215, 0.8)',
} as const;

const MIN_VIS = 0.3;
const IDX = { nose: [0], hands: [15, 16], hips: [23, 24], shoulders: [11, 12] };

interface P { x: number; y: number }

/** Mean of the given landmarks at `frame` in normalized coords, or null if any is missing. */
export function landmarkMean(pose: ClipPose, frame: number, indices: number[]): P | null {
  let x = 0, y = 0;
  for (const i of indices) {
    const b = (frame * MP_LANDMARKS + i) * MP_STRIDE;
    const lx = pose.landmarks[b], ly = pose.landmarks[b + 1], vis = pose.landmarks[b + 3];
    if (Number.isNaN(lx) || vis < MIN_VIS) return null;
    x += lx; y += ly;
  }
  return { x: x / indices.length, y: y / indices.length };
}

/** Draw every enabled layer for the frame nearest to `time`. */
export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  pose: ClipPose,
  phases: SwingPhases | null,
  time: number,
  layers: ReadonlySet<Layer>,
): void {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  const frame = frameAt(pose.times, time);
  const scale = Math.max(w, h) / 640;
  const px = (p: P) => ({ x: p.x * w, y: p.y * h });

  if (layers.has('reference') && phases) drawReference(ctx, pose, phases, frame, scale, px);

  const start = phases ? frameAt(pose.times, phases.address) : 0;
  const segmentOf = (t: number): keyof typeof SEGMENT_COLORS =>
    !phases || t <= phases.top ? 'backswing' : t <= phases.impact ? 'downswing' : 'follow';
  const trace = (indices: number[], width: number) => {
    ctx.lineWidth = width * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    let prev: P | null = null;
    for (let f = start; f <= frame; f++) {
      const p = landmarkMean(pose, f, indices);
      if (p && prev) {
        ctx.strokeStyle = SEGMENT_COLORS[segmentOf(pose.times[f])];
        ctx.beginPath();
        const a = px(prev), b = px(p);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      prev = p;
    }
  };
  if (layers.has('hips')) trace(IDX.hips, 3);
  if (layers.has('head')) trace(IDX.nose, 3);
  if (layers.has('hands')) trace(IDX.hands, 4);

  if (layers.has('skeleton')) drawSkeleton(ctx, pose.landmarks, frame, false);
  if (layers.has('handLevel') && phases) drawHandLevel(ctx, pose, phases, time, frame, scale);
}

/** Seconds around the top during which the hand-height band is shown. */
const HAND_LEVEL_LEAD = 0.3, HAND_LEVEL_TAIL = 0.15;

/**
 * Near the top: the tilted shoulder line, the parallel ear line, the band
 * between them (the coach's target) and the hands, green inside, red outside.
 */
function drawHandLevel(
  ctx: CanvasRenderingContext2D, pose: ClipPose, phases: SwingPhases, time: number, frame: number, scale: number,
): void {
  const end = (phases.downswingStart ?? phases.top) + HAND_LEVEL_TAIL;
  if (time < phases.top - HAND_LEVEL_LEAD || time > end) return;
  const L = handLevel(keypointsAt(pose, frame), pose.aspect);
  if (!L) return;
  const { width: w, height: h } = ctx.canvas;
  const A = pose.aspect;
  // aspect-corrected units → canvas pixels
  const px = (p: P) => ({ x: (p.x / A) * w, y: p.y * h });
  const far = 2; // long enough to cross the frame
  const at = (p: P, t: number, n = 0) => px({
    x: p.x + L.along.x * t + L.normal.x * n, y: p.y + L.along.y * t + L.normal.y * n,
  });
  const s0 = L.lShoulder;

  ctx.save();
  const band = [at(s0, -far), at(s0, far), at(s0, far, L.band), at(s0, -far, L.band)];
  ctx.fillStyle = 'rgba(80, 200, 120, 0.28)';
  ctx.beginPath(); ctx.moveTo(band[0].x, band[0].y); band.slice(1).forEach((p) => ctx.lineTo(p.x, p.y)); ctx.fill();
  const line = (n: number, color: string) => {
    const a = at(s0, -far, n), b = at(s0, far, n);
    ctx.strokeStyle = color; ctx.lineWidth = 2.5 * scale;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  };
  line(0, '#4f8ef7');
  line(L.band, '#f5a524');

  const ok = L.level >= 0 && L.level <= 1;
  const hp = px(L.hands);
  ctx.fillStyle = ok ? '#22c55e' : '#ef4444';
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * scale;
  ctx.beginPath(); ctx.arc(hp.x, hp.y, 7 * scale, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  const label = `手高 ${L.level.toFixed(2)} ${ok ? '✓' : L.level < 0 ? '太低' : '太高'}`;
  ctx.font = `700 ${15 * scale}px -apple-system, "PingFang TC", sans-serif`;
  const tw = ctx.measureText(label).width;
  const lx = Math.min(Math.max(hp.x + 12 * scale, 4), w - tw - 14 * scale), ly = Math.max(hp.y - 14 * scale, 20 * scale);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(lx - 5 * scale, ly - 15 * scale, tw + 10 * scale, 21 * scale);
  ctx.fillStyle = ok ? '#86efac' : '#fca5a5';
  ctx.fillText(label, lx, ly);
  ctx.restore();
}

/**
 * Address-position references: the spine line and a circle around the head,
 * frozen at address, plus the current spine line with the angle change (held at impact).
 */
function drawReference(
  ctx: CanvasRenderingContext2D,
  pose: ClipPose,
  phases: SwingPhases,
  frame: number,
  scale: number,
  px: (p: P) => P,
): void {
  const a = frameAt(pose.times, phases.address);
  const hipA = landmarkMean(pose, a, IDX.hips), shA = landmarkMean(pose, a, IDX.shoulders);
  const noseA = landmarkMean(pose, a, IDX.nose);
  const aspect = pose.aspect;
  // Spine line extended past the shoulders, in pixels.
  const spine = (hip: P, sh: P) => {
    const H = px(hip), S = px(sh);
    return { from: H, to: { x: H.x + (S.x - H.x) * 1.35, y: H.y + (S.y - H.y) * 1.35 } };
  };
  const tilt = (hip: P, sh: P) =>
    (Math.atan2(Math.abs((sh.x - hip.x) * aspect), hip.y - sh.y) * 180) / Math.PI;

  ctx.save();
  ctx.lineWidth = 2.5 * scale;
  ctx.setLineDash([8 * scale, 6 * scale]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  if (hipA && shA) {
    const s = spine(hipA, shA);
    ctx.beginPath(); ctx.moveTo(s.from.x, s.from.y); ctx.lineTo(s.to.x, s.to.y); ctx.stroke();
  }
  if (noseA && hipA && shA) {
    const torsoPx = Math.hypot((shA.x - hipA.x) * ctx.canvas.width, (shA.y - hipA.y) * ctx.canvas.height);
    const n = px(noseA);
    ctx.beginPath(); ctx.arc(n.x, n.y, torsoPx * 0.22, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.setLineDash([]);

  // Rising after impact is normal, so the comparison stops (and holds) at impact.
  const f = Math.min(frame, frameAt(pose.times, phases.impact));
  const hip = landmarkMean(pose, f, IDX.hips), sh = landmarkMean(pose, f, IDX.shoulders);
  if (f > a && hip && sh && hipA && shA) {
    const s = spine(hip, sh);
    ctx.strokeStyle = '#ffd54f';
    ctx.beginPath(); ctx.moveTo(s.from.x, s.from.y); ctx.lineTo(s.to.x, s.to.y); ctx.stroke();
    const delta = tilt(hip, sh) - tilt(hipA, shA);
    const label = `${delta > 0 ? '+' : ''}${delta.toFixed(0)}°`;
    ctx.font = `600 ${16 * scale}px -apple-system, sans-serif`;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    const tw = ctx.measureText(label).width;
    ctx.fillRect(s.to.x + 6 * scale, s.to.y - 14 * scale, tw + 10 * scale, 20 * scale);
    ctx.fillStyle = '#ffd54f';
    ctx.fillText(label, s.to.x + 11 * scale, s.to.y + 2 * scale);
  }
  ctx.restore();
}
