import { useEffect, useRef, useState } from 'preact/hooks';
import { consistency, MIN_SWINGS, type ConsistencyResult } from '../../consistency/consistency';
import { METRICS } from '../../metrics/definitions';
import { getSession, listSessionSwings, refreshIssues, saveSession } from '../../storage/db';
import { problemsFor } from '../../metrics/thresholds';
import type { CameraAngle, Session, Swing } from '../../storage/types';
import { ImportFlow } from '../import/ImportFlow';
import { SwingDetail, SwingGrid } from '../swing/SwingDetail';
import { AutoSaveField } from '../AutoSaveField';
import { CoachPanel } from '../coach/CoachPanel';
import { sessionRequest } from '../coach/requests';
import { useStore } from '../store';

const ANGLE_LABEL: Record<CameraAngle, string> = { dtl: '後方', faceOn: '正面' };

export function formatDate(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  const wd = '日一二三四五六'[new Date(`${date}T12:00:00`).getDay()];
  return `${m}/${d}（${wd}）`;
}

export function SessionPage({ sessionId, onBack }: { sessionId: string; onBack: () => void }) {
  const { db, currentUser, updateSettings } = useStore();
  const [session, setSession] = useState<Session | null>(null);
  const [swings, setSwings] = useState<Swing[]>([]);
  const [importing, setImporting] = useState<File[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = async () => {
    setSession((await getSession(db, sessionId)) ?? null);
    setSwings(await listSessionSwings(db, sessionId));
  };
  useEffect(() => { void reload(); }, [sessionId]);

  if (!session) return <p class="muted">載入中…</p>;

  const save = async (patch: Partial<Session>) => {
    const next = { ...session, ...patch };
    setSession(next);
    await saveSession(db, next);
  };

  const open = swings.find((s) => s.id === openId);
  if (open) {
    return <SwingDetail swing={open} onBack={() => setOpenId(null)} onDeleted={() => { setOpenId(null); void reload(); }} />;
  }

  const angles = (['dtl', 'faceOn'] as const).filter((a) => swings.some((s) => s.angle === a));

  return (
    <>
      <button class="link" onClick={onBack}>‹ 練習</button>
      <h1>{formatDate(session.date)} 練習</h1>

      <section class="card">
        <label class="field">
          <span>練習場</span>
          <AutoSaveField
            value={session.range}
            placeholder="例如：大直練習場"
            onCommit={(range) => { void save({ range }); void updateSettings({ lastRange: range }); }}
          />
        </label>
        <div class="field">
          <span>球桿</span>
          <div class="chips">
            {currentUser.clubs.map((c) => (
              <button
                key={c}
                class={`chip ${session.clubs.includes(c) ? 'on' : ''}`}
                onClick={() => save({
                  clubs: session.clubs.includes(c)
                    ? session.clubs.filter((x) => x !== c)
                    : currentUser.clubs.filter((x) => x === c || session.clubs.includes(x)),
                })}
              >{c}</button>
            ))}
          </div>
        </div>
        <label class="field">
          <span>球數</span>
          <AutoSaveField
            type="number"
            value={session.ballCount?.toString() ?? ''}
            placeholder="例如：100"
            onCommit={(v) => save({ ballCount: v ? Math.max(0, Math.round(Number(v))) : null })}
          />
        </label>
        <label class="field">
          <span>教練重點</span>
          <AutoSaveField
            multiline
            value={session.coachNote}
            placeholder="教練今天說了什麼？例如：上桿時右膝不要打直"
            onCommit={(coachNote) => save({ coachNote })}
          />
        </label>
        {session.coachNote && <PinIssue session={session} />}
      </section>

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = '';
          if (files.length) setImporting(files);
        }}
      />
      <button class="primary big" onClick={() => fileRef.current?.click()}>＋ 匯入這次的影片</button>
      {notice && <p class="notice">{notice}</p>}

      {swings.length > 0 && (
        <>
          <h2 style={{ marginTop: 18 }}>這次的揮桿（{swings.length} 支）</h2>
          <SwingGrid swings={swings} bestIds={new Set(Object.values(currentUser.bestSwingIds))} onOpen={setOpenId} />
        </>
      )}

      {angles.map((a) => (
        <ConsistencyCard
          key={a}
          title={angles.length > 1 ? `一致性（${ANGLE_LABEL[a]}）` : '一致性'}
          count={swings.filter((s) => s.angle === a).length}
          result={consistency(swings.filter((s) => s.angle === a && s.metrics).map((s) => s.metrics!))}
        />
      ))}

      {swings.length > 0 && (
        <CoachPanel
          target={{ kind: 'session', id: session.id }}
          title="AI 教練練習總結"
          buttonLabel="請 AI 教練總結這次練習"
          build={() => sessionRequest(db, session, currentUser)}
          onSaved={(reply) => save({ aiSummaryId: reply.id })}
        />
      )}

      {importing && (
        <ImportFlow
          files={importing}
          date={session.date}
          onClose={(saved) => {
            setImporting(null);
            if (saved) setNotice(`已儲存 ${saved} 支揮桿`);
            void reload();
          }}
        />
      )}
    </>
  );
}

