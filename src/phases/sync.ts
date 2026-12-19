import type { SwingPhases } from './phases';

const KEYS = ['address', 'top', 'impact', 'finish'] as const;

/**
 * Swing progress 0..3 → clip time: 0 = address, 1 = top, 2 = impact, 3 = finish,
 * linear within each segment. Lets two swings with different tempo play in step.
 */
export function progressToTime(p: SwingPhases, progress: number): number {
  const x = Math.max(0, Math.min(3, progress));
  const i = Math.min(2, Math.floor(x));
  const a = p[KEYS[i]], b = p[KEYS[i + 1]];
  return a + (b - a) * (x - i);
}

/** Inverse of progressToTime, clamped to the address..finish range. */
export function timeToProgress(p: SwingPhases, t: number): number {
  if (t <= p.address) return 0;
  for (let i = 0; i < 3; i++) {
    const a = p[KEYS[i]], b = p[KEYS[i + 1]];
    if (t <= b) return i + (b > a ? (t - a) / (b - a) : 0);
  }
  return 3;
}
