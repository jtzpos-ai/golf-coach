/** Normalized image coords: x → right, y → down, both 0..1. c = confidence 0..1. */
export interface Point { x: number; y: number; c: number }

export type JointName =
  | 'nose' | 'lEar' | 'rEar'
  | 'lShoulder' | 'rShoulder' | 'lElbow' | 'rElbow' | 'lWrist' | 'rWrist'
  | 'lHip' | 'rHip' | 'lKnee' | 'rKnee' | 'lAnkle' | 'rAnkle';

export type Keypoints = Partial<Record<JointName, Point>>;

export interface PoseFrame {
  t: number; // seconds from the start of the source video
  people: Keypoints[];
}
