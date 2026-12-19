import { computeMetrics } from '../metrics/metrics';
import { clipFrames } from '../pose/clipFrames';
import { refreshConsistency, type DB } from './db';

/**
 * Re-derive stored metrics for every swing of a user from the saved pose, e.g.
 * after their height changes (centimetre metrics need it). Then rebuild the
 * consistency scores and issue tracking that depend on them.
 */
export async function recomputeUserMetrics(db: DB, userId: string): Promise<number> {
  const user = await db.get('users', userId);
  if (!user) return 0;
  const swings = await db.getAllFromIndex('swings', 'byUser', userId);
  const sessions = new Set<string>();
  for (const s of swings) {
    if (!s.pose || !s.phases) continue;
    const metrics = computeMetrics(clipFrames(s.pose), s.phases, {
      angle: s.angle, handedness: user.handedness, heightCm: user.heightCm, aspect: s.pose.aspect,
    });
    await db.put('swings', { ...s, metrics });
    sessions.add(s.sessionId);
  }
  for (const id of sessions) await refreshConsistency(db, id);
  return swings.length;
}
