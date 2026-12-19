import { useEffect, useRef, useState } from 'preact/hooks';
import { consistency, MIN_SWINGS, type ConsistencyResult } from '../../consistency/consistency';
import { METRICS } from '../../metrics/definitions';
import { getSession, listSessionSwings, saveSession } from '../../storage/db';
import type { CameraAngle, Session, Swing } from '../../storage/types';
import { ImportFlow } from '../import/ImportFlow';
import { SwingDetail, SwingGrid } from '../swing/SwingDetail';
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
          <TextField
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
          <TextField
            type="number"
            value={session.ballCount?.toString() ?? ''}
            placeholder="例如：100"
            onCommit={(v) => save({ ballCount: v ? Math.max(0, Math.round(Number(v))) : null })}
          />
        </label>
        <label class="field">
          <span>教練重點</span>
          <TextField
            multiline
            value={session.coachNote}
            placeholder="教練今天說了什麼？例如：上桿時右膝不要打直"
            onCommit={(coachNote) => save({ coachNote })}
          />
        </label>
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

/** Text input that saves on blur, so typing doesn't write to the database per keystroke. */
function TextField({ value, onCommit, multiline, ...rest }: {
  value: string; onCommit: (v: string) => void; multiline?: boolean; placeholder?: string; type?: 'text' | 'number';
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const props = {
    value: draft,
    placeholder: rest.placeholder,
    onInput: (e: Event) => setDraft((e.currentTarget as HTMLInputElement).value),
    onBlur: () => { const v = draft.trim(); if (v !== value) onCommit(v); },
  };
  return multiline
    ? <textarea rows={3} {...props} />
    : rest.type === 'number'
      ? <input type="number" inputMode="numeric" {...props} />
      : <input type="text" {...props} />;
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
