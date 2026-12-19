import type { SwingPhases } from '../phases/phases';

export const KEYFRAME_PHASES = ['address', 'top', 'impact', 'finish'] as const;
/** Long side in px: enough to read a posture, small enough to keep tokens and upload low. */
const LONG_SIDE = 768;

/** JPEG stills of the clip at address, top, impact and finish. */
export async function captureKeyframes(video: Blob, phases: SwingPhases): Promise<Blob[]> {
  const url = URL.createObjectURL(video);
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.preload = 'auto';
  el.src = url;
  try {
    await once(el, 'loadeddata');
    const scale = LONG_SIDE / Math.max(el.videoWidth, el.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(el.videoWidth * Math.min(1, scale));
    canvas.height = Math.round(el.videoHeight * Math.min(1, scale));
    const ctx = canvas.getContext('2d')!;
    const out: Blob[] = [];
    for (const key of KEYFRAME_PHASES) {
      el.currentTime = Math.min(phases[key], Math.max(0, el.duration - 0.01));
      await once(el, 'seeked');
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      out.push(await new Promise<Blob>((res, rej) =>
        canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/jpeg', 0.82)));
    }
    return out;
  } finally {
    el.removeAttribute('src');
    el.load();
    URL.revokeObjectURL(url);
  }
}

function once(el: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((res, rej) => {
    const ok = () => { cleanup(); res(); };
    const fail = () => { cleanup(); rej(new Error('影片無法讀取')); };
    const cleanup = () => { el.removeEventListener(event, ok); el.removeEventListener('error', fail); };
    el.addEventListener(event, ok);
    el.addEventListener('error', fail);
  });
}

export async function blobToBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
