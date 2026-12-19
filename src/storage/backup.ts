import type { DB } from './db';
import type { AppSettings, Issue, Session, Swing, TimelineEvent, User } from './types';

/**
 * Backup file: "GOLFBAK1", uint32 LE header length, header JSON, then raw
 * parts back to back. Blobs and Float32Arrays inside the data are replaced
 * by {"$part": n}; the header lists each part's kind, MIME type and size.
 */
const MAGIC = 'GOLFBAK1';
const VERSION = 1;

export interface BackupData {
  users: User[];
  sessions: Session[];
  swings: Swing[];
  issues: Issue[];
  timelineEvents: TimelineEvent[];
  settings: AppSettings | null;
}

interface Part { kind: 'blob' | 'f32'; type: string; size: number }
interface Header { app: 'golf-coach'; version: number; createdAt: number; includesVideos: boolean; parts: Part[]; data: unknown }

export interface BackupInfo {
  createdAt: number;
  includesVideos: boolean;
  users: number;
  sessions: number;
  swings: number;
  videos: number;
}

export class BackupFormatError extends Error {}

/** Pack everything into one Blob. Without videos, swings keep pose, metrics, thumbnail and stills. */
export function packBackup(data: BackupData, includeVideos: boolean, createdAt = Date.now()): Blob {
  const parts: Part[] = [];
  const bodies: BlobPart[] = [];
  const swings = includeVideos ? data.swings : data.swings.map((s) => ({ ...s, video: null }));

  const encode = (v: unknown): unknown => {
    if (v instanceof Blob) {
      parts.push({ kind: 'blob', type: v.type, size: v.size });
      bodies.push(v);
      return { $part: parts.length - 1 };
    }
    if (v instanceof Float32Array) {
      parts.push({ kind: 'f32', type: '', size: v.byteLength });
      bodies.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
      return { $part: parts.length - 1 };
    }
    if (Array.isArray(v)) return v.map(encode);
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = encode(x);
      return out;
    }
    // JSON has no NaN/Infinity; metrics never hold them, but be safe.
    if (typeof v === 'number' && !Number.isFinite(v)) return null;
    return v;
  };

  const header: Header = {
    app: 'golf-coach', version: VERSION, createdAt, includesVideos: includeVideos, parts,
    data: encode({ ...data, swings }),
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, json.byteLength, true);
  return new Blob([MAGIC, len, json, ...bodies], { type: 'application/octet-stream' });
}

async function readHeader(file: Blob): Promise<{ header: Header; start: number }> {
  if (file.size < 12) throw new BackupFormatError('這不是 Golf Coach 的備份檔');
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (new TextDecoder().decode(head.subarray(0, 8)) !== MAGIC) throw new BackupFormatError('這不是 Golf Coach 的備份檔');
  const len = new DataView(head.buffer).getUint32(8, true);
  if (12 + len > file.size) throw new BackupFormatError('備份檔不完整（可能沒有下載完）');
  const header = JSON.parse(new TextDecoder().decode(await file.slice(12, 12 + len).arrayBuffer())) as Header;
  if (header.app !== 'golf-coach') throw new BackupFormatError('這不是 Golf Coach 的備份檔');
  if (header.version > VERSION) throw new BackupFormatError('這個備份檔來自較新版的 App，請先更新');
  const total = header.parts.reduce((n, p) => n + p.size, 12 + len);
  if (total !== file.size) throw new BackupFormatError('備份檔不完整（可能沒有下載完）');
  return { header, start: 12 + len };
}

/** Counts for the confirmation screen, without reading the parts. */
export async function inspectBackup(file: Blob): Promise<BackupInfo> {
  const { header } = await readHeader(file);
  const d = header.data as Record<string, unknown[]>;
  const swings = d.swings as { video: unknown }[];
  return {
    createdAt: header.createdAt, includesVideos: header.includesVideos,
    users: d.users.length, sessions: d.sessions.length, swings: swings.length,
    videos: swings.filter((s) => s.video).length,
  };
}

export async function unpackBackup(file: Blob): Promise<BackupData> {
  const { header, start } = await readHeader(file);
  const offsets: number[] = [];
  let at = start;
  for (const p of header.parts) { offsets.push(at); at += p.size; }

  const decode = async (v: unknown): Promise<unknown> => {
    if (Array.isArray(v)) return Promise.all(v.map(decode));
    if (v && typeof v === 'object') {
      if ('$part' in v) {
        const i = (v as { $part: number }).$part;
        const p = header.parts[i];
        const slice = file.slice(offsets[i], offsets[i] + p.size, p.type);
        // Copy the bytes out so stored blobs don't depend on the picked file staying around.
        const bytes = await slice.arrayBuffer();
        return p.kind === 'f32' ? new Float32Array(bytes) : new Blob([bytes], { type: p.type });
      }
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = await decode(x);
      return out;
    }
    return v;
  };
  return (await decode(header.data)) as BackupData;
}

const STORES = ['users', 'sessions', 'swings', 'issues', 'timelineEvents'] as const;

export async function readAll(db: DB): Promise<BackupData> {
  const [users, sessions, swings, issues, timelineEvents, settings] = await Promise.all([
    db.getAll('users'), db.getAll('sessions'), db.getAll('swings'), db.getAll('issues'), db.getAll('timelineEvents'),
    db.get('settings', 'app'),
  ]);
  return { users, sessions, swings, issues, timelineEvents, settings: settings ?? null };
}

/** Replace everything on this phone with the backup, in one transaction. */
export async function restoreAll(db: DB, data: BackupData): Promise<void> {
  const tx = db.transaction([...STORES, 'settings' as const], 'readwrite');
  for (const name of STORES) {
    const store = tx.objectStore(name);
    await store.clear();
    for (const row of data[name]) await store.put(row as never);
  }
  if (data.settings) await tx.objectStore('settings').put(data.settings, 'app');
  await tx.done;
}
