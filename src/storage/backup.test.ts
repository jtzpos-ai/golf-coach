import { describe, expect, it } from 'vitest';
import { BackupFormatError, inspectBackup, packBackup, readAll, restoreAll, unpackBackup, type BackupData } from './backup';
import { listUsers, newId, openGolfDB, saveSession, sessionForDate } from './db';
import type { Swing } from './types';

const freshDB = () => openGolfDB(`backup-${newId()}`);

function sample(): BackupData {
  const swing = {
    id: 's1', sessionId: 'p1', userId: 'u1', angle: 'dtl', club: '7I',
    video: new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'video/mp4' }),
    thumbnail: new Blob(['jpg'], { type: 'image/jpeg' }),
    keyframes: [new Blob(['a'], { type: 'image/jpeg' })],
    pose: { times: new Float32Array([0, 0.033]), landmarks: new Float32Array([0.5, NaN, 0.25]), aspect: 0.5625 },
    source: { name: 'IMG_1.MOV', start: 1, end: 4.5 },
    phases: null, metrics: { tempoRatio: { value: 3.1, reliable: true } }, createdAt: 5,
  } as unknown as Swing;
  return {
    users: [{ id: 'u1', name: 'Bernice', createdAt: 2, heightCm: 162, handedness: 'right', clubs: ['7I'], bestSwingIds: {} }],
    sessions: [], swings: [swing], issues: [], timelineEvents: [],
    settings: { currentUserId: 'u1', lastRange: '大直' },
  };
}

describe('backup file', () => {
  it('round-trips blobs, Float32Arrays (incl. NaN) and plain data', async () => {
    const file = packBackup(sample(), true, 123);
    const info = await inspectBackup(file);
    expect(info).toEqual({ createdAt: 123, includesVideos: true, users: 1, sessions: 0, swings: 1, videos: 1 });

    const back = await unpackBackup(file);
    const s = back.swings[0];
    expect(back.users[0].name).toBe('Bernice');
    expect(back.settings?.lastRange).toBe('大直');
    expect(s.video?.type).toBe('video/mp4');
    expect([...new Uint8Array(await s.video!.arrayBuffer())]).toEqual([1, 2, 3, 4, 5]);
    expect(await s.thumbnail!.text()).toBe('jpg');
    expect(s.keyframes).toHaveLength(1);
    expect(s.pose!.landmarks).toBeInstanceOf(Float32Array);
    expect(s.pose!.landmarks[0]).toBe(0.5);
    expect(Number.isNaN(s.pose!.landmarks[1])).toBe(true);
    expect(s.pose!.aspect).toBe(0.5625);
    expect(s.metrics?.tempoRatio?.value).toBe(3.1);
  });

  it('can leave videos out but keeps everything else', async () => {
    const back = await unpackBackup(packBackup(sample(), false));
    expect(back.swings[0].video).toBeNull();
    expect(back.swings[0].thumbnail).not.toBeNull();
    expect(back.swings[0].pose!.times).toHaveLength(2);
  });

  it('rejects other files and truncated backups', async () => {
    await expect(inspectBackup(new Blob(['hello world, not a backup']))).rejects.toBeInstanceOf(BackupFormatError);
    const file = packBackup(sample(), true);
    await expect(unpackBackup(file.slice(0, file.size - 2))).rejects.toThrow('不完整');
  });

  it('restores into a database, replacing what was there', async () => {
    const src = await freshDB();
    const [junho] = await listUsers(src);
    const session = await sessionForDate(src, junho.id, '2026-12-19');
    await saveSession(src, { ...session, coachNote: '頂點不要停太久' });
    const file = packBackup(await readAll(src), true);

    const dst = await freshDB(); // has its own seeded Junho/Bernice with different ids
    await restoreAll(dst, await unpackBackup(file));
    const users = await listUsers(dst);
    expect(users.map((u) => u.id)).toEqual((await listUsers(src)).map((u) => u.id));
    const sessions = await dst.getAll('sessions');
    expect(sessions).toHaveLength(1);
    expect(sessions[0].coachNote).toBe('頂點不要停太久');
  });
});
