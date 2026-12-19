import type { Keypoints } from '../pose/types';

/**
 * Where the hands are at the top, measured across the TILTED shoulder line
 * (the coach's "between shoulder and ear"): 0 = on the line through both
 * shoulders, 1 = on the parallel line through the ears, negative = below the
 * shoulder line. Works in aspect-corrected units so the tilt is real.
 */
export interface HandLevel {
  level: number;
  conf: number;
  /** Geometry for drawing, in aspect-corrected units (frame height = 1). */
  lShoulder: Pt; rShoulder: Pt; ear: Pt; hands: Pt;
  /** Unit vector along the shoulder line, and the normal pointing toward the ears. */
  along: Pt; normal: Pt;
  /** Distance from the shoulder line to the ear line. */
  band: number;
}

export interface Pt { x: number; y: number }

/** Below this the ear line sits on the shoulder line and the ratio is meaningless. */
const MIN_BAND = 0.008;

export function handLevel(kp: Keypoints | null, aspect: number): HandLevel | null {
  const g = (n: keyof Keypoints) => {
    const p = kp?.[n];
    return p ? { x: p.x * aspect, y: p.y, c: p.c } : null;
  };
  const ls = g('lShoulder'), rs = g('rShoulder'), le = g('lEar'), re = g('rEar'), lw = g('lWrist'), rw = g('rWrist');
  if (!ls || !rs || !lw || !rw || (!le && !re)) return null;
  const ears = [le, re].filter((p) => p !== null);
  const ear = { x: ears.reduce((a, p) => a + p.x, 0) / ears.length, y: ears.reduce((a, p) => a + p.y, 0) / ears.length };
  const hands = { x: (lw.x + rw.x) / 2, y: (lw.y + rw.y) / 2 };

  const dx = rs.x - ls.x, dy = rs.y - ls.y, len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;
  const along = { x: dx / len, y: dy / len };
  let normal = { x: -along.y, y: along.x };
  const d = (p: Pt) => (p.x - ls.x) * normal.x + (p.y - ls.y) * normal.y;
  // Point the normal toward the ears.
  if (d(ear) < 0) normal = { x: -normal.x, y: -normal.y };
  const band = Math.abs(d(ear));
  if (band < MIN_BAND) return null;
  return {
    level: d(hands) / band,
    conf: Math.min(ls.c, rs.c, lw.c, rw.c, ...ears.map((p) => p.c)),
    lShoulder: ls, rShoulder: rs, ear, hands, along, normal, band,
  };
}
