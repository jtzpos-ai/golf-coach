/** Hand-drawn measurement lines on a swing video. Points are normalized 0..1. */

export interface Pt { x: number; y: number }

export type Shape =
  | { kind: 'line'; a: Pt; b: Pt }
  | { kind: 'angle'; a: Pt; vertex: Pt; c: Pt };

export type Tool = Shape['kind'];

/** Points needed to complete a shape. */
export const POINTS_NEEDED: Record<Tool, number> = { line: 2, angle: 3 };

export function makeShape(tool: Tool, pts: Pt[]): Shape {
  return tool === 'line' ? { kind: 'line', a: pts[0], b: pts[1] } : { kind: 'angle', a: pts[0], vertex: pts[1], c: pts[2] };
}

/** Line's angle from horizontal, 0–90°, in true proportions. */
export function lineAngle(a: Pt, b: Pt, aspect: number): number {
  const dx = Math.abs((b.x - a.x) * aspect), dy = Math.abs(b.y - a.y);
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

/** Interior angle at `vertex`, 0–180°, in true proportions. */
export function interiorAngle(a: Pt, vertex: Pt, c: Pt, aspect: number): number {
  const v1 = { x: (a.x - vertex.x) * aspect, y: a.y - vertex.y };
  const v2 = { x: (c.x - vertex.x) * aspect, y: c.y - vertex.y };
  const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

export function drawAnnotations(ctx: CanvasRenderingContext2D, shapes: Shape[], pending: Pt[], aspect: number): void {
  const { width: w, height: h } = ctx.canvas;
  const s = Math.max(w, h) / 640;
  const px = (p: Pt) => ({ x: p.x * w, y: p.y * h });
  ctx.save();
  ctx.lineWidth = 2.5 * s;
  ctx.strokeStyle = '#ff4fa3';
  ctx.fillStyle = '#ff4fa3';
  ctx.font = `600 ${15 * s}px -apple-system, sans-serif`;

  const dot = (p: Pt) => { const q = px(p); ctx.beginPath(); ctx.arc(q.x, q.y, 4.5 * s, 0, Math.PI * 2); ctx.fill(); };
  const seg = (p: Pt, q: Pt) => { const a = px(p), b = px(q); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
  const label = (p: Pt, text: string) => {
    const q = px(p);
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(q.x + 8 * s, q.y - 16 * s, tw + 10 * s, 22 * s);
    ctx.fillStyle = '#ff4fa3';
    ctx.fillText(text, q.x + 13 * s, q.y + 1 * s);
  };

  for (const sh of shapes) {
    if (sh.kind === 'line') {
      seg(sh.a, sh.b); dot(sh.a); dot(sh.b);
      label(sh.b, `${lineAngle(sh.a, sh.b, aspect).toFixed(0)}°`);
    } else {
      seg(sh.a, sh.vertex); seg(sh.vertex, sh.c); dot(sh.a); dot(sh.vertex); dot(sh.c);
      label(sh.vertex, `${interiorAngle(sh.a, sh.vertex, sh.c, aspect).toFixed(0)}°`);
    }
  }
  pending.forEach((p, i) => { dot(p); if (i > 0) seg(pending[i - 1], p); });
  ctx.restore();
}
