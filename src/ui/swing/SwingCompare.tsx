import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatMetric, METRICS } from '../../metrics/definitions';
import type { Layer } from '../../overlay/layers';
import { progressToTime } from '../../phases/sync';
import type { Swing } from '../../storage/types';
import { useStore } from '../store';
import { SwingStage } from './SwingStage';
import { metricIdsFor, PHASES } from './SwingViewer';
import { useSwingMetrics } from './useSwingMetrics';

const LAYERS: ReadonlySet<Layer> = new Set<Layer>(['skeleton', 'hands', 'handLevel']);
const SPEEDS = [0.25, 0.5, 1];

interface Props {
  swing: Swing;
  /** Swings that can be compared against (same camera angle, any user). */
  candidates: Swing[];
  onBack: () => void;
}

export function SwingCompare({ swing, candidates, onBack }: Props) {
  const { users } = useStore();
  const [other, setOther] = useState<Swing | null>(null);
  const bestIds = new Set(users.map((u) => u.bestSwingIds[swing.angle]).filter(Boolean));
  const options = useMemo(
    () => candidates
      .filter((s) => s.id !== swing.id && s.angle === swing.angle && s.phases)
      .sort((a, b) => Number(bestIds.has(b.id)) - Number(bestIds.has(a.id))),
    [candidates, swing],
  );

  if (!swing.phases) {
    return (
      <>
        <button class="link" onClick={onBack}>‹ 返回</button>
        <p class="muted">這支揮桿沒有偵測到完整的揮桿階段，無法比較。</p>
      </>
    );
  }
  if (!other) {
    return (
      <>
        <div class="viewer-head"><button class="link" onClick={onBack}>‹ 返回</button></div>
        <h2>要跟哪一支比較？</h2>
        {options.length === 0 && <p class="muted">還沒有其他同角度的揮桿可以比較。</p>}
        <ThumbPicker swings={options} bestIds={bestIds} onPick={setOther} />
      </>
    );
  }
  return <ComparePlayer a={swing} b={other} onBack={() => setOther(null)} />;
}

function ThumbPicker({ swings, bestIds, onPick }: { swings: Swing[]; bestIds: Set<string | undefined>; onPick: (s: Swing) => void }) {
  const { users } = useStore();
  const urls = useMemo(() => new Map(swings.map((s) => [s.id, s.thumbnail ? URL.createObjectURL(s.thumbnail) : null])), [swings]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  return (
    <div class="thumb-grid">
      {swings.map((s) => (
        <button key={s.id} class="thumb" onClick={() => onPick(s)}>
          {urls.get(s.id) ? <img src={urls.get(s.id)!} alt="" /> : <div class="thumb-empty" />}
          <span class="thumb-time">
            {bestIds.has(s.id) ? '⭐ ' : ''}{users.find((u) => u.id === s.userId)?.name} · {s.club}
          </span>
        </button>
      ))}
    </div>
  );
}

export function ComparePlayer({ a, b, onBack, labels = ['這支', '比較'] }: {
  a: Swing; b: Swing; onBack: () => void; labels?: [string, string];
}) {
  const { users } = useStore();
  const videos = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const [progress, setProgress] = useState(0); // 0 = address … 3 = finish
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(0.25);
  const ma = useSwingMetrics(a), mb = useSwingMetrics(b);
  const name = (s: Swing) => users.find((u) => u.id === s.userId)?.name ?? '';

  // Both videos follow the shared swing progress.
  useEffect(() => {
    const [va, vb] = videos.current;
    if (va && a.phases) va.currentTime = progressToTime(a.phases, progress);
    if (vb && b.phases) vb.currentTime = progressToTime(b.phases, progress);
  }, [progress]);

  // Playback: advance progress at the speed swing A would play at.
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setProgress((p) => {
        const seg = Math.min(2, Math.floor(p));
        const keys = ['address', 'top', 'impact', 'finish'] as const;
        const segDur = Math.max(0.05, a.phases![keys[seg + 1]] - a.phases![keys[seg]]);
        const next = p + (dt * speed) / segDur;
        if (next >= 3) { setPlaying(false); return 3; }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed]);

  return (
    <>
      <div class="viewer-head">
        <button class="link" onClick={onBack}>‹ 換一支</button>
        <span class="muted">依揮桿階段同步</span>
      </div>
      <div class="compare-grid">
        {[a, b].map((s, i) => (
          <div key={s.id}>
            <div class="compare-label">{labels[i]}：{name(s)} · {s.club}</div>
            <SwingStage swing={s} layers={LAYERS} maxVh={52} onVideo={(v) => { videos.current[i] = v; v?.pause(); }} />
          </div>
        ))}
      </div>

      <input
        class="scrubber"
        type="range"
        min={0}
        max={300}
        value={Math.round(progress * 100)}
        onInput={(e) => { setPlaying(false); setProgress(Number(e.currentTarget.value) / 100); }}
      />
      <div class="phase-bar">
        {PHASES.map((p, i) => (
          <button key={p.key} onClick={() => { setPlaying(false); setProgress(i); }}>{p.label}</button>
        ))}
      </div>
      <div class="controls">
        <button class="play" onClick={() => { if (progress >= 3) setProgress(0); setPlaying(!playing); }}>{playing ? '⏸' : '▶️'}</button>
      </div>
      <div class="chips center-row">
        {SPEEDS.map((s) => (
          <button key={s} class={`chip ${s === speed ? 'on' : ''}`} onClick={() => setSpeed(s)}>{s}x</button>
        ))}
      </div>

      {ma && mb && (
        <section class="card metrics">
          <h2>數據比較</h2>
          <div class="metric-row compare-head"><span /><span>{labels[0]}</span><span>{labels[1]}</span></div>
          {metricIdsFor(a.angle).filter((id) => ma[id] && mb[id]).map((id) => (
            <div key={id} class="metric">
              <div class="metric-row compare-row">
                <span>{METRICS[id].label}</span>
                <strong>{formatMetric(id, ma[id]!.value)}</strong>
                <strong>{formatMetric(id, mb[id]!.value)}</strong>
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
