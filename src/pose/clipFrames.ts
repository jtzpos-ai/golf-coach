import type { PhaseFrame } from '../phases/phases';
import type { ClipPose } from './analyzeClip';
import { MP_INDEX, MP_LANDMARKS, MP_STRIDE } from './landmarker';
import type { JointName, Keypoints } from './types';

/** Golfer keypoints for every frame of an analyzed clip. */
export function clipFrames(pose: ClipPose): PhaseFrame[] {
  const out: PhaseFrame[] = [];
  for (let f = 0; f < pose.times.length; f++) out.push({ t: pose.times[f], kp: keypointsAt(pose, f) });
  return out;
}

/** Golfer keypoints at one frame, or null if nobody was found. */
export function keypointsAt(pose: ClipPose, f: number): Keypoints | null {
  const o = f * MP_LANDMARKS * MP_STRIDE;
  const kp: Keypoints = {};
  for (const [name, i] of Object.entries(MP_INDEX) as [JointName, number][]) {
    const b = o + i * MP_STRIDE;
    const vis = pose.landmarks[b + 3];
    if (!Number.isNaN(pose.landmarks[b]) && vis > 0.1) kp[name] = { x: pose.landmarks[b], y: pose.landmarks[b + 1], c: vis };
  }
  return Object.keys(kp).length ? kp : null;
}
