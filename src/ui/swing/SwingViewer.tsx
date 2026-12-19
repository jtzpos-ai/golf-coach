import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { drawOverlay, LAYERS, SEGMENT_COLORS, type Layer } from '../../overlay/layers';
import type { Swing } from '../../storage/types';
import { computeMetrics, type MetricId } from '../../metrics/metrics';
import { formatMetric, METRICS } from '../../metrics/definitions';
import { clipFrames } from '../../pose/clipFrames';
import { useStore } from '../store';

const SPEEDS = [0.25, 0.5, 1];
const PHASES = [
  { key: 'address', label: '站位' },
  { key: 'top', label: '頂點' },
  { key: 'impact', label: '擊球' },
  { key: 'finish', label: '收桿' },
] as const;

export function SwingViewer({ swing, onBack, onDelete }: { swing: Swing; onBack: () => void; onDelete: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [speed, setSpeed] = useState(0.25);
  const [playing, setPlaying] = useState(false);
  const [layers, setLayers] = useState<ReadonlySet<Layer>>(new Set<Layer>(['skeleton', 'hands', 'reference']));
  const toggleLayer = (id: Layer) => {
    const next = new Set(layers);
    if (next.has(id)) next.delete(id); else next.add(id);
    setLayers(next);
  };
  const url = useMemo(() => (swing.video ? URL.createObjectURL(swing.video) : null), [swing]);
  const pose = swing.pose;
  const frameDur = pose && pose.times.length > 1
    ? (pose.times[pose.times.length - 1] - pose.times[0]) / (pose.times.length - 1)
    : 1 / 30;

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  // Redraw the overlay whenever a new video frame is presented.
  useEffect(() => {
    const video = videoRef.current, canvas = canvasRef.current;
    if (!video || !canvas || !pose) return;
    const ctx = canvas.getContext('2d')!;
    let handle = 0;
    let stopped = false;
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(rect.width * dpr)) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }
      drawOverlay(ctx, pose, swing.phases, video.currentTime, layers);
    };
    const loop = () => {
      if (stopped) return;
      draw();
      handle = 'requestVideoFrameCallback' in video
        ? video.requestVideoFrameCallback(loop)
        : requestAnimationFrame(loop);
    };
    loop();
    video.addEventListener('seeked', draw);
    return () => {
      stopped = true;
      video.removeEventListener('seeked', draw);
      if ('cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
  }, [pose, layers, url]);

  useEffect(() => { if (videoRef.current) videoRef.current.playbackRate = speed; }, [speed]);

  const toggle = () => {
    const v = videoRef.current!;
    if (v.paused) void v.play(); else v.pause();
  };
  const step = (dir: 1 | -1) => {
    const v = videoRef.current!;
    v.pause();
    v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + dir * frameDur));
  };

  return (
    <>
      <div class="viewer-head">
        <button class="link" onClick={onBack}>‹ 返回</button>
        <span class="muted">{swing.club} · {swing.angle === 'dtl' ? '後方' : '正面'}</span>
      </div>
      {url ? (
        <div
          class="stage"
          style={{
            aspectRatio: String(pose?.aspect ?? 9 / 16),
            // Keep canvas and video the same box so the skeleton lines up.
            width: `min(100%, calc(68vh * ${pose?.aspect ?? 9 / 16}))`,
          }}
        >
          <video
            ref={videoRef}
            src={url}
            playsInline
            muted
            loop
            preload="auto"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => { e.currentTarget.playbackRate = speed; }}
          />
          <canvas ref={canvasRef} />
        </div>
      ) : (
        <p class="muted">這支揮桿的影片已刪除。</p>
      )}

      <div class="controls">
        <button onClick={() => step(-1)} aria-label="上一格">⏮</button>
        <button class="play" onClick={toggle}>{playing ? '⏸' : '▶️'}</button>
        <button onClick={() => step(1)} aria-label="下一格">⏭</button>
      </div>
      {swing.phases && (
        <div class="phase-bar">
          {PHASES.map((p) => (
            <button key={p.key} onClick={() => {
              const v = videoRef.current!;
              v.pause();
              v.currentTime = swing.phases![p.key];
            }}>{p.label}</button>
          ))}
        </div>
      )}
      <div class="chips center-row">
        {SPEEDS.map((s) => (
          <button key={s} class={`chip ${s === speed ? 'on' : ''}`} onClick={() => setSpeed(s)}>{s}x</button>
        ))}
      </div>
      <div class="chips center-row layer-chips">
        {LAYERS.map((l) => (
          <button key={l.id} class={`chip ${layers.has(l.id) ? 'on' : ''}`} onClick={() => toggleLayer(l.id)}>{l.label}</button>
        ))}
      </div>
      {(layers.has('hands') || layers.has('head') || layers.has('hips')) && (
        <div class="legend">
          <span><i style={{ background: SEGMENT_COLORS.backswing }} />上桿</span>
          <span><i style={{ background: SEGMENT_COLORS.downswing }} />下桿</span>
          <span><i style={{ background: SEGMENT_COLORS.follow }} />送桿</span>
          {layers.has('reference') && <span><i class="dashed" />站位位置</span>}
        </div>
      )}
      {!pose && <p class="muted">這支揮桿還沒有姿勢資料。</p>}

      <MetricsPanel swing={swing} />

      <button class="danger" onClick={onDelete}>刪除這支揮桿</button>
    </>
  );
}

function MetricsPanel({ swing }: { swing: Swing }) {
  const { users } = useStore();
  const user = users.find((u) => u.id === swing.userId);
  const metrics = useMemo(() => {
    if (!swing.pose || !swing.phases || !user) return null;
    return computeMetrics(clipFrames(swing.pose), swing.phases, {
      angle: swing.angle, handedness: user.handedness, heightCm: user.heightCm, aspect: swing.pose.aspect,
    });
  }, [swing, user?.heightCm, user?.handedness]);

  if (!metrics) return <p class="muted">這支揮桿找不到完整的揮桿動作，無法計算數據。</p>;
  const ids = (Object.keys(METRICS) as MetricId[]).filter((id) => METRICS[id].angles.includes(swing.angle));

  return (
    <section class="card metrics">
      <h2>揮桿數據</h2>
      {!user?.heightCm && <p class="notice">在「設定」填上{user?.name}的身高，就能看到以公分計算的移動量。</p>}
      {ids.map((id) => {
        const v = metrics[id];
        if (!v) return null;
        return (
          <div key={id} class={`metric ${v.reliable ? '' : 'unreliable'}`}>
            <div class="metric-row">
              <span>{METRICS[id].label}</span>
              <strong>{formatMetric(id, v.value)}</strong>
            </div>
            <div class="muted small">{v.reliable ? METRICS[id].help : '偵測不夠清楚，僅供參考'}</div>
          </div>
        );
      })}
    </section>
  );
}
