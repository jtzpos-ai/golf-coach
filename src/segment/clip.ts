import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH,
} from 'mediabunny';

/** Long side of saved clips. 1280 keeps a 3.5s clip around 2–3 MB. */
const CLIP_LONG_SIDE = 1280;

/** Cut [start, end] out of `file` into a small standalone MP4 (re-encoded, 720p-ish). */
export async function cutClip(file: Blob, start: number, end: number, signal?: AbortSignal): Promise<Blob> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('影片裡沒有畫面軌');
    const portrait = track.displayHeight >= track.displayWidth;
    const size = portrait ? { height: CLIP_LONG_SIDE } : { width: CLIP_LONG_SIDE };
    const conversion = await Conversion.init({
      input, output,
      tracks: 'primary',
      trim: { start, end },
      video: { ...size, codec: 'avc', bitrate: QUALITY_HIGH },
      audio: { codec: 'aac' },
    });
    if (!conversion.isValid) throw new Error('無法轉換這支影片');
    const abort = () => void conversion.cancel();
    signal?.addEventListener('abort', abort);
    try {
      await conversion.execute();
    } finally {
      signal?.removeEventListener('abort', abort);
    }
    return new Blob([output.target.buffer!], { type: 'video/mp4' });
  } finally {
    input.dispose();
  }
}

/** JPEG stills of `file` at each time in `times` (sorted ascending), long side ≈ `longSide` px. */
export async function grabFrames(file: Blob, times: number[], longSide = 480): Promise<(Blob | null)[]> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return times.map(() => null);
    const portrait = track.displayHeight >= track.displayWidth;
    const sink = new CanvasSink(track, portrait ? { height: longSide } : { width: longSide });
    const out: (Blob | null)[] = [];
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      out.push(wrapped ? await toJpeg(wrapped.canvas) : null);
    }
    return out;
  } finally {
    input.dispose();
  }
}

function toJpeg(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob | null> {
  if (canvas instanceof OffscreenCanvas) return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
}
