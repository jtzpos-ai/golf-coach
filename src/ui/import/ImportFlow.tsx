import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { analyzeClip } from '../../pose/analyzeClip';
import { clipFrames } from '../../pose/clipFrames';
import { detectPhases } from '../../phases/phases';
import { computeMetrics } from '../../metrics/metrics';
import type { Spot } from '../../segment/detect';
import { cutClip, grabFrames } from '../../segment/clip';
import { LONG_VIDEO_SECONDS, NoGolferError, scanLongVideo, videoDuration, type ScanProgress } from '../../segment/scan';
import { localDate, newId, refreshConsistency, saveSwing, sessionForDate } from '../../storage/db';
import type { CameraAngle } from '../../storage/types';
import { useStore } from '../store';

interface Candidate {
  key: string;
  file: File;
  start: number;
  end: number;
  top: number;
  spot: Spot | null;
  thumb: Blob | null;
  thumbUrl: string | null;
  keep: boolean;
}

type Step =
  | { kind: 'scanning'; fileIndex: number; progress: ScanProgress | null }
  | { kind: 'review' }
  | { kind: 'saving'; done: number; total: number; frame: number; frames: number }
  | { kind: 'error'; message: string };

const ANGLES: { id: CameraAngle; label: string }[] = [
  { id: 'dtl', label: '後方' },
  { id: 'faceOn', label: '正面' },
];

function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/** Keep the screen awake while we work; iOS suspends pages when it locks. */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock.request('screen').then((l) => { lock = l; }).catch(() => {});
    return () => void lock?.release();
  }, [active]);
}

