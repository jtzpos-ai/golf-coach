import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { consistency } from '../consistency/consistency';
import { trackIssues } from '../issues/issues';
import type {
  AppSettings, CoachReply, Issue, Session, Swing, TimelineEvent, User,
} from './types';

export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

interface GolfDB extends DBSchema {
  users: { key: string; value: User };
  sessions: { key: string; value: Session; indexes: { byUser: string } };
  swings: { key: string; value: Swing; indexes: { bySession: string; byUser: string } };
  coachReplies: { key: string; value: CoachReply; indexes: { byUser: string } };
  issues: { key: string; value: Issue; indexes: { byUser: string } };
  timelineEvents: { key: string; value: TimelineEvent; indexes: { byUser: string } };
  settings: { key: string; value: AppSettings };
}

export type DB = IDBPDatabase<GolfDB>;

const DB_NAME = 'golf-coach';
const SETTINGS_KEY = 'app';

export const DEFAULT_CLUBS = ['1W', '5W', '7I', '9I', 'PW', 'SW', 'PT'];

export function newId(): string {
  return crypto.randomUUID();
}

export async function openGolfDB(name = DB_NAME): Promise<DB> {
  const db = await openDB<GolfDB>(name, 1, {
    upgrade(db) {
      db.createObjectStore('users', { keyPath: 'id' });
      db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('byUser', 'userId');
      const swings = db.createObjectStore('swings', { keyPath: 'id' });
      swings.createIndex('bySession', 'sessionId');
      swings.createIndex('byUser', 'userId');
      db.createObjectStore('coachReplies', { keyPath: 'id' }).createIndex('byUser', 'userId');
      db.createObjectStore('issues', { keyPath: 'id' }).createIndex('byUser', 'userId');
      db.createObjectStore('timelineEvents', { keyPath: 'id' }).createIndex('byUser', 'userId');
      db.createObjectStore('settings');
    },
  });
  await seed(db);
  return db;
}

function makeUser(name: string, createdAt: number): User {
  return {
    id: newId(), name, createdAt, heightCm: null, handedness: 'right',
    clubs: [...DEFAULT_CLUBS], bestSwingIds: {},
  };
}

/** First launch: create Junho and Bernice and point settings at Junho. */
async function seed(db: DB): Promise<void> {
  if (await db.get('settings', SETTINGS_KEY)) return;
  const junho = makeUser('Junho', 1);
  const bernice = makeUser('Bernice', 2);
  const tx = db.transaction(['users', 'settings'], 'readwrite');
  await tx.objectStore('users').put(junho);
  await tx.objectStore('users').put(bernice);
  await tx.objectStore('settings').put(
    { currentUserId: junho.id, apiKey: '', uploadKeyframes: true, lastRange: '' },
    SETTINGS_KEY,
  );
  await tx.done;
}

/** In a stable order (keys are random UUIDs, so storage order isn't). */
export async function listUsers(db: DB): Promise<User[]> {
  return (await db.getAll('users')).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.name.localeCompare(b.name));
}

export async function saveUser(db: DB, user: User): Promise<void> {
  await db.put('users', user);
}

export async function getSettings(db: DB): Promise<AppSettings> {
  const s = await db.get('settings', SETTINGS_KEY);
  if (!s) throw new Error('settings missing');
  return s;
}

export async function updateSettings(db: DB, patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = { ...(await getSettings(db)), ...patch };
  await db.put('settings', next, SETTINGS_KEY);
  return next;
}

