import type { ClipPose } from '../pose/analyzeClip';
import { MP_LANDMARKS, MP_STRIDE } from '../pose/landmarker';
import type { SwingPhases } from '../phases/phases';
import { drawSkeleton, frameAt } from './skeleton';

export type Layer = 'skeleton' | 'hands' | 'head' | 'hips' | 'reference';

export const LAYERS: { id: Layer; label: string }[] = [
  { id: 'skeleton', label: '骨架' },
  { id: 'hands', label: '手部軌跡' },
  { id: 'head', label: '頭部軌跡' },
  { id: 'hips', label: '臀部軌跡' },
  { id: 'reference', label: '站位參考線' },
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
