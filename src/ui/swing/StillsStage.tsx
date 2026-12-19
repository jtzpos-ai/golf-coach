import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { drawOverlay, type Layer } from '../../overlay/layers';
import type { Swing } from '../../storage/types';
import { PHASES } from './SwingViewer';

/** For swings whose video was deleted: the four phase stills with the overlay at each phase. */
export function StillsStage({ swing, layers }: { swing: Swing; layers: ReadonlySet<Layer> }) {
  const stills = swing.keyframes.length >= 4 ? swing.keyframes : null;
  const [index, setIndex] = useState(1);
  const urls = useMemo(
    () => (stills ?? (swing.thumbnail ? [swing.thumbnail] : [])).map((b) => URL.createObjectURL(b)),
    [swing],
  );
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const aspect = swing.pose?.aspect ?? 9 / 16;
  const phase = PHASES[index];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !swing.pose || !swing.phases || !stills) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    drawOverlay(canvas.getContext('2d')!, swing.pose, swing.phases, swing.phases[phase.key], layers);
  }, [swing, index, layers, urls]);

  return (
    <>
      <div class="stage" style={{ aspectRatio: String(aspect), width: `min(100%, calc(68vh * ${aspect}))` }}>
        {urls[stills ? index : 0] && <img src={urls[stills ? index : 0]} alt={stills ? phase.label : '縮圖'} />}
        {stills && <canvas ref={canvasRef} />}
      </div>
      <p class="muted center small">影片已刪除以節省空間，保留了四個關鍵畫面和全部數據。</p>
      {stills && (
        <div class="phase-bar">
          {PHASES.map((p, i) => (
            <button key={p.key} class={i === index ? 'on' : ''} onClick={() => setIndex(i)}>{p.label}</button>
          ))}
        </div>
      )}
    </>
  );
}
