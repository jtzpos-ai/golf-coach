import { useEffect, useMemo, useRef } from 'preact/hooks';
import { drawAnnotations, type Pt, type Shape } from '../../overlay/annotations';
import { drawOverlay, type Layer } from '../../overlay/layers';
import type { Swing } from '../../storage/types';

interface Props {
  swing: Swing;
  layers: ReadonlySet<Layer>;
  /** Receives the <video> element once mounted. */
  onVideo?: (video: HTMLVideoElement | null) => void;
  /** Max stage height as a fraction of the viewport height. */
  maxVh?: number;
  speed?: number;
  onPlayingChange?: (playing: boolean) => void;
  /** Hand-drawn shapes plus points of the shape being drawn. */
  annotations?: { shapes: Shape[]; pending: Pt[] };
  /** When set, taps on the video add a point (normalized) instead of passing through. */
  onTap?: (p: Pt) => void;
}

/** A swing video with its pose overlay, redrawn on every presented frame. */
export function SwingStage({ swing, layers, onVideo, maxVh = 68, speed = 1, onPlayingChange, annotations, onTap }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const url = useMemo(() => (swing.video ? URL.createObjectURL(swing.video) : null), [swing]);
  const pose = swing.pose;
  const aspect = pose?.aspect ?? 9 / 16;

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => { onVideo?.(videoRef.current); return () => onVideo?.(null); }, [url]);
  useEffect(() => { if (videoRef.current) videoRef.current.playbackRate = speed; }, [speed]);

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
      if (annotations) drawAnnotations(ctx, annotations.shapes, annotations.pending, aspect);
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
  }, [pose, layers, url, annotations]);

  if (!url) return <p class="muted">這支揮桿的影片已刪除。</p>;
  return (
    <div
      class="stage"
      // Keep canvas and video the same box so the overlay lines up.
      style={{ aspectRatio: String(aspect), width: `min(100%, calc(${maxVh}vh * ${aspect}))` }}
    >
      <video
        ref={videoRef}
        src={url}
        playsInline
        muted
        loop
        preload="auto"
        onPlay={() => onPlayingChange?.(true)}
        onPause={() => onPlayingChange?.(false)}
        onLoadedMetadata={(e) => { e.currentTarget.playbackRate = speed; }}
      />
      <canvas
        ref={canvasRef}
        class={onTap ? 'drawing' : ''}
        onPointerUp={onTap && ((e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onTap({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
        })}
      />
    </div>
  );
}
