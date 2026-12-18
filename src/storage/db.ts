import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AppSettings, CoachReply, Issue, Session, Swing, TimelineEvent, User,
} from './types';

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

function makeUser(name: string): User {
  return {
    id: newId(), name, heightCm: null, handedness: 'right',
    clubs: [...DEFAULT_CLUBS], bestSwingIds: {},
  };
}

/** First launch: create Junho and Bernice and point settings at Junho. */
async function seed(db: DB): Promise<void> {
  if (await db.get('settings', SETTINGS_KEY)) return;
  const junho = makeUser('Junho');
  const bernice = makeUser('Bernice');
  const tx = db.transaction(['users', 'settings'], 'readwrite');
  await tx.objectStore('users').put(junho);
  await tx.objectStore('users').put(bernice);
  await tx.objectStore('settings').put(
    { currentUserId: junho.id, apiKey: '', uploadKeyframes: true, lastRange: '' },
    SETTINGS_KEY,
  );
  await tx.done;
}

export async function listUsers(db: DB): Promise<User[]> {
  return db.getAll('users');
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

/** Ask Safari not to evict our data under storage pressure. */
export async function requestPersistence(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return (await navigator.storage.persisted()) || navigator.storage.persist();
}
