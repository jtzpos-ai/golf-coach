import { describe, expect, it } from 'vitest';
import { getSettings, listUsers, newId, openGolfDB, saveUser, updateSettings } from './db';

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
