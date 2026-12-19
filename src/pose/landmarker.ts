import { FilesetResolver, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { JointName, Keypoints } from './types';

export type ModelSize = 'lite' | 'full';
export type RunningMode = 'IMAGE' | 'VIDEO';

/** MediaPipe Pose landmark indices for the joints we use. */
export const MP_INDEX: Record<JointName, number> = {
  nose: 0, lEar: 7, rEar: 8,
  lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
};
export const MP_LANDMARKS = 33;
/** Values stored per landmark in raw arrays: x, y, z, visibility. */
export const MP_STRIDE = 4;

const base = import.meta.env.BASE_URL;

export async function createLandmarker(size: ModelSize, mode: RunningMode, numPoses = 2): Promise<PoseLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
  const options = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: `${base}mediapipe/models/pose_landmarker_${size}.task`, delegate },
    runningMode: mode,
    numPoses,
    minPoseDetectionConfidence: 0.4,
    minPosePresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  });
  try {
    return await PoseLandmarker.createFromOptions(fileset, options('GPU'));
  } catch {
    return PoseLandmarker.createFromOptions(fileset, options('CPU'));
  }
}

export function toKeypoints(lms: NormalizedLandmark[]): Keypoints {
  const kp: Keypoints = {};
  for (const [name, i] of Object.entries(MP_INDEX) as [JointName, number][]) {
    const p = lms[i];
    if (p && p.visibility > 0.1) kp[name] = { x: p.x, y: p.y, c: p.visibility };
  }
  return kp;
}

/** Pack one person's 33 landmarks into `out` at frame `frame`. Missing → NaN. */
export function packLandmarks(lms: NormalizedLandmark[] | null, out: Float32Array, frame: number): void {
  const o = frame * MP_LANDMARKS * MP_STRIDE;
  for (let i = 0; i < MP_LANDMARKS; i++) {
    const p = lms?.[i];
    out[o + i * 4] = p ? p.x : NaN;
    out[o + i * 4 + 1] = p ? p.y : NaN;
    out[o + i * 4 + 2] = p ? p.z : NaN;
    out[o + i * 4 + 3] = p ? p.visibility : 0;
  }
}

/**
 * MediaPipe VIDEO mode rejects a frame whose timestamp isn't strictly greater
 * than the previous one. Decoded clips can start with two frames that round to
 * the same millisecond, so nudge forward when needed.
 */
export function monotonicMs(): (seconds: number) => number {
  let last = -1;
  return (seconds) => {
    last = Math.max(last + 1, Math.round(seconds * 1000));
    return last;
  };
}
