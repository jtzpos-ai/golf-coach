import type { PhaseFrame, SwingPhases } from '../phases/phases';
import type { JointName, Keypoints } from '../pose/types';
import type { CameraAngle, Handedness } from '../storage/types';

export type MetricId =
  // common
  | 'tempoRatio' | 'backswingSec' | 'topPauseSec' | 'downswingSec' | 'sequenceOk'
  // down the line
  | 'spineAngleAddress' | 'spineAngleChange' | 'hipThrustCm' | 'headRiseTopCm' | 'headRiseImpactCm'
  | 'handPathCm' | 'rightKneeStraighten'
  // face on
  | 'headSwayTopCm' | 'headSwayImpactCm' | 'hipShiftCm' | 'stanceRatio'
  | 'shoulderTurn' | 'hipTurn' | 'xFactor' | 'leadArmTop';

export interface MetricValue {
  value: number;
  /** False when the joints involved were poorly detected; show as "不可靠". */
  reliable: boolean;
}

export type Metrics = Partial<Record<MetricId, MetricValue>>;

export interface MetricContext {
  angle: CameraAngle;
  handedness: Handedness;
  heightCm: number | null;
  /** Display width / height of the analyzed video. */
  aspect: number;
}

export interface KinematicSequence {
  /** Seconds relative to impact (negative = before) of each segment's peak speed. */
  peaks: { pelvis: number; torso: number; arms: number; hands: number };
  /** Speed curves for charting, sampled at frame times between top and finish. */
  curves: { t: number[]; pelvis: number[]; torso: number[]; arms: number[]; hands: number[] };
}

const MIN_CONF = 0.3;
/** Shoulder-midpoint to hip-midpoint distance as a fraction of standing height. */
const TORSO_FRACTION = 0.288;

interface P { x: number; y: number }

// ---------- geometry helpers ----------

function frameIndexAt(frames: PhaseFrame[], t: number): number {
  let best = 0;
  for (let i = 1; i < frames.length; i++) {
    if (Math.abs(frames[i].t - t) < Math.abs(frames[best].t - t)) best = i;
  }
  return best;
}

/** Joint in aspect-corrected units (frame height = 1). */
function joint(kp: Keypoints | null, name: JointName, aspect: number): (P & { c: number }) | null {
  const p = kp?.[name];
  return p ? { x: p.x * aspect, y: p.y, c: p.c } : null;
}

function mid(kp: Keypoints | null, a: JointName, b: JointName, aspect: number): (P & { c: number }) | null {
  const p = joint(kp, a, aspect), q = joint(kp, b, aspect);
  if (!p || !q) return p ?? q;
  return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, c: Math.min(p.c, q.c) };
}

/** Angle in degrees between vector a→b and straight up. */
function tiltFromVertical(a: P, b: P): number {
  return (Math.atan2(Math.abs(b.x - a.x), a.y - b.y) * 180) / Math.PI;
}

/** Interior angle at b in degrees for a–b–c. */
function jointAngle(a: P, b: P, c: P): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
  const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y));
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

// ---------- main ----------