export async function listSessions(db: DB, userId: string): Promise<Session[]> {
  const all = await db.getAllFromIndex('sessions', 'byUser', userId);
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

/** The session for `userId` on `date`, created if needed. */
export async function sessionForDate(db: DB, userId: string, date: string, range = ''): Promise<Session> {
  const existing = (await listSessions(db, userId)).find((s) => s.date === date);
  if (existing) return existing;
  const session: Session = {
    id: newId(), userId, date, range, clubs: [], ballCount: null, coachNote: '',
    consistency: {}, aiSummaryId: null, createdAt: Date.now(),
  };
  await db.put('sessions', session);
  return session;
}

export async function getSession(db: DB, id: string): Promise<Session | undefined> {
  return db.get('sessions', id);
}

export async function saveSession(db: DB, session: Session): Promise<void> {
  await db.put('sessions', session);
}

/** A session's swings, oldest first (the order they were hit). */
export async function listSessionSwings(db: DB, sessionId: string): Promise<Swing[]> {
  const all = await db.getAllFromIndex('swings', 'bySession', sessionId);
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export async function countSessionSwings(db: DB, sessionId: string): Promise<number> {
  return db.countFromIndex('swings', 'bySession', sessionId);
}

/** Recompute and store a session's consistency score per camera angle. */
export async function refreshConsistency(db: DB, sessionId: string): Promise<Session | undefined> {
  const session = await getSession(db, sessionId);
  if (!session) return undefined;
  const swings = await listSessionSwings(db, sessionId);
  const next: Session['consistency'] = {};
  for (const angle of ['dtl', 'faceOn'] as const) {
    const r = consistency(swings.filter((s) => s.angle === angle && s.metrics).map((s) => s.metrics!));
    if (r) next[angle] = r.score;
  }
  const clubs = [...new Set([...session.clubs, ...swings.map((s) => s.club).filter(Boolean)])];
  const updated = { ...session, consistency: next, clubs };
  await saveSession(db, updated);
  await refreshIssues(db, session.userId);
  return updated;
}

/** Rebuild a user's issues and growth timeline from all their sessions. */
export async function refreshIssues(db: DB, userId: string): Promise<void> {
  const [user, sessions, swings] = await Promise.all([
    db.get('users', userId),
    db.getAllFromIndex('sessions', 'byUser', userId),
    db.getAllFromIndex('swings', 'byUser', userId),
  ]);
  const points = sessions.map((s) => ({
    sessionId: s.id, date: s.date, createdAt: s.createdAt,
    swings: swings.filter((w) => w.sessionId === s.id).map((w) => ({ angle: w.angle, metrics: w.metrics })),
  }));
  const { issues, events } = trackIssues(userId, points, user?.issuePins ?? []);
  const tx = db.transaction(['issues', 'timelineEvents'], 'readwrite');
  const iStore = tx.objectStore('issues'), eStore = tx.objectStore('timelineEvents');
  for (const k of await iStore.index('byUser').getAllKeys(userId)) await iStore.delete(k);
  for (const k of await eStore.index('byUser').getAllKeys(userId)) await eStore.delete(k);
  for (const i of issues) await iStore.put(i);
  for (const e of events) await eStore.put(e);
  await tx.done;
}

export async function listIssues(db: DB, userId: string): Promise<Issue[]> {
  return db.getAllFromIndex('issues', 'byUser', userId);
}

/** Newest first. */
export async function listTimeline(db: DB, userId: string): Promise<TimelineEvent[]> {
  const all = await db.getAllFromIndex('timelineEvents', 'byUser', userId);
  return all.sort((a, b) => b.date.localeCompare(a.date));
}

export async function saveSwing(db: DB, swing: Swing): Promise<void> {
  await db.put('swings', swing);
}

export async function getSwing(db: DB, id: string): Promise<Swing | undefined> {
  return db.get('swings', id);
}

/** Newest first. */
export async function listSwings(db: DB, userId: string): Promise<Swing[]> {
  const all = await db.getAllFromIndex('swings', 'byUser', userId);
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

/** Every swing of every user, newest first. */
export async function listAllSwings(db: DB): Promise<Swing[]> {
  return (await db.getAll('swings')).sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteSwing(db: DB, id: string): Promise<void> {
  const swing = await db.get('swings', id);
  await db.delete('swings', id);
  if (swing) await refreshConsistency(db, swing.sessionId);
}

export async function saveCoachReply(db: DB, reply: CoachReply): Promise<void> {
  await db.put('coachReplies', reply);
}

/** Newest first. */
export async function listCoachReplies(db: DB, userId: string): Promise<CoachReply[]> {
  const all = await db.getAllFromIndex('coachReplies', 'byUser', userId);
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getCoachReply(db: DB, id: string): Promise<CoachReply | undefined> {
  return db.get('coachReplies', id);
}

/** Ask Safari not to evict our data under storage pressure. */
export async function requestPersistence(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return (await navigator.storage.persisted()) || navigator.storage.persist();
}
