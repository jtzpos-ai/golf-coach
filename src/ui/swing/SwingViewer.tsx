import { useEffect, useMemo, useState } from 'preact/hooks';
import { formatMetric, METRICS } from '../../metrics/definitions';
import type { MetricId, Metrics } from '../../metrics/metrics';
import { makeShape, POINTS_NEEDED, type Pt, type Shape, type Tool } from '../../overlay/annotations';
import { LAYERS, SEGMENT_COLORS, type Layer } from '../../overlay/layers';
import { getSwing } from '../../storage/db';
import type { Swing } from '../../storage/types';
import { useStore } from '../store';
import { ExportSheet } from './ExportSheet';
import { StillsStage } from './StillsStage';
import { SwingStage } from './SwingStage';
import { useSwingMetrics } from './useSwingMetrics';

const SPEEDS = [0.25, 0.5, 1];
export const PHASES = [
  { key: 'address', label: '站位' },
  { key: 'top', label: '頂點' },
  { key: 'impact', label: '擊球' },
  { key: 'finish', label: '收桿' },
] as const;
export const DEFAULT_LAYERS: Layer[] = ['skeleton', 'hands', 'reference', 'handLevel'];

interface Props {
  swing: Swing;
  onBack: () => void;
  onDelete: () => void;
  onCompare: () => void;
}

export function SwingViewer({ swing, onBack, onDelete, onCompare }: Props) {
  const { db, users, saveUser } = useStore();
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [speed, setSpeed] = useState(0.25);
  const [playing, setPlaying] = useState(false);
  const [layers, setLayers] = useState<ReadonlySet<Layer>>(new Set(DEFAULT_LAYERS));
  const [best, setBest] = useState<Swing | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [exporting, setExporting] = useState(false);
  const [pending, setPending] = useState<Pt[]>([]);
  const annotations = useMemo(() => ({ shapes, pending }), [shapes, pending]);
  const tap = (p: Pt) => {
    if (!tool) return;
    const pts = [...pending, p];
    if (pts.length < POINTS_NEEDED[tool]) { setPending(pts); return; }
    setShapes([...shapes, makeShape(tool, pts)]);
    setPending([]);
  };
  const pickTool = (t: Tool | null) => { setTool(t); setPending([]); video?.pause(); };
  const owner = users.find((u) => u.id === swing.userId);
  const bestId = owner?.bestSwingIds[swing.angle];
  const isBest = bestId === swing.id;

  useEffect(() => {
    if (!bestId || isBest) { setBest(null); return; }
    void getSwing(db, bestId).then((s) => setBest(s ?? null));
  }, [bestId, isBest]);

  const pose = swing.pose;
  const frameDur = pose && pose.times.length > 1
    ? (pose.times[pose.times.length - 1] - pose.times[0]) / (pose.times.length - 1)
    : 1 / 30;

  const toggleLayer = (id: Layer) => {
    const next = new Set(layers);
    if (next.has(id)) next.delete(id); else next.add(id);
    setLayers(next);
  };
  const toggle = () => { if (video) { if (video.paused) void video.play(); else video.pause(); } };
  const step = (dir: 1 | -1) => {
    if (!video) return;
    video.pause();
    video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + dir * frameDur));
  };
  const markBest = () => {
    if (!owner) return;
    const bestSwingIds = { ...owner.bestSwingIds };
    if (isBest) delete bestSwingIds[swing.angle]; else bestSwingIds[swing.angle] = swing.id;
    void saveUser({ ...owner, bestSwingIds });
  };

  return (
    <>
      <div class="viewer-head">
        <button class="link" onClick={onBack}>‹ 返回</button>
        <span class="muted">{swing.club} · {swing.angle === 'dtl' ? '後方' : '正面'}{isBest ? ' · ⭐ 最佳' : ''}</span>
      </div>
      {swing.video ? (
        <>
      <SwingStage
        swing={swing} layers={layers} onVideo={setVideo} speed={speed} onPlayingChange={setPlaying}
        annotations={annotations} onTap={tool ? tap : undefined}
      />

      <div class="controls">
        <button onClick={() => step(-1)} aria-label="上一格">⏮</button>
        <button class="play" onClick={toggle}>{playing ? '⏸' : '▶️'}</button>
        <button onClick={() => step(1)} aria-label="下一格">⏭</button>
      </div>
      {swing.phases && (
        <div class="phase-bar">
          {PHASES.map((p) => (
            <button key={p.key} onClick={() => {
              if (!video) return;
              video.pause();
              video.currentTime = swing.phases![p.key];
            }}>{p.label}</button>
          ))}
        </div>
      )}
      <div class="chips center-row">
        {SPEEDS.map((s) => (
          <button key={s} class={`chip ${s === speed ? 'on' : ''}`} onClick={() => setSpeed(s)}>{s}x</button>
        ))}
      </div>
        </>
      ) : <StillsStage swing={swing} layers={layers} />}
      <div class="chips center-row layer-chips">
        {LAYERS.map((l) => (
          <button key={l.id} class={`chip ${layers.has(l.id) ? 'on' : ''}`} onClick={() => toggleLayer(l.id)}>{l.label}</button>
        ))}
      </div>
      {(layers.has('hands') || layers.has('head') || layers.has('hips')) && <TraceLegend reference={layers.has('reference')} />}
      {swing.video && (
        <>
      <div class="chips center-row layer-chips">
        <button class={`chip ${tool === 'line' ? 'on' : ''}`} onClick={() => pickTool(tool === 'line' ? null : 'line')}>📏 畫線</button>
        <button class={`chip ${tool === 'angle' ? 'on' : ''}`} onClick={() => pickTool(tool === 'angle' ? null : 'angle')}>📐 量角度</button>
        {shapes.length > 0 && <button class="chip" onClick={() => { setShapes([]); setPending([]); }}>清除</button>}
      </div>
      {tool && (
        <p class="muted center small">
          {tool === 'line' ? '在影片上點兩個點畫一條線' : '依序點三個點，中間那點是角度的頂點'}（已點 {pending.length}／{POINTS_NEEDED[tool]}）
        </p>
      )}
        </>
      )}
      {!pose && <p class="muted">這支揮桿還沒有姿勢資料。</p>}

      <div class="action-row">
        <button class={`secondary ${isBest ? 'on' : ''}`} onClick={markBest}>{isBest ? '⭐ 取消最佳揮桿' : '☆ 設為最佳揮桿'}</button>
        {swing.video && <button class="secondary" onClick={onCompare}>並排比較</button>}
      </div>
      {swing.video && pose && (
        <button class="primary" style={{ marginTop: 10 }} onClick={() => { video?.pause(); setExporting(true); }}>
          📤 分享（影片＋文字摘要）
        </button>
      )}
      {exporting && <ExportSheet swing={swing} layers={layers} shapes={shapes} onClose={() => setExporting(false)} />}

      <MetricsPanel swing={swing} best={best} />

      <button class="danger" onClick={onDelete}>刪除這支揮桿</button>
    </>
  );
}

