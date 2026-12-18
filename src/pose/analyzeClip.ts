import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { findGolferSpot, pickGolfer, type Spot } from '../segment/detect';
import { createLandmarker, monotonicMs, MP_LANDMARKS, MP_STRIDE, packLandmarks, toKeypoints } from './landmarker';
import type { PoseFrame } from './types';

/** Golfer pose for every frame of a clip. */
export interface ClipPose {
  /** Frame timestamps in seconds (clip time). */
  times: Float32Array;
  /** MediaPipe landmarks, MP_LANDMARKS × MP_STRIDE floats per frame; NaN where the golfer wasn't found. */
  landmarks: Float32Array;
  /** Display aspect ratio (width / height) of the analyzed frames. */
  aspect: number;
}

const ANALYZE_LONG_SIDE = 720;

/**
 * Run the full pose model on every frame of a short clip and keep only the golfer.
 * `spot` (from the long-video scan) tells us who the golfer is; if omitted, it's
 * estimated from the clip itself.
 */
export async function analyzeClip(
  clip: Blob,
  spot: Spot | null,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ClipPose> {
  const input = new Input({ source: new BlobSource(clip), formats: ALL_FORMATS });
  const landmarker = await createLandmarker('full', 'VIDEO');
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('影片裡沒有畫面軌');
    const portrait = track.displayHeight >= track.displayWidth;
    const sink = new CanvasSink(track, { ...(portrait ? { height: ANALYZE_LONG_SIDE } : { width: ANALYZE_LONG_SIDE }), poolSize: 2 });
    const duration = await input.computeDuration();
    const estFrames = Math.max(1, Math.round(duration * ((await track.computePacketStats(50)).averagePacketRate || 30)));

    const times: number[] = [];
    const people: Parameters<typeof toKeypoints>[0][][] = [];
    const ms = monotonicMs();
    for await (const { canvas, timestamp } of sink.canvases()) {
      signal?.throwIfAborted();
      const res = landmarker.detectForVideo(canvas as HTMLCanvasElement, ms(timestamp));
      times.push(timestamp);
      people.push(res.landmarks.map((l) => l.map((p) => ({ ...p }))));
      onProgress?.(times.length, Math.max(estFrames, times.length));
    }

    const frames: PoseFrame[] = times.map((t, i) => ({ t, people: people[i].map(toKeypoints) }));
    const golferSpot = spot ?? findGolferSpot(frames);
    const landmarks = new Float32Array(times.length * MP_LANDMARKS * MP_STRIDE);
    frames.forEach((f, i) => {
      const g = golferSpot ? pickGolfer(f.people, golferSpot) : f.people[0] ?? null;
      packLandmarks(g ? people[i][f.people.indexOf(g)] : null, landmarks, i);
    });

    return {
      times: Float32Array.from(times),
      landmarks,
      aspect: track.displayWidth / track.displayHeight,
    };
  } finally {
    landmarker.close();
    input.dispose();
  }
}
