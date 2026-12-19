import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { renderSwingVideo } from '../../export/renderVideo';
import { swingSummary } from '../../export/summary';
import type { Shape } from '../../overlay/annotations';
import type { Layer } from '../../overlay/layers';
import { getSession, listIssues } from '../../storage/db';
import type { Swing } from '../../storage/types';
import { useStore } from '../store';
import { useSwingMetrics } from './useSwingMetrics';

type Step =
  | { kind: 'options' }
  | { kind: 'rendering'; progress: number }
  | { kind: 'done'; file: File }
  | { kind: 'error'; message: string };

const SPEEDS = [0.25, 0.5, 1] as const;

/** Make a shareable MP4 with the overlay, plus a text summary for LINE. */
export function ExportSheet({ swing, layers, shapes, onClose }: {
  swing: Swing; layers: ReadonlySet<Layer>; shapes: Shape[]; onClose: () => void;
}) {
  const { db, users } = useStore();
  const owner = users.find((u) => u.id === swing.userId);
  const metrics = useSwingMetrics(swing);
  const [step, setStep] = useState<Step>({ kind: 'options' });
  const [speed, setSpeed] = useState<number>(0.5);
  const [holds, setHolds] = useState(true);
  const [text, setText] = useState('');
  const [date, setDate] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    void (async () => {
      const [session, issues] = await Promise.all([getSession(db, swing.sessionId), listIssues(db, swing.userId)]);
      const d = session?.date ?? new Date(swing.createdAt).toISOString().slice(0, 10);
      setDate(d);
      if (metrics && owner) {
        setText(swingSummary({
          name: owner.name, date: d, club: swing.club, angle: swing.angle, metrics, issues, coachNote: session?.coachNote,
        }));
      }
    })();
    return () => abort.current?.abort();
  }, [swing.id, metrics]);

  const fileUrl = useMemo(() => (step.kind === 'done' ? URL.createObjectURL(step.file) : null), [step]);
  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);

  async function render() {
    abort.current = new AbortController();
    setStep({ kind: 'rendering', progress: 0 });
    try {
      const [, m, d] = date.split('-').map(Number);
      const caption = [owner?.name, swing.club, m && d ? `${m}/${d}` : ''].filter(Boolean).join(' · ');
      const blob = await renderSwingVideo(
        swing, { speed, holdSec: holds ? 0.7 : 0, layers, shapes, caption },
        (progress) => setStep({ kind: 'rendering', progress }), abort.current.signal,
      );
      const name = `golf-${owner?.name ?? 'swing'}-${date || 'clip'}-${swing.club || 'swing'}.mp4`.replace(/\s+/g, '');
      setStep({ kind: 'done', file: new File([blob], name, { type: 'video/mp4' }) });
    } catch (e) {
      if (abort.current?.signal.aborted) return;
      setStep({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  // iOS only opens the share sheet from a direct tap, so these run from buttons.
  async function share(withVideo: boolean) {
    const data: ShareData = withVideo && step.kind === 'done' ? { files: [step.file], text } : { text };
    if (!navigator.share || (withVideo && !navigator.canShare?.(data))) {
      setNotice(withVideo ? '這個瀏覽器不能直接分享影片，請用「下載影片」。' : '這個瀏覽器不能分享，請用「複製文字」。');
      return;
    }
    try {
      await navigator.share(data);
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') setNotice(`分享失敗：${(e as Error).message}`);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('已複製文字');
    } catch {
      setNotice('無法複製，請長按下方文字自行複製。');
    }
  }

  const close = () => { abort.current?.abort(); onClose(); };

  return (
    <div class="sheet" onClick={(e) => { if (e.target === e.currentTarget && step.kind !== 'rendering') close(); }}>
      <div class="sheet-body">
        <h2>分享這支揮桿</h2>

        {step.kind === 'options' && (
          <>
            <p class="muted">影片會包含目前開啟的圖層{shapes.length ? '和你畫的線' : ''}。</p>
            <div class="field">
              <span>播放速度</span>
              <div class="chips">
                {SPEEDS.map((s) => (
                  <button key={s} class={`chip ${speed === s ? 'on' : ''}`} onClick={() => setSpeed(s)}>
                    {s === 1 ? '正常' : `${s}x 慢動作`}
                  </button>
                ))}
              </div>
            </div>
            <label class="toggle">
              <input type="checkbox" checked={holds} onChange={(e) => setHolds(e.currentTarget.checked)} />
              <span>在站位、頂點、擊球、收桿各停一下</span>
            </label>
            <button class="primary" onClick={render}>製作影片</button>
          </>
        )}

        {step.kind === 'rendering' && (
          <>
            <p class="muted">正在製作影片…</p>
            <div class="progress"><div style={{ width: `${Math.round(step.progress * 100)}%` }} /></div>
            <button class="secondary" onClick={close}>取消</button>
          </>
        )}

        {step.kind === 'error' && (
          <>
            <p class="error">影片製作失敗：{step.message}</p>
            <button class="secondary" onClick={() => setStep({ kind: 'options' })}>重試</button>
          </>
        )}

        {step.kind === 'done' && fileUrl && (
          <>
            <video class="export-preview" src={fileUrl} controls playsInline muted loop autoPlay />
            <button class="primary" onClick={() => share(true)}>分享影片＋文字（LINE、相簿…）</button>
            <div class="action-row">
              <a class="secondary center" href={fileUrl} download={step.file.name}>下載影片</a>
              <button class="secondary" onClick={copy}>複製文字</button>
            </div>
            <p class="muted small">LINE 有時只收影片不收文字，可以再貼上複製的文字。</p>
          </>
        )}

        {notice && <p class="notice">{notice}</p>}
        {text && (
          <>
            <h3 class="issue-group">文字摘要</h3>
            <pre class="summary-text">{text}</pre>
            {step.kind !== 'done' && <button class="secondary" onClick={() => share(false)}>只分享文字</button>}
          </>
        )}
        {step.kind !== 'rendering' && <button class="secondary" onClick={close}>關閉</button>}
      </div>
    </div>
  );
}
