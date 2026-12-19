import type { Metrics } from '../metrics/metrics';
import { distancePast, isOut, issueKey, THRESHOLDS, type Bound } from '../metrics/thresholds';
import type { CameraAngle, Issue, IssuePin, IssueStatus, TimelineEvent } from '../storage/types';

export interface SessionPoint {
  sessionId: string;
  date: string;
  createdAt: number;
  swings: { angle: CameraAngle; metrics: Metrics | null }[];
}

/** Sessions in a row within range for a problem to count as resolved. */
export const RESOLVE_STREAK = 3;

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 86_400_000);

/**
 * Replays every session in order and derives each problem's status plus the
 * growth timeline. Pure: same sessions in, same result out.
 */
export function trackIssues(userId: string, sessions: SessionPoint[], pins: IssuePin[] = []): { issues: Issue[]; events: TimelineEvent[] } {
  const ordered = [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
  const issues: Issue[] = [];
  const events: TimelineEvent[] = [];

  for (const t of THRESHOLDS) {
    for (const angle of t.angles) {
      // One median per session that has a reliable value for this metric.
      const series = ordered.flatMap((s) => {
        const values = s.swings.flatMap((w) =>
          w.angle === angle && w.metrics?.[t.metric]?.reliable ? [w.metrics[t.metric]!.value] : []);
        return values.length ? [{ s, median: Math.round(median(values) * 100) / 100 }] : [];
      });

      if (t.ideal) {
        const hit = series.find((p) => p.median >= t.ideal!.min && p.median <= t.ideal!.max);
        if (hit) {
          events.push({
            id: `${userId}:${angle}:${t.metric}:milestone`, userId, issueId: null, kind: 'milestone',
            text: t.ideal.text, date: hit.s.date,
          });
        }
      }

      for (const bound of t.bounds) {
        const key = issueKey(angle, t.metric, bound.side);
        const pin = pins.find((p) => p.key === key);
        const issue = replay(userId, key, angle, t.metric, bound, series, pin, events);
        if (issue) issues.push(issue);
      }
    }
  }
  events.sort((a, b) => a.date.localeCompare(b.date));
  return { issues, events };
}

function replay(
  userId: string, key: string, angle: CameraAngle, metric: string, bound: Bound,
  series: { s: SessionPoint; median: number }[], pin: IssuePin | undefined, events: TimelineEvent[],
): Issue | null {
  const id = `${userId}:${key}`;
  const event = (kind: TimelineEvent['kind'], text: string, date: string, sessionId: string) =>
    events.push({ id: `${id}:${kind}:${sessionId}`, userId, issueId: id, kind, text, date });

  let status: IssueStatus | null = null;
  let first: SessionPoint | null = null;
  let resolvedDate: string | null = null;
  let streak = 0;
  const history: Issue['history'] = [];
  const name = bound.name;

  for (const { s, median: m } of series) {
    const out = isOut(m, bound);
    const pinnedHere = pin && s.date >= pin.date;
    if (status === null) {
      if (!out && !pinnedHere) continue; // nothing to track yet
      first = s;
      status = out ? 'open' : 'improving';
      streak = out ? 0 : 1;
      history.push({ sessionId: s.sessionId, date: s.date, median: m, out });
      event('found', pin && pinnedHere ? `教練重點：${pin.note}（${name}）` : `發現問題：${name}`, s.date, s.sessionId);
      continue;
    }
    history.push({ sessionId: s.sessionId, date: s.date, median: m, out });
    if (out) {
      streak = 0;
      if (status === 'resolved') {
        status = 'relapsed';
        event('relapsed', `問題復發：${name}`, s.date, s.sessionId);
      } else if (status !== 'relapsed') {
        status = trendingBack(history, bound) ? 'improving' : 'open';
      }
    } else {
      streak++;
      if (streak >= RESOLVE_STREAK && status !== 'resolved') {
        status = 'resolved';
        resolvedDate = s.date;
        const days = daysBetween(first!.date, s.date);
        event('resolved', `已改善：${name}（花了 ${days} 天）`, s.date, s.sessionId);
      } else if (status !== 'resolved') {
        status = 'improving';
      }
    }
  }
  if (status === null || !first) return null;
  return {
    id, userId, key, angle, metric, side: bound.side, limit: bound.limit, name,
    source: pin ? 'coach' : 'auto', coachNote: pin?.note ?? null,
    status, firstSessionId: first.sessionId, firstDate: first.date, resolvedDate, history,
  };
}

/** Last 3 sessions each closer to the range than the one before. */
function trendingBack(history: Issue['history'], bound: Bound): boolean {
  if (history.length < 3) return false;
  const d = history.slice(-3).map((h) => distancePast(h.median, bound));
  return d[0] > d[1] && d[1] > d[2];
}
