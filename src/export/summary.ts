import { formatMetric, METRICS } from '../metrics/definitions';
import type { MetricId, Metrics } from '../metrics/metrics';
import { isOut, THRESHOLDS } from '../metrics/thresholds';
import type { CameraAngle, Issue } from '../storage/types';

export interface SummaryInput {
  name: string;
  date: string; // YYYY-MM-DD
  club: string;
  angle: CameraAngle;
  metrics: Metrics;
  /** Tracked issues for this person (any status; resolved ones are left out). */
  issues: Issue[];
  coachNote?: string | null;
}

const ANGLE: Record<CameraAngle, string> = { dtl: '後方', faceOn: '正面' };
const STATUS: Record<Issue['status'], string> = { open: '待改善', improving: '改善中', resolved: '已改善', relapsed: '復發' };
/** Timing details that the tempo line already covers. */
const SKIP = new Set<MetricId>(['backswingSec', 'downswingSec']);

/** The problem name if this value is past a beginner limit. */
function problemFor(id: MetricId, angle: CameraAngle, value: number): string | null {
  const t = THRESHOLDS.find((x) => x.metric === id && x.angles.includes(angle));
  return t?.bounds.find((b) => isOut(value, b))?.name ?? null;
}

/** Plain-text swing summary for LINE: short lines, no markdown. */
export function swingSummary(s: SummaryInput): string {
  const [, m, d] = s.date.split('-').map(Number);
  const lines = [`⛳ ${s.name} ${m}/${d} ${s.club ? `${s.club} ` : ''}揮桿分析（${ANGLE[s.angle]}）`, ''];

  for (const id of Object.keys(METRICS) as MetricId[]) {
    const v = s.metrics[id];
    if (!v || !v.reliable || SKIP.has(id)) continue;
    const problem = problemFor(id, s.angle, v.value);
    lines.push(`${problem ? '⚠️' : '・'}${METRICS[id].label}：${formatMetric(id, v.value)}${problem ? `（${problem}）` : ''}`);
  }

  const open = s.issues.filter((i) => i.angle === s.angle && i.status !== 'resolved');
  if (open.length) {
    lines.push('', '追蹤中的問題：');
    for (const i of open) {
      const last = i.history[i.history.length - 1];
      lines.push(`・${i.name}｜${STATUS[i.status]}｜最近 ${formatMetric(i.metric as MetricId, last.median)}`);
    }
  }
  if (s.coachNote) lines.push('', `教練重點：${s.coachNote}`);
  lines.push('', '（手機影片估算，僅供參考）');
  return lines.join('\n');
}
