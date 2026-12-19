import { describe, expect, it } from 'vitest';
import { listUsers, newId, openGolfDB, sessionForDate } from './db';
import type { Swing } from './types';
import { dropSessionVideos, sessionsWithVideos } from './videos';

describe('video storage', () => {
  it('lists sessions with videos oldest first and drops them, keeping data and capturing stills', async () => {
    const db = await openGolfDB(`videos-${newId()}`);
    const [u] = await listUsers(db);
    const old = await sessionForDate(db, u.id, '2026-11-01');
    const recent = await sessionForDate(db, u.id, '2026-12-19');
    const swing = (sessionId: string, bytes: number, phases: boolean): Swing => ({
      id: newId(), sessionId, userId: u.id, angle: 'dtl', club: '7I',
      video: new Blob([new Uint8Array(bytes)], { type: 'video/mp4' }), thumbnail: new Blob(['t']), keyframes: [],
      pose: null, source: { name: 'x', start: 0, end: 1 },
      phases: phases ? { address: 0, top: 1, downswingStart: 1.2, impact: 1.5, finish: 2 } : null,
      metrics: { tempoRatio: { value: 3, reliable: true } }, createdAt: 1,
    } as Swing);
    for (const s of [swing(old.id, 100, true), swing(old.id, 50, false), swing(recent.id, 10, true)]) await db.put('swings', s);

    const list = await sessionsWithVideos(db);
    expect(list.map((x) => [x.session.date, x.videos, x.bytes])).toEqual([['2026-11-01', 2, 150], ['2026-12-19', 1, 10]]);

    let captured = 0;
    const freed = await dropSessionVideos(db, [old.id], async () => { captured++; return [1, 2, 3, 4].map((n) => new Blob([String(n)])); });
    expect(freed).toBe(150);
    expect(captured).toBe(1); // the swing without phases has nothing to capture

    const swings = await db.getAll('swings');
    const kept = swings.filter((s) => s.sessionId === old.id);
    expect(kept.every((s) => s.video === null && s.metrics && s.thumbnail)).toBe(true);
    expect(kept.find((s) => s.phases)!.keyframes).toHaveLength(4);
    expect(swings.find((s) => s.sessionId === recent.id)!.video).not.toBeNull();
    expect((await sessionsWithVideos(db)).map((x) => x.session.date)).toEqual(['2026-12-19']);
  });
});
