import { useEffect, useState } from 'preact/hooks';
import { formatMetric, METRICS } from '../../metrics/definitions';
import type { MetricId } from '../../metrics/metrics';
import { median } from '../../issues/issues';
import { listSessionSwings } from '../../storage/db';
import type { Issue, IssueStatus, Swing } from '../../storage/types';
import { formatDate } from '../practice/SessionPage';
import { CoachPanel } from '../coach/CoachPanel';
import { issueRequest } from '../coach/requests';
import { useStore } from '../store';
import { ComparePlayer } from '../swing/SwingCompare';
import { TrendChart } from './TrendChart';

export const STATUS_LABEL: Record<IssueStatus, string> = {
  relapsed: '復發', open: '待改善', improving: '改善中', resolved: '已改善',
};

const shortDate = (d: string) => formatDate(d).replace(/（.）$/, '');

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 86_400_000);

/** The swing in a session whose value is closest to that session's median. */
async function representative(db: ReturnType<typeof useStore>['db'], issue: Issue, sessionId: string): Promise<Swing | null> {
  const id = issue.metric as MetricId;
  const swings = (await listSessionSwings(db, sessionId))
    .filter((s) => s.angle === issue.angle && s.metrics?.[id]?.reliable && s.phases);
  if (!swings.length) return null;
  const m = median(swings.map((s) => s.metrics![id]!.value));
  return swings.reduce((best, s) => (Math.abs(s.metrics![id]!.value - m) < Math.abs(best.metrics![id]!.value - m) ? s : best));
}

export function IssueDetail({ issue, onBack }: { issue: Issue; onBack: () => void }) {
  const { db, currentUser } = useStore();
  const [pair, setPair] = useState<[Swing, Swing] | null>(null);
  const [comparing, setComparing] = useState(false);
  const metric = issue.metric as MetricId;
  const first = issue.history[0], last = issue.history[issue.history.length - 1];

  useEffect(() => {
    if (first.sessionId === last.sessionId) return;
    void Promise.all([representative(db, issue, first.sessionId), representative(db, issue, last.sessionId)])
      .then(([a, b]) => setPair(a && b ? [a, b] : null));
  }, [issue.id]);

  if (comparing && pair) {
    return (
      <ComparePlayer
        a={pair[0]} b={pair[1]} onBack={() => setComparing(false)}
        labels={[`之前 ${shortDate(first.date)}`, `最近 ${shortDate(last.date)}`]}
      />
    );
  }

  return (
    <>
      <button class="link" onClick={onBack}>‹ 進步</button>
      <h1>{issue.name}</h1>
      <p><span class={`status-tag ${issue.status}`}>{STATUS_LABEL[issue.status]}</span></p>
      {issue.coachNote && <p class="focus-note">📌 教練說：{issue.coachNote}</p>}

      <section class="card">
        <div class="spread-row" style={{ borderTop: 0 }}><span>首次發現</span><span class="muted">{formatDate(issue.firstDate)}</span></div>
        {issue.resolvedDate && (
          <div class="spread-row"><span>{issue.status === 'relapsed' ? '上次改善花了' : '改善花了'}</span><span class="muted">{daysBetween(issue.firstDate, issue.resolvedDate)} 天</span></div>
        )}
        <div class="spread-row"><span>追蹤</span><span class="muted">{issue.history.length} 次練習</span></div>
        <div class="spread-row">
          <span>判斷標準</span>
          <span class="muted">{METRICS[metric].label}{issue.side === 'low' ? ' 低於 ' : ' 高於 '}{formatMetric(metric, issue.limit)}</span>
        </div>
      </section>

      <section class="card">
        <h2>{METRICS[metric].label}</h2>
        <p class="muted" style={{ marginTop: -6 }}>每次練習取中間值 · {METRICS[metric].help}</p>
        <TrendChart
          title={`${METRICS[metric].label}趨勢`}
          points={issue.history.map((h) => ({ label: formatDate(h.date), value: h.median }))}
          reference={{ value: issue.limit, label: issue.side === 'low' ? '合理下限' : '合理上限' }}
          format={(v) => formatMetric(metric, Math.round(v * 100) / 100)}
        />
      </section>

      <CoachPanel
        target={{ kind: 'issue', id: issue.id }}
        title="AI 教練建議"
        buttonLabel="問 AI 教練怎麼改善"
        build={() => issueRequest(currentUser, issue)}
      />

      {pair ? (
        <button class="primary" onClick={() => setComparing(true)}>
          ▶ 前後對比（{formatDate(first.date)} vs {formatDate(last.date)}）
        </button>
      ) : first.sessionId !== last.sessionId ? (
        <p class="muted center">前後對比需要兩次練習都還留著影片。</p>
      ) : (
        <p class="muted center">再練習一次之後就能看前後對比。</p>
      )}
    </>
  );
}