export function consistencyWord(score: number): string {
  return score >= 80 ? '很穩定' : score >= 60 ? '還算穩定' : score >= 40 ? '有些起伏' : '起伏很大';
}

function ConsistencyCard({ title, count, result }: { title: string; count: number; result: ConsistencyResult | null }) {
  return (
    <section class="card">
      <h2>{title}</h2>
      {!result ? (
        <p class="muted">同一個角度至少要 {MIN_SWINGS} 支揮桿才能計算（目前 {count} 支）。</p>
      ) : (
        <>
          <div class="score-row">
            <span class="score">{result.score}</span>
            <span>
              <strong>{consistencyWord(result.score)}</strong>
              <span class="muted"> · {result.swings} 支揮桿，滿分 100</span>
            </span>
          </div>
          <p class="muted">每支揮桿之間差最多的：</p>
          {result.metrics.slice(0, 3).map((m) => {
            const d = METRICS[m.id];
            return (
              <div key={m.id} class="spread-row">
                <span>{d.label}</span>
                <span class="muted">每支差約 ±{d.unit === 's' ? m.sd.toFixed(2) : Number(m.sd.toFixed(1))}{d.unit === ':1' ? '' : d.unit}</span>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

/** Pin this session's coach note to a measurable problem so it gets tracked. */
function PinIssue({ session }: { session: Session }) {
  const { db, currentUser, saveUser } = useStore();
  const [picking, setPicking] = useState(false);
  const [angle, setAngle] = useState<CameraAngle>('dtl');
  const pins = currentUser.issuePins ?? [];
  const mine = pins.filter((p) => p.sessionId === session.id);
  const nameOf = (key: string) => {
    const [a] = key.split(':') as [CameraAngle];
    return problemsFor(a).find((p) => p.key === key)?.bound.name ?? key;
  };
  const setPins = async (next: typeof pins) => {
    await saveUser({ ...currentUser, issuePins: next });
    await refreshIssues(db, currentUser.id);
  };

  return (
    <div class="field">
      {mine.map((p) => (
        <div key={p.key} class="spread-row" style={{ borderTop: 0 }}>
          <span>📌 已追蹤：{nameOf(p.key)}</span>
          <button class="link" style={{ fontSize: 15 }} onClick={() => setPins(pins.filter((x) => x.key !== p.key))}>取消</button>
        </div>
      ))}
      {!picking ? (
        <button class="secondary" style={{ marginTop: 0 }} onClick={() => setPicking(true)}>📌 把教練重點變成追蹤的問題</button>
      ) : (
        <div class="card" style={{ marginBottom: 0 }}>
          <p class="muted" style={{ marginTop: 0 }}>教練說的對應到哪一項？之後每次練習都會追蹤它。</p>
          <div class="chips" style={{ marginBottom: 10 }}>
            {(['dtl', 'faceOn'] as const).map((a) => (
              <button key={a} class={`chip ${angle === a ? 'on' : ''}`} onClick={() => setAngle(a)}>{ANGLE_LABEL[a]}拍</button>
            ))}
          </div>
          <div class="chips">
            {problemsFor(angle).map((p) => (
              <button
                key={p.key}
                class={`chip ${pins.some((x) => x.key === p.key) ? 'on' : ''}`}
                onClick={async () => {
                  await setPins([...pins.filter((x) => x.key !== p.key),
                    { key: p.key, note: session.coachNote, sessionId: session.id, date: session.date }]);
                  setPicking(false);
                }}
              >{p.bound.name}</button>
            ))}
          </div>
          <button class="secondary" onClick={() => setPicking(false)}>取消</button>
        </div>
      )}
    </div>
  );
}
