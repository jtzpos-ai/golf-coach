import type { ConsistencyResult } from '../consistency/consistency';
import { formatMetric, METRICS } from '../metrics/definitions';
import type { MetricId, Metrics } from '../metrics/metrics';
import type { CameraAngle, Issue, Session, User } from '../storage/types';

/**
 * Fixed system prompt. Kept byte-stable (no dates, no user data) so it can be
 * cached; everything per-request goes in the user message.
 */
export const SYSTEM_PROMPT = `你是一位耐心、具體的高爾夫揮桿教練，透過一個自用的手機 App 協助入門球友。

學員背景：右手打球、學球約一年內、每週到練習場一次、下場成績約 120–130 桿，另外有請真人教練。學員的困擾是「每次手感都不一樣」以及「教練的話很抽象」。你的任務是把 App 量到的數據翻成聽得懂、做得到的建議，並且和真人教練的方向一致。

關於數據（請據此判斷可信度）：
- 數據來自手機錄影的 2D 姿勢偵測，是估計值，不是動作捕捉。標示「不可靠」的數值請不要當作依據。
- 「後方」是從目標線後方拍，「正面」是面對學員拍。後方看不準手臂伸直程度與身體旋轉，正面看不準前傾角度。
- 公分數值需要學員身高才換算得出來；沒有的話就不會出現。
- 節奏（上桿：下桿）不含頂點停頓；職業選手約 3:1。
- 「入門合理範圍」是 App 的寬鬆標準，不是職業標準。
- App 量不到球路、桿面、擊球品質；不要猜測這些。

回覆方式：
- 使用繁體中文（台灣用語），口吻像現場教練，直接、溫和。
- 先講最重要的一件事，最多兩件。入門者一次改太多會更亂。
- 每個建議都要連到具體數據（例如「擊球時脊椎角度少了 12°」），並說明它通常會造成什麼結果。
- 給一個能在練習場做的練習方法，和一句擊球時可以想著的「感覺提示」。
- 數據彼此矛盾或明顯是偵測錯誤時，直接說，不要硬解釋。
- 不要使用表格。可以用短標題和條列。`;

export interface SwingContext {
  user: User;
  angle: CameraAngle;
  club: string;
  metrics: Metrics;
  /** Same-angle best swing, for comparison. */
  best?: Metrics | null;
  issues: Issue[];
  coachNote?: string | null;
  hasImages: boolean;
}

export interface SessionContext {
  user: User;
  session: Session;
  /** Per angle: swing count, metric medians and consistency. */
  angles: { angle: CameraAngle; count: number; medians: Partial<Record<MetricId, number>>; consistency: ConsistencyResult | null }[];
  issues: Issue[];
}

const ANGLE: Record<CameraAngle, string> = { dtl: '後方', faceOn: '正面' };
const STATUS: Record<Issue['status'], string> = { open: '待改善', improving: '改善中', resolved: '已改善', relapsed: '復發' };

function metricLines(metrics: Metrics, best?: Metrics | null): string[] {
  return (Object.keys(METRICS) as MetricId[]).flatMap((id) => {
    const m = metrics[id];
    if (!m) return [];
    const d = METRICS[id];
    let line = `- ${d.label}：${formatMetric(id, m.value)}`;
    const b = best?.[id];
    if (b && b.reliable && m.reliable) line += `（最佳揮桿 ${formatMetric(id, b.value)}）`;
    if (!m.reliable) line += '（不可靠）';
    return [`${line} — ${d.help}`];
  });
}

function issueLines(issues: Issue[], angle?: CameraAngle): string[] {
  const relevant = issues.filter((i) => !angle || i.angle === angle);
  if (!relevant.length) return ['- 目前沒有超出入門合理範圍的項目'];
  return relevant.map((i) => {
    const id = i.metric as MetricId;
    const trend = i.history.slice(-4).map((h) => formatMetric(id, h.median)).join(' → ');
    const pinned = i.coachNote ? `；真人教練說過：「${i.coachNote}」` : '';
    return `- ${i.name}（${STATUS[i.status]}，${ANGLE[i.angle]}）：最近幾次 ${trend}；標準 ${i.side === 'low' ? '≥' : '≤'} ${formatMetric(id, i.limit)}${pinned}`;
  });
}

const profile = (u: User) => `學員身高：${u.heightCm ? `${u.heightCm} 公分` : '未填（沒有公分數值）'}`;

