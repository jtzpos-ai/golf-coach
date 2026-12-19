import { describe, expect, it } from 'vitest';
import {
  deleteSwing, getSession, getSettings, listSessionSwings, listUsers, newId, openGolfDB,
  refreshConsistency, saveSwing, saveUser, sessionForDate, updateSettings,
} from './db';

const freshDB = () => openGolfDB(`test-${newId()}`);

describe('storage', () => {
  it('seeds Junho and Bernice on first open, with Junho selected', async () => {
    const db = await freshDB();
    const users = await listUsers(db);
    expect(users.map((u) => u.name).sort()).toEqual(['Bernice', 'Junho']);
    const junho = users.find((u) => u.name === 'Junho')!;
    expect((await getSettings(db)).currentUserId).toBe(junho.id);
    expect(junho.handedness).toBe('right');
  });

  it('does not seed twice', async () => {
    const name = `test-${newId()}`;
    (await openGolfDB(name)).close();
    const db = await openGolfDB(name);
    expect(await listUsers(db)).toHaveLength(2);
  });

  it('persists user edits', async () => {
    const db = await freshDB();
    const [user] = await listUsers(db);
    await saveUser(db, { ...user, heightCm: 178 });
    const again = (await listUsers(db)).find((u) => u.id === user.id)!;
    expect(again.heightCm).toBe(178);
  });

  it('merges settings patches', async () => {
    const db = await freshDB();
    await updateSettings(db, { apiKey: 'sk-test' });
    const s = await updateSettings(db, { lastRange: '大直練習場' });
    expect(s.apiKey).toBe('sk-test');
    expect(s.lastRange).toBe('大直練習場');
  });
});

describe('swings and sessions', () => {
  it('reuses one session per user per day and lists swings newest first', async () => {
    const { sessionForDate, saveSwing, listSwings } = await import('./db');
    const db = await freshDB();
    const [user] = await listUsers(db);
    const a = await sessionForDate(db, user.id, '2026-12-17');
    const b = await sessionForDate(db, user.id, '2026-12-17');
    expect(b.id).toBe(a.id);
    const base = {
      sessionId: a.id, userId: user.id, angle: 'dtl' as const, club: '1W', video: null, thumbnail: null,
      keyframes: [], pose: null, source: { name: 'x.mov', start: 0, end: 3 }, phases: null, metrics: null,
    };
    await saveSwing(db, { ...base, id: 's1', createdAt: 1 });
    await saveSwing(db, { ...base, id: 's2', createdAt: 2 });
    expect((await listSwings(db, user.id)).map((s) => s.id)).toEqual(['s2', 's1']);
  });

  it('scores session consistency per angle and updates it on delete', async () => {
    const db = await openGolfDB(`t-${Math.random()}`);
    const [u] = await listUsers(db);
    const session = await sessionForDate(db, u.id, '2026-12-19');
    const metrics = (tempo: number) => ({ tempoRatio: { value: tempo, reliable: true } });
    const ids: string[] = [];
    for (const [i, tempo] of [3, 3, 3, 6].entries()) {
      const id = newId(); ids.push(id);
      await saveSwing(db, {
        id, sessionId: session.id, userId: u.id, angle: 'dtl', club: '7I', video: null, thumbnail: null,
        keyframes: [], pose: null, source: { name: 'x', start: 0, end: 1 }, phases: null,
        metrics: metrics(tempo), createdAt: i,
      });
    }
    const scored = (await refreshConsistency(db, session.id))!;
    expect(scored.consistency.dtl).toBeLessThan(100);
    expect(scored.consistency.faceOn).toBeUndefined();
    expect(scored.clubs).toEqual(['7I']);
    expect((await listSessionSwings(db, session.id)).map((s) => s.id)).toEqual(ids);

    await deleteSwing(db, ids[3]); // drop the odd one out
    expect((await getSession(db, session.id))!.consistency.dtl).toBe(100);
  });
});
