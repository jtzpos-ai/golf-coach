import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, CanvasSource, canEncodeVideo, Input, Mp4OutputFormat, Output, QUALITY_HIGH,
} from 'mediabunny';
import { drawAnnotations, type Shape } from '../overlay/annotations';
import { drawOverlay, type Layer } from '../overlay/layers';
import type { Swing } from '../storage/types';

export interface RenderOptions {
  /** Playback speed baked into the file: 1, 0.5 or 0.25. */
  speed: number;
  /** Seconds to freeze on each key phase (0 = no pauses). */
  holdSec: number;
  layers: ReadonlySet<Layer>;
  shapes: Shape[];
  /** Caption at the top, e.g. "Bernice · 7I · 12/19". */
  caption: string;
}

const PHASE_LABEL = { address: '站位', top: '頂點', impact: '擊球', finish: '收桿' } as const;

export class ExportUnsupportedError extends Error {}

/**
 * Re-encode a swing clip with its overlay drawn in, frame by frame (not a
 * real-time screen recording), as a silent H.264 MP4.
 */
export async function renderSwingVideo(
  swing: Swing, opts: RenderOptions, onProgress: (fraction: number) => void, signal?: AbortSignal,
): Promise<Blob> {
  if (!swing.video || !swing.pose) throw new Error('這支揮桿沒有影片或姿勢資料');
  if (!(await canEncodeVideo('avc'))) throw new ExportUnsupportedError('這個瀏覽器不支援影片編碼（需要 iOS 16.4 以上的 Safari）');

  const input = new Input({ source: new BlobSource(swing.video), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('影片裡沒有畫面軌');
    const duration = await track.computeDuration();
    // H.264 needs even dimensions.
    const width = track.displayWidth & ~1, height = track.displayHeight & ~1;

    const out = document.createElement('canvas');
    out.width = width; out.height = height;
    const ctx = out.getContext('2d')!;
    const overlay = document.createElement('canvas');
    overlay.width = width; overlay.height = height;
    const octx = overlay.getContext('2d')!;

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const source = new CanvasSource(out, { codec: 'avc', bitrate: QUALITY_HIGH });
    output.addVideoTrack(source);
    await output.start();

    const sink = new CanvasSink(track, { width, height, fit: 'fill', poolSize: 1 });
    const holds = swing.phases && opts.holdSec > 0
      ? (Object.keys(PHASE_LABEL) as (keyof typeof PHASE_LABEL)[]).map((k) => ({ t: swing.phases![k], label: PHASE_LABEL[k], done: false }))
      : [];
    const aspect = swing.pose.aspect;
    let tOut = 0;

    for await (const frame of sink.canvases()) {
      if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
      const t = frame.timestamp;
      const hold = holds.find((h) => !h.done && h.t < t + frame.duration);
      compose(ctx, frame.canvas, octx, swing, t, opts, aspect, hold?.label ?? null);
      const d = frame.duration / opts.speed;
      await source.add(tOut, d);
      tOut += d;
      if (hold) {
        hold.done = true;
        await source.add(tOut, opts.holdSec);
        tOut += opts.holdSec;
      }
      onProgress(Math.min(1, t / duration));
    }
    await output.finalize();
    return new Blob([output.target.buffer!], { type: 'video/mp4' });
  } finally {
    input.dispose();
  }
}

function compose(
  ctx: CanvasRenderingContext2D, frame: HTMLCanvasElement | OffscreenCanvas, octx: CanvasRenderingContext2D,
  swing: Swing, t: number, opts: RenderOptions, aspect: number, phaseLabel: string | null,
) {
  const { width: w, height: h } = ctx.canvas;
  const s = Math.max(w, h) / 640;
  ctx.drawImage(frame, 0, 0, w, h);
  drawOverlay(octx, swing.pose!, swing.phases, t, opts.layers);
  if (opts.shapes.length) drawAnnotations(octx, opts.shapes, [], aspect);
  ctx.drawImage(octx.canvas, 0, 0);

  // Caption bar.
  ctx.save();
  ctx.font = `600 ${15 * s}px -apple-system, "PingFang TC", sans-serif`;
  const speed = opts.speed === 1 ? '' : `  ${opts.speed}x 慢動作`;
  const text = `${opts.caption}${speed}`;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(10 * s, 10 * s, ctx.measureText(text).width + 20 * s, 28 * s);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 20 * s, 30 * s);

  if (phaseLabel) {
    ctx.font = `700 ${34 * s}px -apple-system, "PingFang TC", sans-serif`;
    const tw = ctx.measureText(phaseLabel).width;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect((w - tw) / 2 - 18 * s, h - 80 * s, tw + 36 * s, 50 * s);
    ctx.fillStyle = '#c8e86b';
    ctx.fillText(phaseLabel, (w - tw) / 2, h - 43 * s);
  }
  ctx.restore();
}