export function computeMetrics(frames: PhaseFrame[], phases: SwingPhases, ctx: MetricContext): Metrics {
  const A = ctx.aspect;
  const at = (t: number) => frames[frameIndexAt(frames, t)].kp;
  const kAddr = at(phases.address), kTop = at(phases.top), kImp = at(phases.impact);
  const m: Metrics = {};
  const put = (id: MetricId, value: number | null, conf: number) => {
    if (value === null || !Number.isFinite(value)) return;
    m[id] = { value: round(value, id.endsWith('Sec') ? 2 : 1), reliable: conf >= MIN_CONF };
  };

  // Common: tempo
  // Tempo excludes any pause at the top: backswing ends on arrival, the
  // downswing starts when the hands actually leave.
  const downStart = phases.downswingStart ?? phases.top;
  const back = phases.top - phases.address, down = phases.impact - downStart;
  put('backswingSec', back, 1);
  put('topPauseSec', downStart - phases.top, 1);
  put('downswingSec', down, 1);
  if (down > 0) put('tempoRatio', back / down, 1);
  const seq = kinematicSequence(frames, phases, A);
  if (seq) {
    const { pelvis, torso, arms, hands } = seq.peaks;
    // Always unreliable for now: on real 30fps scans the wrists blur at peak
    // speed and 2D pelvis motion is tiny, so peak order was noise. Revisit with
    // 60fps clips before presenting this as a verdict.
    put('sequenceOk', pelvis <= torso && torso <= arms && arms <= hands ? 1 : 0, 0);
  }

  // Scale: centimetres per aspect-corrected unit, from torso length at address.
  const sA = mid(kAddr, 'lShoulder', 'rShoulder', A), hA = mid(kAddr, 'lHip', 'rHip', A);
  const cm = ctx.heightCm && sA && hA ? (TORSO_FRACTION * ctx.heightCm) / dist(sA, hA) : null;
  const toCm = (units: number) => (cm === null ? null : units * cm);

  const noseA = joint(kAddr, 'nose', A), noseT = joint(kTop, 'nose', A), noseI = joint(kImp, 'nose', A);

  if (ctx.angle === 'dtl') {
    const sI = mid(kImp, 'lShoulder', 'rShoulder', A), hI = mid(kImp, 'lHip', 'rHip', A);
    if (sA && hA) put('spineAngleAddress', tiltFromVertical(hA, sA), Math.min(sA.c, hA.c));
    if (sA && hA && sI && hI) {
      // Negative = the golfer stood up (lost spine angle) through impact.
      put('spineAngleChange', tiltFromVertical(hI, sI) - tiltFromVertical(hA, sA), Math.min(sA.c, hA.c, sI.c, hI.c));
    }
    // Ball side: hands hang in front of the body at address.
    const handsA = mid(kAddr, 'lWrist', 'rWrist', A);
    const ballDir = handsA && hA ? Math.sign(handsA.x - hA.x) || 1 : 1;
    if (hA && hI) put('hipThrustCm', toCm((hI.x - hA.x) * ballDir), Math.min(hA.c, hI.c));
    // Positive = head moved up.
    if (noseA && noseT) put('headRiseTopCm', toCm(noseA.y - noseT.y), Math.min(noseA.c, noseT.c));
    if (noseA && noseI) put('headRiseImpactCm', toCm(noseA.y - noseI.y), Math.min(noseA.c, noseI.c));
    const path = handPathOffset(frames, phases, A, ballDir);
    if (path) put('handPathCm', toCm(path.offset), path.conf);
    const knee = (k: Keypoints | null) => {
      const hip = joint(k, 'rHip', A), kn = joint(k, 'rKnee', A), an = joint(k, 'rAnkle', A);
      return hip && kn && an ? { v: jointAngle(hip, kn, an), c: Math.min(hip.c, kn.c, an.c) } : null;
    };
    const kneeA = knee(kAddr), kneeT = knee(kTop);
    // Positive = right knee straightened during the backswing.
    if (kneeA && kneeT) put('rightKneeStraighten', kneeT.v - kneeA.v, Math.min(kneeA.c, kneeT.c));
  } else {
    // Face on: for a right-hander facing the camera, the target is image-right.
    const targetDir = ctx.handedness === 'right' ? 1 : -1;
    if (noseA && noseT) put('headSwayTopCm', toCm((noseT.x - noseA.x) * -targetDir), Math.min(noseA.c, noseT.c));
    if (noseA && noseI) put('headSwayImpactCm', toCm((noseI.x - noseA.x) * -targetDir), Math.min(noseA.c, noseI.c));
    const hI = mid(kImp, 'lHip', 'rHip', A);
    if (hA && hI) put('hipShiftCm', toCm((hI.x - hA.x) * targetDir), Math.min(hA.c, hI.c));
    const width = (k: Keypoints | null, a: JointName, b: JointName) => {
      const p = joint(k, a, A), q = joint(k, b, A);
      return p && q ? { v: Math.abs(p.x - q.x), c: Math.min(p.c, q.c) } : null;
    };
    const ankles = width(kAddr, 'lAnkle', 'rAnkle'), shoulders = width(kAddr, 'lShoulder', 'rShoulder');
    if (ankles && shoulders && shoulders.v > 0) put('stanceRatio', ankles.v / shoulders.v, Math.min(ankles.c, shoulders.c));
    // Rotation estimated from how much the shoulder/hip line shortens on screen.
    const turn = (a: JointName, b: JointName) => {
      const w0 = width(kAddr, a, b), w1 = width(kTop, a, b);
      return w0 && w1 && w0.v > 0
        ? { v: (Math.acos(Math.min(1, w1.v / w0.v)) * 180) / Math.PI, c: Math.min(w0.c, w1.c) }
        : null;
    };
    const sh = turn('lShoulder', 'rShoulder'), hp = turn('lHip', 'rHip');
    if (sh) put('shoulderTurn', sh.v, sh.c);
    if (hp) put('hipTurn', hp.v, hp.c);
    if (sh && hp) put('xFactor', sh.v - hp.v, Math.min(sh.c, hp.c));
    // Lead arm only face-on: from behind, the arm at the top points toward or
    // away from the camera, so its 2D angle doesn't reflect the real bend.
    const lead = ctx.handedness === 'right' ? (['lShoulder', 'lElbow', 'lWrist'] as const) : (['rShoulder', 'rElbow', 'rWrist'] as const);
    const [s, e, w] = lead.map((n) => joint(kTop, n, A));
    if (s && e && w) put('leadArmTop', jointAngle(s, e, w), Math.min(s.c, e.c, w.c));
  }
  return m;
}

