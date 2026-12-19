import { useEffect, useState } from 'preact/hooks';
import { extractNextFocus } from '../../coach/prompt';
import { countSessionSwings, getCoachReply, listIssues, listSessions, localDate, sessionForDate } from '../../storage/db';
import { CoachText } from '../coach/CoachPanel';
import type { Issue, Session } from '../../storage/types';
import { consistencyWord, formatDate, SessionPage } from '../practice/SessionPage';
import { useStore } from '../store';

interface Row { session: Session; swings: number }

export function PracticePage() {
  const { db, currentUser, settings } = useStore();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [relapsed, setRelapsed] = useState<Issue[]>([]);
  const [aiFocus, setAiFocus] = useState<{ text: string; date: string } | null>(null);

  const reload = async () => {
    setRelapsed((await listIssues(db, currentUser.id)).filter((i) => i.status === 'relapsed'));
    // AI's "next practice focus" from the latest summarized session.
    const summarized = (await listSessions(db, currentUser.id)).filter((s) => s.aiSummaryId)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    const reply = summarized && (await getCoachReply(db, summarized.aiSummaryId!));
    const focusText = reply ? extractNextFocus(reply.content) : null;
    setAiFocus(focusText ? { text: focusText, date: summarized!.date } : null);
    const sessions = await listSessions(db, currentUser.id);
    const all = await Promise.all(sessions.map(async (session) => ({ session, swings: await countSessionSwings(db, session.id) })));
    // Hide sessions that were opened but never used.
    setRows(all.filter((r) => r.swings > 0 || r.session.coachNote || r.session.ballCount)
      .sort((a, b) => b.session.date.localeCompare(a.session.date)));
  };
  useEffect(() => { setOpenId(null); void reload(); }, [currentUser.id]);

  if (openId) return <SessionPage sessionId={openId} onBack={() => { setOpenId(null); void reload(); }} />;

  const start = async () => {
    const s = await sessionForDate(db, currentUser.id, localDate(), settings.lastRange);
    setOpenId(s.id);
  };
  const focus = rows?.find((r) => r.session.coachNote);

  return (
    <>
      <h1>練習</h1>
      {relapsed.length > 0 && (
        <section class="card alert">
          <h2>⚠️ 這些問題又出現了</h2>
          {relapsed.map((i) => <p key={i.id} style={{ margin: '4px 0' }}>{i.name}</p>)}
          <p class="muted">之前已經改善過，今天練習時多留意。詳情在「進步」。</p>
        </section>
      )}
      <section class="card">
        <h2>本週重點</h2>
        {focus && (
          <>
            <p class="focus-note">{focus.session.coachNote}</p>
            <p class="muted">教練重點 · {formatDate(focus.session.date)}</p>
          </>
        )}
        {aiFocus && (
          <div style={focus ? { marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)' } : undefined}>
            <CoachText text={aiFocus.text} />
            <p class="muted">AI 教練建議 · {formatDate(aiFocus.date)}</p>
          </div>
        )}
        {!focus && !aiFocus && (
          <p class="muted">還沒有教練重點。練習時記下教練說的話，或請 AI 教練總結練習，下次練習前會顯示在這裡。</p>
        )}
      </section>

      <button class="primary big" onClick={start}>開始今天的練習</button>

      {rows && rows.length > 0 && (
        <>
          <h2 style={{ marginTop: 28 }}>最近的練習</h2>
          {rows.map(({ session: s, swings }) => (
            <button key={s.id} class="session-row card" onClick={() => setOpenId(s.id)}>
              <span>
                <strong>{formatDate(s.date)}</strong>
                <span class="muted"> {s.range}</span>
                <br />
                <span class="muted">
                  {swings} 支揮桿{s.ballCount ? ` · ${s.ballCount} 球` : ''}{s.clubs.length ? ` · ${s.clubs.join(' ')}` : ''}
                </span>
              </span>
              {s.consistency.dtl != null || s.consistency.faceOn != null ? (
                <span class="session-score">
                  <span class="score small">{s.consistency.dtl ?? s.consistency.faceOn}</span>
                  <span class="muted">{consistencyWord((s.consistency.dtl ?? s.consistency.faceOn)!)}</span>
                </span>
              ) : <span class="muted">›</span>}
            </button>
          ))}
        </>
      )}
    </>
  );
}
