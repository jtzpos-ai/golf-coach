import { useEffect, useRef, useState } from 'preact/hooks';
import { listSwings } from '../../storage/db';
import type { Swing } from '../../storage/types';
import { GuideLink } from '../FilmingGuide';
import { ImportFlow } from '../import/ImportFlow';
import { SwingDetail, SwingGrid } from '../swing/SwingDetail';
import { useStore } from '../store';

export function SwingsPage() {
  const { db, currentUser } = useStore();
  const [swings, setSwings] = useState<Swing[] | null>(null);
  const [importing, setImporting] = useState<File[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = () => listSwings(db, currentUser.id).then(setSwings);
  useEffect(() => { setOpenId(null); void reload(); }, [currentUser.id]);

  const open = swings?.find((s) => s.id === openId);
  if (open) {
    return <SwingDetail swing={open} onBack={() => setOpenId(null)} onDeleted={() => { setOpenId(null); void reload(); }} />;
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
      <GuideLink />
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
