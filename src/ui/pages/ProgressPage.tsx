import { useEffect, useState } from 'preact/hooks';
import { consistency } from '../../consistency/consistency';
import { formatMetric, METRICS } from '../../metrics/definitions';
import type { MetricId } from '../../metrics/metrics';
import { listIssues, listSessions, listSwings, listTimeline } from '../../storage/db';
import type { CameraAngle, Issue, IssueStatus, Session, TimelineEvent } from '../../storage/types';
import { formatDate } from '../practice/SessionPage';
import { IssueDetail, STATUS_LABEL } from '../progress/IssueDetail';
import { TrendChart } from '../progress/TrendChart';
import { useStore } from '../store';

const GROUP_ORDER: IssueStatus[] = ['relapsed', 'open', 'improving', 'resolved'];
const ANGLE_LABEL: Record<CameraAngle, string> = { dtl: '後方', faceOn: '正面' };
const EVENT_ICON: Record<TimelineEvent['kind'], string> = { found: '🔍', resolved: '✅', relapsed: '⚠️', milestone: '🎉' };

interface Data {
  issues: Issue[];
  events: TimelineEvent[];
  sessions: Session[];
  /** Mean consistency score per metric across sessions, lowest first. */
  wobbly: { id: MetricId; score: number; sd: number; sessions: number }[];
}

export function ProgressPage() {
  const { db, currentUser } = useStore();
  const [data, setData] = useState<Data | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    setOpenId(null);
    void (async () => {
      const [issues, events, sessions, swings] = await Promise.all([
        listIssues(db, currentUser.id), listTimeline(db, currentUser.id),
        listSessions(db, currentUser.id), listSwings(db, currentUser.id),
      ]);
      const acc = new Map<MetricId, { score: number; sd: number; n: number }>();
      for (const s of sessions) {
        for (const angle of ['dtl', 'faceOn'] as const) {
          const r = consistency(swings.filter((w) => w.sessionId === s.id && w.angle === angle && w.metrics).map((w) => w.metrics!));
          for (const m of r?.metrics ?? []) {
            const a = acc.get(m.id) ?? { score: 0, sd: 0, n: 0 };
            acc.set(m.id, { score: a.score + m.score, sd: a.sd + m.sd, n: a.n + 1 });
          }
        }
      }
      const wobbly = [...acc].map(([id, a]) => ({ id, score: a.score / a.n, sd: a.sd / a.n, sessions: a.n }))
        .sort((a, b) => a.score - b.score);
      setData({ issues, events, sessions: sessions.sort((a, b) => a.date.localeCompare(b.date)), wobbly });
    })();
  }, [currentUser.id, currentUser.issuePins]);

  const open = data?.issues.find((i) => i.id === openId);
  if (open) return <IssueDetail issue={open} onBack={() => setOpenId(null)} />;
  if (!data) return <p class="muted">載入中…</p>;

  const bothAngles = new Set(data.issues.map((i) => i.angle)).size > 1;
  const scored = data.sessions.filter((s) => s.consistency.dtl != null || s.consistency.faceOn != null);

  return (
    <>
      <h1>進步</h1>
      {data.sessions.length === 0 && (
        <section class="card"><p class="muted">完成第一次練習後，{currentUser.name} 的問題追蹤和成長時間軸會出現在這裡。</p></section>
      )}

      {data.issues.length > 0 && <h2>問題追蹤</h2>}
      {GROUP_ORDER.map((status) => {
        const group = data.issues.filter((i) => i.status === status);
        if (!group.length) return null;
        return (
          <div key={status}>
            <h3 class="issue-group">{STATUS_LABEL[status]}（{group.length}）</h3>
            {group.map((i) => {
              const last = i.history[i.history.length - 1];
              return (
                <button key={i.id} class="issue-row card" onClick={() => setOpenId(i.id)}>
                  <span>
                    {i.source === 'coach' && '📌 '}{i.name}
                    {bothAngles && <span class="muted">（{ANGLE_LABEL[i.angle]}）</span>}
                    <br />
                    <span class="muted">
                      最近 {formatMetric(i.metric as MetricId, last.median)} · 標準 {i.side === 'low' ? '≥' : '≤'} {formatMetric(i.metric as MetricId, i.limit)}
                    </span>
                  </span>
                  <span class={`status-tag ${i.status}`}>{STATUS_LABEL[i.status]}</span>
                </button>
              );
            })}
          </div>
        );
      })}
      {data.sessions.length > 0 && data.issues.length === 0 && (
        <section class="card"><p class="muted">目前沒有超出入門合理範圍的指標。</p></section>
      )}

      {scored.length > 0 && (
        <section class="card" style={{ marginTop: 18 }}>
          <h2>一致性趨勢</h2>
          <TrendChart
            title="一致性分數趨勢"
            points={scored.map((s) => ({ label: formatDate(s.date), value: (s.consistency.dtl ?? s.consistency.faceOn)! }))}
            domain={[0, 100]}
            format={(v) => `${Math.round(v)} 分`}
          />
        </section>
      )}

      {data.wobbly.length > 0 && (
        <section class="card">
          <h2>最常跑掉的指標</h2>
          <p class="muted" style={{ marginTop: -6 }}>每支揮桿之間差最多的（{Math.max(...data.wobbly.map((w) => w.sessions))} 次練習的平均）</p>
          {data.wobbly.slice(0, 3).map((w, i) => {
            const d = METRICS[w.id];
            return (
              <div key={w.id} class="spread-row" style={i === 0 ? { borderTop: 0 } : undefined}>
                <span>{i + 1}. {d.label}</span>
                <span class="muted">每支差約 ±{d.unit === 's' ? w.sd.toFixed(2) : Number(w.sd.toFixed(1))}{d.unit === ':1' ? '' : d.unit}</span>
              </div>
            );
          })}
        </section>
      )}

      {data.events.length > 0 && (
        <section class="card">
          <h2>成長時間軸</h2>
          <ul class="timeline">
            {data.events.map((e) => (
              <li key={e.id}>
                <span class="when">{formatDate(e.date).replace(/（.）$/, '')}</span>
                <span>{EVENT_ICON[e.kind]} {e.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