export function TraceLegend({ reference }: { reference: boolean }) {
  return (
    <div class="legend">
      <span><i style={{ background: SEGMENT_COLORS.backswing }} />上桿</span>
      <span><i style={{ background: SEGMENT_COLORS.downswing }} />下桿</span>
      <span><i style={{ background: SEGMENT_COLORS.follow }} />送桿</span>
      {reference && <span><i class="dashed" />站位位置</span>}
    </div>
  );
}

/** Metric ids shown for a camera angle, in display order. */
export function metricIdsFor(angle: Swing['angle']): MetricId[] {
  return (Object.keys(METRICS) as MetricId[]).filter((id) => METRICS[id].angles.includes(angle));
}

function MetricsPanel({ swing, best }: { swing: Swing; best: Swing | null }) {
  const { users } = useStore();
  const user = users.find((u) => u.id === swing.userId);
  const metrics = useSwingMetrics(swing);
  const bestMetrics = useSwingMetrics(best);

  if (!metrics) return <p class="muted">這支揮桿找不到完整的揮桿動作，無法計算數據。</p>;

  return (
    <section class="card metrics">
      <h2>揮桿數據</h2>
      {!user?.heightCm && <p class="notice">在「設定」填上{user?.name}的身高，就能看到以公分計算的移動量。</p>}
      {metricIdsFor(swing.angle).map((id) => {
        const v = metrics[id];
        if (!v) return null;
        return (
          <div key={id} class={`metric ${v.reliable ? '' : 'unreliable'}`}>
            <div class="metric-row">
              <span>{METRICS[id].label}</span>
              <strong>{formatMetric(id, v.value)}</strong>
            </div>
            <div class="muted small">
              {v.reliable ? METRICS[id].help : '偵測不夠清楚，僅供參考'}
              <BestDelta id={id} value={v.value} best={bestMetrics} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

function BestDelta({ id, value, best }: { id: MetricId; value: number; best: Metrics | null }) {
  const b = best?.[id];
  if (!b) return null;
  const d = Math.round((value - b.value) * 10) / 10;
  return <span class="best-delta"> · 最佳 {formatMetric(id, b.value)}（{d === 0 ? '相同' : `${d > 0 ? '+' : ''}${d}`}）</span>;
}
