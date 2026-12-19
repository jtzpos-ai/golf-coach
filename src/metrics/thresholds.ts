import type { CameraAngle } from '../storage/types';
import type { MetricId } from './metrics';

/**
 * Beginner-friendly limits: a session whose median falls past a limit counts
 * as having that problem. These are starting estimates from common coaching
 * guidance, deliberately loose for a beginner. Tune them against real data.
 */
export interface Bound {
  side: 'low' | 'high';
  limit: number;
  /** The problem in plain words. */
  name: string;
}

export interface Threshold {
  metric: MetricId;
  angles: CameraAngle[];
  bounds: Bound[];
  /** A good-player range; first time a session's median lands in it is a milestone. */
  ideal?: { min: number; max: number; text: string };
}

const BOTH: CameraAngle[] = ['dtl', 'faceOn'];

export const THRESHOLDS: Threshold[] = [
  {
    metric: 'tempoRatio', angles: BOTH,
    bounds: [{ side: 'low', limit: 2.2, name: '上桿太急' }, { side: 'high', limit: 4.0, name: '上桿太慢、下桿太急' }],
    ideal: { min: 2.7, max: 3.3, text: '節奏第一次達到約 3:1' },
  },
  { metric: 'topPauseSec', angles: BOTH, bounds: [{ side: 'high', limit: 0.25, name: '頂點停頓太久' }] },
  {
    // Coach (Junho): hands at the top between the shoulder and the ear.
    metric: 'topHandLevel', angles: BOTH,
    bounds: [{ side: 'low', limit: 0, name: '上桿手不夠高' }, { side: 'high', limit: 1, name: '上桿手太高' }],
    ideal: { min: 0.3, max: 0.7, text: '上桿手高第一次穩定在肩膀和耳朵中間' },
  },

  {
    metric: 'spineAngleAddress', angles: ['dtl'],
    bounds: [{ side: 'low', limit: 20, name: '站位上身太直' }, { side: 'high', limit: 50, name: '站位彎腰太多' }],
  },
  {
    metric: 'spineAngleChange', angles: ['dtl'],
    bounds: [{ side: 'low', limit: -5, name: '下桿時身體站起來（提早伸展）' }],
    ideal: { min: -3, max: 3, text: '擊球時第一次保持住脊椎前傾' },
  },
  { metric: 'hipThrustCm', angles: ['dtl'], bounds: [{ side: 'high', limit: 6, name: '下桿時臀部往球衝' }] },
  {
    metric: 'headRiseTopCm', angles: ['dtl'],
    bounds: [{ side: 'high', limit: 4, name: '上桿時身體抬高' }, { side: 'low', limit: -5, name: '上桿時身體下沉' }],
  },
  {
    metric: 'headRiseImpactCm', angles: ['dtl'],
    bounds: [{ side: 'high', limit: 4, name: '擊球時頭抬起來' }, { side: 'low', limit: -5, name: '擊球時身體下沉' }],
  },
  { metric: 'handPathCm', angles: ['dtl'], bounds: [{ side: 'high', limit: 8, name: '下桿由外往內（削球）' }] },
  { metric: 'rightKneeStraighten', angles: ['dtl'], bounds: [{ side: 'high', limit: 10, name: '上桿時右膝打直' }] },

  { metric: 'headSwayTopCm', angles: ['faceOn'], bounds: [{ side: 'high', limit: 8, name: '上桿時頭往右晃太多' }] },
  {
    metric: 'headSwayImpactCm', angles: ['faceOn'],
    bounds: [{ side: 'high', limit: 8, name: '擊球時頭偏右太多' }, { side: 'low', limit: -6, name: '擊球時頭往目標衝' }],
  },
  { metric: 'hipShiftCm', angles: ['faceOn'], bounds: [{ side: 'low', limit: 0, name: '重心沒有轉到左腳' }] },
  {
    metric: 'stanceRatio', angles: ['faceOn'],
    bounds: [{ side: 'low', limit: 0.8, name: '站距太窄' }, { side: 'high', limit: 1.6, name: '站距太寬' }],
  },
  { metric: 'shoulderTurn', angles: ['faceOn'], bounds: [{ side: 'low', limit: 60, name: '肩膀轉動不足' }] },
  { metric: 'leadArmTop', angles: ['faceOn'], bounds: [{ side: 'low', limit: 150, name: '頂點左手臂彎曲' }] },
];

/** Stable identifier of one trackable problem. */
export type IssueKey = `${CameraAngle}:${MetricId}:${'low' | 'high'}`;

export function issueKey(angle: CameraAngle, metric: MetricId, side: Bound['side']): IssueKey {
  return `${angle}:${metric}:${side}`;
}

/** Every problem that can be tracked for an angle (for pinning coach notes). */
export function problemsFor(angle: CameraAngle): { key: IssueKey; metric: MetricId; bound: Bound }[] {
  return THRESHOLDS.filter((t) => t.angles.includes(angle))
    .flatMap((t) => t.bounds.map((bound) => ({ key: issueKey(angle, t.metric, bound.side), metric: t.metric, bound })));
}

export function isOut(value: number, b: Bound): boolean {
  return b.side === 'low' ? value < b.limit : value > b.limit;
}

/** How far past the limit (0 when within). */
export function distancePast(value: number, b: Bound): number {
  return Math.max(0, b.side === 'low' ? b.limit - value : value - b.limit);
}
