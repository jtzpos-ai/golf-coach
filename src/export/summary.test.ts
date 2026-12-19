import { describe, expect, it } from 'vitest';
import type { Issue } from '../storage/types';
import { swingSummary } from './summary';

const issue = (status: Issue['status'], angle: Issue['angle'] = 'dtl'): Issue => ({
  id: `u:${status}`, userId: 'u', key: 'dtl:topPauseSec:high', angle, metric: 'topPauseSec', side: 'high', limit: 0.25,
  name: '頂點停頓太久', source: 'auto', coachNote: null, status, firstSessionId: 's', firstDate: '2026-12-12',
  resolvedDate: null, history: [{ sessionId: 's', date: '2026-12-19', median: 0.35, out: true }],
});

describe('swingSummary', () => {
  const text = swingSummary({
    name: 'Bernice', date: '2026-12-19', club: '7I', angle: 'dtl', coachNote: '頂點不要停太久',
    metrics: {
      tempoRatio: { value: 3.2, reliable: true },
      backswingSec: { value: 0.8, reliable: true },
      topPauseSec: { value: 0.33, reliable: true },
      spineAngleChange: { value: -13.6, reliable: true },
      handPathCm: { value: 20, reliable: false },
    },
    issues: [issue('open'), issue('resolved'), issue('open', 'faceOn')],
  });

  it('has a header with name, date, club and angle', () => {
    expect(text.split('\n')[0]).toBe('⛳ Bernice 12/19 7I 揮桿分析（後方）');
  });

  it('flags values past a beginner limit with the plain-language problem', () => {
    expect(text).toContain('⚠️擊球時脊椎角度變化：-13.6°（下桿時身體站起來（提早伸展））');
    expect(text).toContain('⚠️頂點停頓：0.33s（頂點停頓太久）');
    expect(text).toContain('・節奏（上桿：下桿）：3.2:1');
  });

  it('leaves out unreliable values and redundant timings', () => {
    expect(text).not.toContain('下桿手部路徑');
    expect(text).not.toContain('上桿時間');
  });

  it('lists only unresolved issues for this angle, then the coach note', () => {
    expect(text.match(/頂點停頓太久｜/g)).toHaveLength(1);
    expect(text).toContain('・頂點停頓太久｜待改善｜最近 0.35s');
    expect(text).toContain('教練重點：頂點不要停太久');
  });
});
