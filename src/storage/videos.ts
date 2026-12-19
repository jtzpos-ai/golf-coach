import type { DB } from './db';
import type { Session, Swing } from './types';

export interface SessionVideos {
  session: Session;
  videos: number;
  bytes: number;
}

/** Sessions that still hold videos, oldest first, with how much space they take. */
export async function sessionsWithVideos(db: DB, userId?: string): Promise<SessionVideos[]> {
  const [sessions, swings] = await Promise.all([db.getAll('sessions'), db.getAll('swings')]);
  const by = new Map<string, { videos: number; bytes: number }>();
  for (const s of swings) {
    if (!s.video || (userId && s.userId !== userId)) continue;
    const e = by.get(s.sessionId) ?? { videos: 0, bytes: 0 };
    e.videos++; e.bytes += s.video.size;
    by.set(s.sessionId, e);
  }
  return sessions
    .filter((s) => by.has(s.id))
    .map((session) => ({ session, ...by.get(session.id)! }))
    .sort((a, b) => a.session.date.localeCompare(b.session.date) || a.session.createdAt - b.session.createdAt);
}

/**
 * Delete the videos of these sessions. Pose, metrics and the thumbnail stay;
 * `capture` makes the four phase stills first so the swing can still be shown.
 */
export async function dropSessionVideos(
  db: DB, sessionIds: string[], capture: (swing: Swing) => Promise<Blob[]>,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const ids = new Set(sessionIds);
  const swings = (await db.getAll('swings')).filter((s) => s.video && ids.has(s.sessionId));
  let freed = 0;
  for (const [i, swing] of swings.entries()) {
    let keyframes = swing.keyframes;
    if (keyframes.length < 4 && swing.phases) {
      try { keyframes = await capture(swing); } catch { /* keep going: the thumbnail still shows */ }
    }
    freed += swing.video!.size;
    await db.put('swings', { ...swing, video: null, keyframes });
    onProgress?.(i + 1, swings.length);
  }
  return freed;
}
