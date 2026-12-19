import type { MetricId, Metrics } from '../metrics/metrics';

/**
 * Swing-to-swing standard deviation at which a metric scores 50/100.
 * Starting points from golf intuition; revisit once there are a few weeks of
 * real sessions to compare against.
 */
export const VARIATION_SCALE: Partial<Record<MetricId, number>> = {
  tempoRatio: 0.6,
  topPauseSec: 0.12,
  spineAngleAddress: 3,
  spineAngleChange: 4,
  hipThrustCm: 3,
  headRiseTopCm: 3,
  headRiseImpactCm: 3,
  handPathCm: 6,
  rightKneeStraighten: 5,
  headSwayTopCm: 3,
  headSwayImpactCm: 3,
  hipShiftCm: 4,
  stanceRatio: 0.15,
  shoulderTurn: 10,
  hipTurn: 8,
  xFactor: 8,
  leadArmTop: 10,
};

export const MIN_SWINGS = 3;

export interface MetricConsistency {
  id: MetricId;
  sd: number;
  score: number; // 0..100
  n: number;
}

export interface ConsistencyResult {
  score: number; // 0..100, mean of per-metric scores
  /** Per-metric breakdown, least consistent first. */
  metrics: MetricConsistency[];
  swings: number;
}

function sd(xs: number[]): number {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

/** Score = 100 / (1 + (sd/scale)²): 100 when identical, 50 at the scale, → 0 as it spreads. */
export function scoreFor(sdValue: number, scale: number): number {
  return 100 / (1 + (sdValue / scale) ** 2);
}

/**
 * Consistency of one session's swings from a single camera angle.
 * Only reliable values count; a metric needs MIN_SWINGS values to be scored.
 */
export function consistency(swings: Metrics[]): ConsistencyResult | null {
  if (swings.length < MIN_SWINGS) return null;
  const metrics: MetricConsistency[] = [];
  for (const [id, scale] of Object.entries(VARIATION_SCALE) as [MetricId, number][]) {
    const values = swings.flatMap((m) => (m[id]?.reliable ? [m[id]!.value] : []));
    if (values.length < MIN_SWINGS) continue;
    const s = sd(values);
    metrics.push({ id, sd: Math.round(s * 100) / 100, score: Math.round(scoreFor(s, scale)), n: values.length });
  }
  if (!metrics.length) return null;
  metrics.sort((a, b) => a.score - b.score);
  return {
    score: Math.round(metrics.reduce((a, m) => a + m.score, 0) / metrics.length),
    metrics,
    swings: swings.length,
  };
}