/**
 * Down the line: how far outside (+, toward the ball) or inside (−) the hands
 * come down compared with how they went back, measured at mid-torso height.
 */
export function handPathOffset(frames: PhaseFrame[], phases: SwingPhases, A: number, ballDir: number): { offset: number; conf: number } | null {
  const level = (k: Keypoints | null) => {
    const s = mid(k, 'lShoulder', 'rShoulder', A), h = mid(k, 'lHip', 'rHip', A);
    return s && h ? (s.y + h.y) / 2 : null;
  };
  const cross = (from: number, to: number) => {
    const i0 = frameIndexAt(frames, from), i1 = frameIndexAt(frames, to);
    const lvl = level(frames[i0].kp);
    if (lvl === null) return null;
    for (let i = i0 + 1; i <= i1; i++) {
      const a = mid(frames[i - 1].kp, 'lWrist', 'rWrist', A), b = mid(frames[i].kp, 'lWrist', 'rWrist', A);
      if (!a || !b) continue;
      if ((a.y - lvl) * (b.y - lvl) <= 0 && a.y !== b.y) {
        const k = (lvl - a.y) / (b.y - a.y);
        return { x: a.x + k * (b.x - a.x), c: Math.min(a.c, b.c) };
      }
    }
    return null;
  };
  const up = cross(phases.address, phases.top), downX = cross(phases.top, phases.impact);
  return up && downX ? { offset: (downX.x - up.x) * ballDir, conf: Math.min(up.c, downX.c) } : null;
}

/** Peak-speed timing of pelvis → torso → arms → hands during the downswing (2D estimate). */
export function kinematicSequence(frames: PhaseFrame[], phases: SwingPhases, A: number): KinematicSequence | null {
  const i0 = frameIndexAt(frames, phases.top), i1 = frameIndexAt(frames, Math.min(phases.finish, phases.impact + 0.3));
  if (i1 - i0 < 4) return null;
  const parts: Record<keyof KinematicSequence['peaks'], [JointName, JointName]> = {
    pelvis: ['lHip', 'rHip'], torso: ['lShoulder', 'rShoulder'], arms: ['lElbow', 'rElbow'], hands: ['lWrist', 'rWrist'],
  };
  const curves: KinematicSequence['curves'] = { t: [], pelvis: [], torso: [], arms: [], hands: [] };
  for (let i = i0 + 1; i <= i1; i++) {
    const dt = frames[i].t - frames[i - 1].t;
    curves.t.push(frames[i].t - phases.impact);
    for (const [name, [a, b]] of Object.entries(parts) as [keyof typeof parts, [JointName, JointName]][]) {
      const p = mid(frames[i - 1].kp, a, b, A), q = mid(frames[i].kp, a, b, A);
      curves[name].push(p && q && dt > 0 ? dist(p, q) / dt : 0);
    }
  }
  // Light smoothing before peak picking; raw 2D speeds are jittery.
  const sm = (xs: number[]) => xs.map((_, i) => {
    const w = xs.slice(Math.max(0, i - 1), i + 2);
    return w.reduce((a, b) => a + b, 0) / w.length;
  });
  const peakT = (xs: number[]) => {
    const s = sm(xs);
    return curves.t[s.indexOf(Math.max(...s))];
  };
  return {
    peaks: { pelvis: peakT(curves.pelvis), torso: peakT(curves.torso), arms: peakT(curves.arms), hands: peakT(curves.hands) },
    curves,
  };
}
