import { describe, expect, it } from 'vitest';
import { listIssues, listUsers, newId, openGolfDB, saveSwing, saveUser, sessionForDate } from './db';
import { recomputeUserMetrics } from './recompute';
import type { ClipPose } from '../pose/analyzeClip';

/** A pose clip whose nose rises 0.05 (normalized) from address to impact. */
function clip(): ClipPose {
  const n = 4, times = new Float32Array([0, 1, 1.3, 2]), landmarks = new Float32Array(n * 33 * 4);
  const set = (f: number, i: number, x: number, y: number) => landmarks.set([x, y, 0, 0.99], (f * 33 + i) * 4);
  for (let f = 0; f < n; f++) {
    const rise = f === 2 ? 0.05 : 0;
    set(f, 0, 0.5, 0.2 - rise); // nose
    set(f, 11, 0.48, 0.3); set(f, 12, 0.52, 0.3); // shoulders
    set(f, 23, 0.48, 0.55); set(f, 24, 0.52, 0.55); // hips
    set(f, 15, 0.55, 0.6); set(f, 16, 0.55, 0.6); // wrists
  }
  return { times, landmarks, aspect: 1 };
}

describe('recomputeUserMetrics', () => {
  it('adds centimetre metrics once a height is set and rebuilds issues', async () => {
    const db = await openGolfDB(`t-${newId()}`);
    const [u] = await listUsers(db);
    expect(u.name).toBe('Junho'); // stable order
    const session = await sessionForDate(db, u.id, '2026-12-19');
    for (let i = 0; i < 3; i++) {
      await saveSwing(db, {
        id: newId(), sessionId: session.id, userId: u.id, angle: 'dtl', club: '1W', video: null, thumbnail: null,
        keyframes: [], pose: clip(), source: { name: 'x', start: 0, end: 2 },
        phases: { address: 0, top: 1, impact: 1.3, finish: 2 }, metrics: {}, createdAt: i,
      });
    }
    await saveUser(db, { ...u, heightCm: 175 });
    await recomputeUserMetrics(db, u.id);
    const swing = (await db.getAll('swings'))[0];
    expect(swing.metrics!.headRiseImpactCm!.value).toBeGreaterThan(4);
    expect((await listIssues(db, u.id)).map((i) => i.metric)).toContain('headRiseImpactCm');
  });
});

describe('migrateMetrics', () => {
  it('recomputes once when stored metrics are from older formulas', async () => {
    const { migrateMetrics } = await import('./recompute');
    const { openGolfDB, newId, updateSettings } = await import('./db');
    const db = await openGolfDB(`migrate-${newId()}`);
    expect(await migrateMetrics(db)).toBe(false); // fresh install is current
    await updateSettings(db, { metricsVersion: 1 });
    expect(await migrateMetrics(db)).toBe(true);
    expect(await migrateMetrics(db)).toBe(false);
  });
});
