import { describe, expect, it } from 'vitest';
import { median, trackIssues, type SessionPoint } from './issues';

// spineAngleChange limit is -5 (low side): below -5 = "standing up".
const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
const session = (n: number, spine: number[], extra: { reliable?: boolean } = {}): SessionPoint => ({
  sessionId: `s${n}`, date: day(n), createdAt: n,
  swings: spine.map((v) => ({ angle: 'dtl', metrics: { spineAngleChange: { value: v, reliable: extra.reliable ?? true } } })),
});
const spineIssue = (sessions: SessionPoint[], pins = []) => {
  const r = trackIssues('u', sessions, pins);
  return { issue: r.issues.find((i) => i.key === 'dtl:spineAngleChange:low'), events: r.events };
};

describe('trackIssues', () => {
  it('takes the median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it('finds nothing while every session is in range', () => {
    expect(spineIssue([session(1, [-2, -3, -1]), session(2, [0, -4])]).issue).toBeUndefined();
  });

  it('opens an issue when the median is out of range', () => {
    // One bad swing doesn't count: median of [-2, -12, -3] is -3.
    expect(spineIssue([session(1, [-2, -12, -3])]).issue).toBeUndefined();
    const { issue, events } = spineIssue([session(1, [-10, -12, -3])]);
    expect(issue).toMatchObject({ status: 'open', firstDate: day(1), name: '下桿時身體站起來（提早伸展）' });
    expect(events.map((e) => e.kind)).toEqual(['found']);
  });

  it('is improving when 3 sessions in a row get closer, open when not', () => {
    expect(spineIssue([session(1, [-15]), session(2, [-12]), session(3, [-8])]).issue!.status).toBe('improving');
    expect(spineIssue([session(1, [-15]), session(2, [-8]), session(3, [-12])]).issue!.status).toBe('open');
  });

  it('is improving while back in range but not yet 3 sessions', () => {
    expect(spineIssue([session(1, [-12]), session(2, [-2]), session(3, [-3])]).issue!.status).toBe('improving');
  });

  it('resolves after 3 sessions in range, then relapses', () => {
    const base = [session(1, [-12]), session(2, [-2]), session(3, [-3]), session(4, [-1])];
    const resolved = spineIssue(base);
    expect(resolved.issue).toMatchObject({ status: 'resolved', resolvedDate: day(4) });
    expect(resolved.events.find((e) => e.kind === 'resolved')!.text).toContain('花了 3 天');

    const relapsed = spineIssue([...base, session(5, [-11])]);
    expect(relapsed.issue!.status).toBe('relapsed');
    expect(relapsed.events.map((e) => e.kind)).toEqual(['found', 'milestone', 'resolved', 'relapsed']);
    // Stays relapsed until resolved again, even if the next session is still out.
    expect(spineIssue([...base, session(5, [-11]), session(6, [-9])]).issue!.status).toBe('relapsed');
  });

  it('resets the streak when a session falls back out', () => {
    const s = [session(1, [-12]), session(2, [-2]), session(3, [-3]), session(4, [-9]), session(5, [-2]), session(6, [-1])];
    expect(spineIssue(s).issue!.status).toBe('improving');
  });

  it('ignores unreliable values and sessions from other angles', () => {
    expect(spineIssue([session(1, [-15, -15, -15], { reliable: false })]).issue).toBeUndefined();
  });

  it('replays in date order regardless of input order', () => {
    const s = [session(4, [-1]), session(1, [-12]), session(3, [-3]), session(2, [-2])];
    expect(spineIssue(s).issue!.status).toBe('resolved');
  });

  it('tracks a pinned coach note from the pin date even while in range', () => {
    const pins = [{ key: 'dtl:spineAngleChange:low', note: '身體不要起來', sessionId: 's2', date: day(2) }];
    const { issue, events } = spineIssue([session(1, [-2]), session(2, [-3]), session(3, [-4])], pins as never);
    expect(issue).toMatchObject({ source: 'coach', coachNote: '身體不要起來', firstDate: day(2), status: 'improving' });
    expect(events.find((e) => e.kind === 'found')!.text).toContain('教練重點：身體不要起來');
  });

  it('records a milestone the first time a metric reaches its ideal range', () => {
    const { events } = spineIssue([session(1, [-12]), session(2, [-6]), session(3, [-2]), session(4, [0])]);
    expect(events.filter((e) => e.kind === 'milestone')).toEqual([
      expect.objectContaining({ date: day(3), text: '擊球時第一次保持住脊椎前傾' }),
    ]);
  });
});
