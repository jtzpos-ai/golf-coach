import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { createLandmarker, monotonicMs, toKeypoints } from '../pose/landmarker';
import type { PoseFrame } from '../pose/types';
import { candidateWindows, findGolferSpot, findSwings, type DetectedSwing, type Spot } from './detect';

export const COARSE_FPS = 5;
export const FINE_FPS = 30;
/** Videos shorter than this are treated as a single swing. */
export const LONG_VIDEO_SECONDS = 20;
const SCAN_WIDTH = 360;

export interface ScanProgress {
  phase: 'coarse' | 'fine';
  done: number;
  total: number;
  /** Rough estimate of remaining seconds, once it can be estimated. */
  etaSeconds: number | null;
}

export interface ScanResult {
  duration: number;
  spot: Spot;
  swings: DetectedSwing[];
}

export class NoGolferError extends Error {
  constructor() { super('找不到站在打擊位置的人'); }
}

export async function videoDuration(file: Blob): Promise<number> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    return await input.computeDuration();
  } finally {
    input.dispose();
  }
}

function timestamps(start: number, end: number, fps: number): number[] {
  const out: number[] = [];
  for (let t = start; t < end; t += 1 / fps) out.push(t);
  return out;
}

/** Find every swing in a long practice video. */
export async function scanLongVideo(
  file: Blob,
  onProgress: (p: ScanProgress) => void,
  signal?: AbortSignal,
): Promise<ScanResult> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('影片裡沒有畫面軌');
  const duration = await input.computeDuration();
  const sink = new CanvasSink(track, { width: SCAN_WIDTH, poolSize: 2 });
  const startedAt = performance.now();
  // Fine pass usually covers ~35% of the video at 6× the coarse rate; use it for the ETA.
  const expectedTotal = duration * COARSE_FPS + duration * 0.35 * FINE_FPS;
  let processed = 0;

  async function run(times: number[], phase: ScanProgress['phase'], video: boolean): Promise<PoseFrame[]> {
    const landmarker = await createLandmarker('lite', video ? 'VIDEO' : 'IMAGE');
    const frames: PoseFrame[] = [];
    const ms = monotonicMs();
    try {
      let i = 0;
      for await (const wrapped of sink.canvasesAtTimestamps(times)) {
        signal?.throwIfAborted();
        const t = times[i++];
        if (!wrapped) continue;
        const canvas = wrapped.canvas as HTMLCanvasElement;
        const res = video
          ? landmarker.detectForVideo(canvas, ms(wrapped.timestamp))
          : landmarker.detect(canvas);
        frames.push({ t: wrapped.timestamp ?? t, people: res.landmarks.map(toKeypoints) });
        processed++;
        if (i % 10 === 0 || i === times.length) {
          const elapsed = (performance.now() - startedAt) / 1000;
          const eta = processed > 30 ? (elapsed / processed) * Math.max(0, expectedTotal - processed) : null;
          onProgress({ phase, done: i, total: times.length, etaSeconds: eta });
        }
      }
    } finally {
      landmarker.close();
    }
    return frames;
  }

  try {
    const coarse = await run(timestamps(0, duration, COARSE_FPS), 'coarse', false);
    const spot = findGolferSpot(coarse);
    if (!spot) throw new NoGolferError();
    const windows = candidateWindows(coarse, spot, duration);
    const fineTimes = windows.flatMap((w) => timestamps(w.start, w.end, FINE_FPS));
    const fine = await run(fineTimes, 'fine', true);
    return { duration, spot, swings: findSwings(fine, spot, duration) };
  } finally {
    input.dispose();
  }
}
