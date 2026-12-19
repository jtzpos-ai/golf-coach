import { describe, expect, it } from 'vitest';
import type { Issue, Session, User } from '../storage/types';
import { estimateCostUsd, extractNextFocus, issuePrompt, sessionPrompt, swingPrompt, SYSTEM_PROMPT } from './prompt';

const user: User = { id: 'u', name: 'Junho', heightCm: 175, handedness: 'right', clubs: ['1W'], bestSwingIds: {} };
const issue: Issue = {
  id: 'u:dtl:spineAngleChange:low', userId: 'u', key: 'dtl:spineAngleChange:low', angle: 'dtl',
  metric: 'spineAngleChange', side: 'low', limit: -5, name: '下桿時身體站起來（提早伸展）',
  source: 'coach', coachNote: '身體不要起來', status: 'relapsed', firstSessionId: 's1', firstDate: '2026-11-21',
  resolvedDate: '2026-12-12',
  history: [
    { sessionId: 's1', date: '2026-11-21', median: -12, out: true },
    { sessionId: 's2', date: '2026-12-19', median: -12.6, out: true },
  ],
};

describe('coach prompts', () => {
  it('keeps the system prompt free of per-user data (cacheable)', () => {
    expect(SYSTEM_PROMPT).not.toContain('Junho');
    expect(SYSTEM_PROMPT).not.toMatch(/20\d\d-\d\d/);
  });

  it('describes a swing with values, unreliable flags, best comparison and issues — no name', () => {
    const p = swingPrompt({
      user, angle: 'dtl', club: '1W', hasImages: true, issues: [issue], coachNote: '頂點不要停',
      metrics: { tempoRatio: { value: 3.6, reliable: true }, spineAngleChange: { value: -13.6, reliable: true }, rightKneeStraighten: { value: 4, reliable: false } },
      best: { tempoRatio: { value: 3.1, reliable: true } },
    });
    expect(p).toContain('節奏（上桿：下桿）：3.6:1（最佳揮桿 3.1:1）');
    expect(p).toContain('上桿右膝打直：+4°（不可靠）');
    expect(p).toContain('下桿時身體站起來（提早伸展）（復發，後方）：最近幾次 -12° → -12.6°');
    expect(p).toContain('真人教練說過：「身體不要起來」');
    expect(p).toContain('站位、上桿頂點、擊球、收桿');
    expect(p).not.toContain('Junho');
  });

  it('asks a session summary to end with the next-focus heading', () => {
    const session: Session = {
      id: 's2', userId: 'u', date: '2026-12-19', range: '大直', clubs: ['1W'], ballCount: 80, coachNote: '',
      consistency: { dtl: 69 }, aiSummaryId: null, createdAt: 0,
    };
    const p = sessionPrompt({
      user, session, issues: [issue],
      angles: [{ angle: 'dtl', count: 5, medians: { tempoRatio: 3.6 }, consistency: { score: 69, swings: 5, metrics: [{ id: 'tempoRatio', sd: 0.6, score: 50, n: 5 }] } }],
    });
    expect(p).toContain('一致性分數：69／100');
    expect(p).toContain('## 下次練習重點');
    expect(issuePrompt(user, issue)).toContain('11-21 -12°、12-19 -12.6°');
  });

  it('extracts the next focus section', () => {
    const reply = '整體不錯。\n\n## 下次練習重點\n- 頂點數「一」就下桿\n- 擊球時屁股貼著後面的牆\n';
    expect(extractNextFocus(reply)).toBe('- 頂點數「一」就下桿\n- 擊球時屁股貼著後面的牆');
    expect(extractNextFocus('沒有標題')).toBeNull();
    expect(extractNextFocus('## 下次練習重點\n- A\n## 其他\n- B')).toBe('- A');
  });

  it('estimates cost at Opus 5.5 rates', () => {
    expect(estimateCostUsd({ input: 1_000_000, output: 0 })).toBeCloseTo(4);
    expect(estimateCostUsd({ input: 0, output: 1_000_000 })).toBeCloseTo(20);
    expect(estimateCostUsd({ input: 0, output: 0, cacheRead: 1_000_000 })).toBeCloseTo(0.2);
  });
});
