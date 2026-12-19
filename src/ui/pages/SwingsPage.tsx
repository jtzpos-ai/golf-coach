import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { deleteSwing, listAllSwings, listSwings } from '../../storage/db';
import type { Swing } from '../../storage/types';
import { ImportFlow } from '../import/ImportFlow';
import { SwingCompare } from '../swing/SwingCompare';
import { SwingViewer } from '../swing/SwingViewer';
import { useStore } from '../store';

export function SwingsPage() {
  const { db, users, currentUser, saveUser } = useStore();
  const [swings, setSwings] = useState<Swing[] | null>(null);
  const [importing, setImporting] = useState<File[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [comparing, setComparing] = useState<Swing[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = () => listSwings(db, currentUser.id).then(setSwings);
  useEffect(() => { setOpenId(null); setComparing(null); void reload(); }, [currentUser.id]);

  const open = swings?.find((s) => s.id === openId);
  if (open && comparing) {
    return <SwingCompare swing={open} candidates={comparing} onBack={() => setComparing(null)} />;
  }
  if (open) {
    return (
      <SwingViewer
        swing={open}
        onBack={() => setOpenId(null)}
        onCompare={async () => setComparing(await listAllSwings(db))}
        onDelete={async () => {
          await deleteSwing(db, open.id);
          // A deleted swing can't stay anyone's benchmark.
          for (const u of users) {
            if (u.bestSwingIds[open.angle] === open.id) {
              const bestSwingIds = { ...u.bestSwingIds };
              delete bestSwingIds[open.angle];
              await saveUser({ ...u, bestSwingIds });
            }
          }
          setOpenId(null);
          void reload();
        }}
      />
    );
  }

  return (
    <>
      <h1>揮桿</h1>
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
      <button class="primary big" onClick={() => fileRef.current?.click()}>＋ 從相簿匯入影片</button>
      <p class="muted center">可以匯入整段練習的長影片，App 會自動找出每一次揮桿。</p>
      {notice && <p class="notice">{notice}</p>}

      {swings === null ? (
        <p class="muted">載入中…</p>
      ) : swings.length === 0 ? (
        <section class="card"><p class="muted">{currentUser.name} 還沒有揮桿影片。</p></section>
      ) : (
        <SwingGrid swings={swings} bestIds={new Set(Object.values(currentUser.bestSwingIds))} onOpen={setOpenId} />
      )}

      {importing && (
        <ImportFlow
          files={importing}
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

function SwingGrid({ swings, bestIds, onOpen }: { swings: Swing[]; bestIds: Set<string | undefined>; onOpen: (id: string) => void }) {
  const urls = useMemo(
    () => new Map(swings.map((s) => [s.id, s.thumbnail ? URL.createObjectURL(s.thumbnail) : null])),
    [swings],
  );
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);

  return (
    <div class="thumb-grid">
      {swings.map((s) => (
        <button key={s.id} class="thumb" onClick={() => onOpen(s.id)}>
          {urls.get(s.id) ? <img src={urls.get(s.id)!} alt="" /> : <div class="thumb-empty" />}
          <span class="thumb-time">{bestIds.has(s.id) ? '⭐ ' : ''}{s.club}</span>
        </button>
      ))}
    </div>
  );
}
