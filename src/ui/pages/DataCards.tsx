import { useEffect, useMemo, useState } from 'preact/hooks';
import { grabFrames } from '../../segment/clip';
import { BackupFormatError, inspectBackup, packBackup, readAll, restoreAll, unpackBackup, type BackupInfo } from '../../storage/backup';
import { localDate } from '../../storage/db';
import { dropSessionVideos, sessionsWithVideos, type SessionVideos } from '../../storage/videos';
import { formatDate } from '../practice/SessionPage';
import { useStore } from '../store';

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;

/** Space used, and deleting old videos while keeping the data. */
export function StorageCard() {
  const { db, users } = useStore();
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [list, setList] = useState<SessionVideos[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    const est = await navigator.storage?.estimate?.();
    if (est) setUsage({ used: est.usage ?? 0, quota: est.quota ?? 0 });
    setPersisted((await navigator.storage?.persisted?.()) ?? null);
    setList(await sessionsWithVideos(db));
  };
  useEffect(() => { void load(); }, []);

  const name = (userId: string) => users.find((u) => u.id === userId)?.name ?? '';
  const pickedBytes = useMemo(() => list.filter((x) => picked.has(x.session.id)).reduce((n, x) => n + x.bytes, 0), [list, picked]);
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id); else next.add(id);
    setPicked(next); setConfirming(false);
  };
  const pickOlderThan = (days: number) => {
    const cutoff = localDate(new Date(Date.now() - days * 86400_000));
    setPicked(new Set(list.filter((x) => x.session.date < cutoff).map((x) => x.session.id)));
    setConfirming(false);
  };

  async function drop() {
    setConfirming(false);
    setProgress('準備中…');
    try {
      const freed = await dropSessionVideos(
        db, [...picked],
        async (s) => {
          const p = s.phases!;
          const frames = await grabFrames(s.video!, [p.address, p.top, p.impact, p.finish], 720);
          return frames.every(Boolean) ? (frames as Blob[]) : [];
        },
        (done, total) => setProgress(`正在保留關鍵畫面並刪除影片…（${done}／${total}）`),
      );
      setNotice(`已刪除影片，釋放約 ${mb(freed)}。數據、問題追蹤和關鍵畫面都還在。`);
      setPicked(new Set());
    } catch (e) {
      setNotice(`刪除時出錯：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setProgress(null);
      await load();
    }
  }

  return (
    <section class="card">
      <h2>儲存空間</h2>
      <p>{usage ? `已使用 ${mb(usage.used)}（這支手機可用約 ${(usage.quota / 1024 ** 3).toFixed(1)} GB）` : '計算中…'}</p>
      {persisted === false && <p class="muted small">⚠️ 資料尚未設為永久保存。加入主畫面後再開啟，可以降低被 Safari 清掉的機會；也請定期備份。</p>}

      <h3 class="issue-group">舊影片</h3>
      {list.length === 0 ? <p class="muted">目前沒有存著的影片。</p> : (
        <>
          <p class="muted small">刪除影片後，數據、問題追蹤和四個關鍵畫面都會保留，只是不能再播放和匯出影片。</p>
          <div class="chips">
            <button class="chip" onClick={() => pickOlderThan(30)}>選 30 天前的</button>
            <button class="chip" onClick={() => pickOlderThan(90)}>選 90 天前的</button>
            {picked.size > 0 && <button class="chip" onClick={() => setPicked(new Set())}>取消選取</button>}
          </div>
          {list.map((x) => (
            <label key={x.session.id} class="toggle video-row">
              <input type="checkbox" checked={picked.has(x.session.id)} onChange={() => toggle(x.session.id)} disabled={!!progress} />
              <span>{formatDate(x.session.date)} · {name(x.session.userId)}</span>
              <span class="muted">{x.videos} 支 · {mb(x.bytes)}</span>
            </label>
          ))}
          {progress ? <p class="muted">{progress}</p> : picked.size > 0 && (
            confirming ? (
              <div class="action-row">
                <button class="danger" onClick={drop}>確定刪除 {mb(pickedBytes)} 的影片</button>
                <button class="secondary" onClick={() => setConfirming(false)}>取消</button>
              </div>
            ) : <button class="secondary" onClick={() => setConfirming(true)}>刪除所選練習的影片（{mb(pickedBytes)}）</button>
          )}
        </>
      )}
      {notice && <p class="notice">{notice}</p>}
    </section>
  );
}

type Restore =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'confirm'; file: File; info: BackupInfo }
  | { kind: 'restoring' }
  | { kind: 'error'; message: string };

/** Export everything to one file (to iCloud Drive via the share sheet) and restore from it. */
export function BackupCard() {
  const { db } = useStore();
  const [withVideos, setWithVideos] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [restore, setRestore] = useState<Restore>({ kind: 'idle' });
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  async function make() {
    setBusy(true); setNotice(null); setFile(null);
    try {
      const blob = packBackup(await readAll(db), withVideos);
      setFile(new File([blob], `golf-coach-${localDate()}${withVideos ? '-含影片' : ''}.golfbackup`, { type: 'application/octet-stream' }));
    } catch (e) {
      setNotice(`備份失敗：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    if (!file) return;
    const data = { files: [file] };
    if (!navigator.canShare?.(data)) { setNotice('這個瀏覽器不能直接分享檔案，請用「下載」。'); return; }
    try {
      await navigator.share(data);
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') setNotice(`分享失敗：${(e as Error).message}`);
    }
  }

  async function pick(f: File | undefined) {
    if (!f) return;
    setRestore({ kind: 'checking' });
    try {
      setRestore({ kind: 'confirm', file: f, info: await inspectBackup(f) });
    } catch (e) {
      setRestore({ kind: 'error', message: e instanceof BackupFormatError ? e.message : `無法讀取：${(e as Error).message}` });
    }
  }

  async function doRestore(f: File) {
    setRestore({ kind: 'restoring' });
    try {
      await restoreAll(db, await unpackBackup(f));
      location.reload();
    } catch (e) {
      const quota = (e as DOMException).name === 'QuotaExceededError';
      setRestore({ kind: 'error', message: quota ? '手機空間不足，請先清出空間，或改用不含影片的備份。' : `還原失敗：${(e as Error).message}（原本的資料沒有變動）` });
    }
  }

  return (
    <section class="card">
      <h2>備份與還原</h2>
      <p class="muted small">資料只存在這支手機的 Safari 裡。建議每個月備份一次，存到 iCloud 雲碟（分享選單 →「儲存到檔案」）。</p>
      <label class="toggle">
        <input type="checkbox" checked={withVideos} onChange={(e) => { setWithVideos(e.currentTarget.checked); setFile(null); }} />
        <span>包含影片（檔案會大很多）</span>
      </label>
      {!file ? (
        <button class="primary" onClick={make} disabled={busy}>{busy ? '製作中…' : '製作備份檔'}</button>
      ) : (
        <>
          <p>備份檔已準備好：{mb(file.size)}</p>
          <div class="action-row">
            <button class="primary" onClick={share}>分享／儲存到檔案</button>
            {url && <a class="secondary center" href={url} download={file.name}>下載</a>}
          </div>
        </>
      )}
      {notice && <p class="notice">{notice}</p>}

      <h3 class="issue-group">從備份還原</h3>
      {restore.kind === 'confirm' ? (
        <>
          <p>
            {new Date(restore.info.createdAt).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })} 的備份：
            {restore.info.sessions} 次練習、{restore.info.swings} 支揮桿{restore.info.includesVideos ? `（含 ${restore.info.videos} 支影片）` : '（不含影片）'}
          </p>
          <p class="error">還原會取代這支手機上目前的所有資料。</p>
          <div class="action-row">
            <button class="danger" onClick={() => doRestore(restore.file)}>確定還原</button>
            <button class="secondary" onClick={() => setRestore({ kind: 'idle' })}>取消</button>
          </div>
        </>
      ) : restore.kind === 'checking' || restore.kind === 'restoring' ? (
        <p class="muted">{restore.kind === 'checking' ? '讀取備份檔…' : '還原中，請不要關閉 App…'}</p>
      ) : (
        <>
          <label class="secondary file-button">
            選擇備份檔
            <input type="file" hidden onChange={(e) => { void pick(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
          </label>
          {restore.kind === 'error' && <p class="error">{restore.message}</p>}
        </>
      )}
    </section>
  );
}