export function ImportFlow({ files, date: sessionDate, onClose }: {
  files: File[];
  /** Practice date to file the swings under; defaults to the video's date. */
  date?: string;
  onClose: (saved: number) => void;
}) {
  const { db, users, currentUser } = useStore();
  const [step, setStep] = useState<Step>({ kind: 'scanning', fileIndex: 0, progress: null });
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [userId, setUserId] = useState(currentUser.id);
  const [angle, setAngle] = useState<CameraAngle>('dtl');
  const [club, setClub] = useState(currentUser.clubs[0] ?? '');
  const abort = useRef(new AbortController());

  useWakeLock(step.kind === 'scanning' || step.kind === 'saving');

  const user = users.find((u) => u.id === userId) ?? currentUser;
  const date = useMemo(() => sessionDate ?? localDate(new Date(files[0]?.lastModified ?? Date.now())), [files, sessionDate]);

  // Scan every file, then show the review list.
  useEffect(() => {
    const signal = abort.current.signal;
    (async () => {
      const found: Candidate[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setStep({ kind: 'scanning', fileIndex: i, progress: null });
        const duration = await videoDuration(file);
        if (duration < LONG_VIDEO_SECONDS) {
          found.push({ key: newId(), file, start: 0, end: duration, top: duration / 2, spot: null, thumb: null, thumbUrl: null, keep: true });
          continue;
        }
        const result = await scanLongVideo(file, (progress) => setStep({ kind: 'scanning', fileIndex: i, progress }), signal);
        for (const s of result.swings) {
          found.push({ key: newId(), file, start: s.start, end: s.end, top: s.top, spot: result.spot, thumb: null, thumbUrl: null, keep: true });
        }
      }
      // Thumbnails, one decoder pass per file.
      for (const file of files) {
        const mine = found.filter((c) => c.file === file);
        const thumbs = await grabFrames(file, mine.map((c) => c.top), 320);
        mine.forEach((c, i) => {
          c.thumb = thumbs[i];
          c.thumbUrl = thumbs[i] ? URL.createObjectURL(thumbs[i]!) : null;
        });
      }
      setCandidates(found);
      setStep({ kind: 'review' });
    })().catch((e: unknown) => {
      if (signal.aborted) return;
      const message = e instanceof NoGolferError
        ? '影片中找不到站在打擊位置的人。請確認全身入鏡。'
        : describeError('分析失敗', e);
      setStep({ kind: 'error', message });
    });
    return () => abort.current.abort();
  }, [files]);

  useEffect(() => () => candidates.forEach((c) => c.thumbUrl && URL.revokeObjectURL(c.thumbUrl)), [candidates]);

  const kept = candidates.filter((c) => c.keep);

  async function save() {
    const signal = abort.current.signal;
    try {
      const session = await sessionForDate(db, user.id, date);
      for (let i = 0; i < kept.length; i++) {
        const c = kept[i];
        setStep({ kind: 'saving', done: i, total: kept.length, frame: 0, frames: 1 });
        const video = await cutClip(c.file, c.start, c.end, signal);
        const pose = await analyzeClip(video, c.spot, (frame, frames) =>
          setStep({ kind: 'saving', done: i, total: kept.length, frame, frames }), signal);
        const frames = clipFrames(pose);
        const phases = detectPhases(frames);
        const metrics = phases
          ? computeMetrics(frames, phases, { angle, handedness: user.handedness, heightCm: user.heightCm, aspect: pose.aspect })
          : null;
        await saveSwing(db, {
          id: newId(), sessionId: session.id, userId: user.id, angle, club,
          video, thumbnail: c.thumb, keyframes: [], pose,
          source: { name: c.file.name, start: c.start, end: c.end },
          phases, metrics, createdAt: Date.now() + i,
        });
      }
      await refreshConsistency(db, session.id);
      onClose(kept.length);
    } catch (e) {
      if (!signal.aborted) setStep({ kind: 'error', message: describeError('儲存失敗', e) });
    }
  }

  const cancel = () => { abort.current.abort(); onClose(0); };

  return (
    <div class="sheet">
      <div class="sheet-body">
        {step.kind === 'scanning' && (
          <>
            <h2>正在找出每一次揮桿…</h2>
            <p class="muted">
              {files.length > 1 && `第 ${step.fileIndex + 1}／${files.length} 支影片 · `}
              {step.progress?.phase === 'fine' ? '確認揮桿' : '快速掃描'}
            </p>
            <Progress value={step.progress ? step.progress.done / step.progress.total : 0} />
            <p class="muted">
              {step.progress?.etaSeconds != null ? `大約還要 ${fmtTime(step.progress.etaSeconds)}` : '準備中…'}
              <br />請保持畫面開啟，不要切換到其他 App。
            </p>
            <button class="secondary" onClick={cancel}>取消</button>
          </>
        )}

        {step.kind === 'review' && (
          <>
            <h2>找到 {candidates.length} 次揮桿</h2>
            <p class="muted">點縮圖可以取消不要的（例如空揮）。</p>
            <div class="thumb-grid">
              {candidates.map((c) => (
                <button
                  key={c.key}
                  class={`thumb ${c.keep ? '' : 'off'}`}
                  onClick={() => setCandidates(candidates.map((x) => (x === c ? { ...x, keep: !x.keep } : x)))}
                >
                  {c.thumbUrl ? <img src={c.thumbUrl} alt="" /> : <div class="thumb-empty" />}
                  <span class="thumb-time">{fmtTime(c.top)}</span>
                  <span class="thumb-check">{c.keep ? '✓' : ''}</span>
                </button>
              ))}
            </div>

            <div class="field">
              <span>這些揮桿是誰的？</span>
              <div class="chips">
                {users.map((u) => (
                  <button key={u.id} class={`chip ${u.id === userId ? 'on' : ''}`}
                    onClick={() => { setUserId(u.id); setClub(u.clubs[0] ?? ''); }}>{u.name}</button>
                ))}
              </div>
            </div>
            <div class="field">
              <span>拍攝角度</span>
              <div class="chips">
                {ANGLES.map((a) => (
                  <button key={a.id} class={`chip ${a.id === angle ? 'on' : ''}`} onClick={() => setAngle(a.id)}>{a.label}</button>
                ))}
              </div>
            </div>
            <div class="field">
              <span>球桿</span>
              <div class="chips">
                {user.clubs.map((c) => (
                  <button key={c} class={`chip ${c === club ? 'on' : ''}`} onClick={() => setClub(c)}>{c}</button>
                ))}
              </div>
            </div>
            <p class="muted">練習日期：{date}</p>

            <button class="primary" disabled={!kept.length} onClick={save}>
              儲存並分析 {kept.length} 支揮桿
            </button>
            <button class="secondary" onClick={cancel}>取消</button>
          </>
        )}

        {step.kind === 'saving' && (
          <>
            <h2>分析第 {step.done + 1}／{step.total} 支揮桿</h2>
            <Progress value={(step.done + Math.min(1, step.frame / step.frames)) / step.total} />
            <p class="muted">請保持畫面開啟。</p>
            <button class="secondary" onClick={cancel}>取消</button>
          </>
        )}

        {step.kind === 'error' && (
          <>
            <h2>出了點問題</h2>
            <p class="error">{step.message}</p>
            <p class="muted">如果影片很長，可以先在「照片」App 裁短一點再匯入。</p>
            <button class="primary" onClick={() => onClose(0)}>關閉</button>
          </>
        )}
      </div>
    </div>
  );
}

function Progress({ value }: { value: number }) {
  return (
    <div class="progress"><div style={{ width: `${Math.round(Math.min(1, value) * 100)}%` }} /></div>
  );
}

/** Plain-language messages for the failures spec §10 lists. */
function describeError(prefix: string, e: unknown): string {
  const name = (e as { name?: string })?.name;
  const text = e instanceof Error ? e.message : String(e);
  if (name === 'QuotaExceededError' || /quota/i.test(text)) {
    return '手機空間不足。請到「設定 → 儲存空間」刪除舊影片，或清出 iPhone 的空間後再試。';
  }
  if (/unsupported|not supported|no video track|影片裡沒有畫面軌|decode|codec|format/i.test(text)) {
    return `這支影片的格式無法讀取。請用 iPhone 內建相機拍的影片（.MOV 或 .MP4）。（${text}）`;
  }
  return `${prefix}：${text}`;
}