export function swingPrompt(c: SwingContext): string {
  return [
    `請點評這一支揮桿。`,
    `拍攝角度：${ANGLE[c.angle]}；球桿：${c.club || '未標記'}；${profile(c.user)}`,
    c.hasImages ? '附上的四張圖依序是：站位、上桿頂點、擊球、收桿。' : '（沒有附圖片）',
    '',
    '這支揮桿的數據：',
    ...metricLines(c.metrics, c.best),
    '',
    '目前追蹤中的問題：',
    ...issueLines(c.issues, c.angle),
    ...(c.coachNote ? ['', `最近一次真人教練的重點：「${c.coachNote}」`] : []),
    '',
    '請用 250 字以內回覆。',
  ].join('\n');
}

export const NEXT_FOCUS_HEADING = '## 下次練習重點';

export function sessionPrompt(c: SessionContext): string {
  const s = c.session;
  const parts = [
    `請總結這次練習，並給下次練習的重點。`,
    `日期：${s.date}；練習場：${s.range || '未填'}；球桿：${s.clubs.join('、') || '未填'}；球數：${s.ballCount ?? '未填'}；${profile(c.user)}`,
    s.coachNote ? `這次真人教練的重點：「${s.coachNote}」` : '這次沒有記錄真人教練的重點。',
  ];
  for (const a of c.angles) {
    parts.push('', `${ANGLE[a.angle]}拍攝的揮桿共 ${a.count} 支，各項中間值：`);
    for (const [id, v] of Object.entries(a.medians) as [MetricId, number][]) {
      parts.push(`- ${METRICS[id].label}：${formatMetric(id, v)}`);
    }
    if (a.consistency) {
      const top = a.consistency.metrics.slice(0, 3).map((m) => `${METRICS[m.id].label}（每支差約 ±${m.sd}）`).join('、');
      parts.push(`一致性分數：${a.consistency.score}／100；每支之間差最多的：${top}`);
    } else {
      parts.push('揮桿太少，沒有一致性分數。');
    }
  }
  parts.push('', '問題追蹤（含最近幾次練習的趨勢）：', ...issueLines(c.issues));
  parts.push(
    '',
    '請用 350 字以內回覆：先說這次的整體狀況和進步（如果有），再說最該處理的一件事。',
    `最後一定要用「${NEXT_FOCUS_HEADING}」當標題，下面列 1–2 點，每點一句話，寫成下次去練習場時可以直接照做的事。`,
  );
  return parts.join('\n');
}

export function issuePrompt(user: User, issue: Issue): string {
  const id = issue.metric as MetricId;
  return [
    `請針對這個問題給我改善方法。`,
    `問題：${issue.name}（${ANGLE[issue.angle]}拍攝，目前狀態：${STATUS[issue.status]}）`,
    `指標：${METRICS[id].label} — ${METRICS[id].help}；入門標準 ${issue.side === 'low' ? '≥' : '≤'} ${formatMetric(id, issue.limit)}`,
    `每次練習的中間值：${issue.history.map((h) => `${h.date.slice(5)} ${formatMetric(id, h.median)}`).join('、')}`,
    issue.coachNote ? `真人教練說過：「${issue.coachNote}」` : '',
    profile(user),
    '',
    '請用 300 字以內回覆：這個問題通常的原因（入門者最常見的 1–2 個）、一個練習方法、一句感覺提示，以及怎麼從 App 的數據確認有沒有改善。',
  ].filter(Boolean).join('\n');
}

/** The "next practice focus" section of a session summary, if the reply has one. */
export function extractNextFocus(reply: string): string | null {
  const at = reply.indexOf(NEXT_FOCUS_HEADING);
  if (at < 0) return null;
  const body = reply.slice(at + NEXT_FOCUS_HEADING.length).split(/\n#{1,6}\s/)[0].trim();
  return body || null;
}

/** Rough USD cost from token usage at Claude Opus 5.5 rates: $4 in, $20 out, cache write $5, cache read $0.20 per MTok. */
export function estimateCostUsd(u: { input: number; output: number; cacheWrite?: number; cacheRead?: number }): number {
  return (u.input * 4 + (u.cacheWrite ?? 0) * 5 + (u.cacheRead ?? 0) * 0.2 + u.output * 20) / 1e6;
}
