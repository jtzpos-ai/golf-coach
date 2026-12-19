import { consistency } from '../../consistency/consistency';
import { captureKeyframes } from '../../coach/keyframes';
import { issuePrompt, sessionPrompt, swingPrompt, type SessionContext } from '../../coach/prompt';
import { median } from '../../issues/issues';
import type { MetricId, Metrics } from '../../metrics/metrics';
import { getSwing, listIssues, listSessions, listSessionSwings, saveSwing, type DB } from '../../storage/db';
import type { Issue, Session, Swing, User } from '../../storage/types';
import type { CoachRequest } from './CoachPanel';

/** Keyframes for a swing, captured once and kept on the swing. */
async function keyframesFor(db: DB, swing: Swing): Promise<Blob[]> {
  if (swing.keyframes.length === 4) return swing.keyframes;
  if (!swing.video || !swing.phases) return [];
  const keyframes = await captureKeyframes(swing.video, swing.phases);
  await saveSwing(db, { ...swing, keyframes });
  return keyframes;
}

export async function swingRequest(db: DB, swing: Swing, user: User, metrics: Metrics, withImages: boolean): Promise<CoachRequest> {
  const [issues, sessions, bestSwing] = await Promise.all([
    listIssues(db, user.id),
    listSessions(db, user.id),
    user.bestSwingIds[swing.angle] && user.bestSwingIds[swing.angle] !== swing.id
      ? getSwing(db, user.bestSwingIds[swing.angle]!) : Promise.resolve(undefined),
  ]);
  const coachNote = sessions.sort((a, b) => b.date.localeCompare(a.date)).find((s) => s.coachNote)?.coachNote ?? null;
  const images = withImages ? await keyframesFor(db, swing) : [];
  return {
    text: swingPrompt({
      user, angle: swing.angle, club: swing.club, metrics, best: bestSwing?.metrics ?? null,
      issues: issues.filter((i) => i.status !== 'resolved'), coachNote, hasImages: images.length === 4,
    }),
    images: images.length === 4 ? images : [],
  };
}

export async function sessionRequest(db: DB, session: Session, user: User): Promise<CoachRequest> {
  const [swings, issues] = await Promise.all([listSessionSwings(db, session.id), listIssues(db, user.id)]);
  const angles: SessionContext['angles'] = [];
  for (const angle of ['dtl', 'faceOn'] as const) {
    const mine = swings.filter((s) => s.angle === angle && s.metrics);
    if (!mine.length) continue;
    const medians: Partial<Record<MetricId, number>> = {};
    const ids = new Set(mine.flatMap((s) => Object.keys(s.metrics!) as MetricId[]));
    for (const id of ids) {
      const values = mine.flatMap((s) => (s.metrics![id]?.reliable ? [s.metrics![id]!.value] : []));
      if (values.length) medians[id] = Math.round(median(values) * 100) / 100;
    }
    angles.push({ angle, count: mine.length, medians, consistency: consistency(mine.map((s) => s.metrics!)) });
  }
  return { text: sessionPrompt({ user, session, angles, issues }), images: [] };
}

export async function issueRequest(user: User, issue: Issue): Promise<CoachRequest> {
  return { text: issuePrompt(user, issue), images: [] };
}
