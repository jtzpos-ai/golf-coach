import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { DB } from '../storage/db';
import type { AppSettings, User } from '../storage/types';

export interface AppStore {
  db: DB;
  users: User[];
  settings: AppSettings;
  currentUser: User;
  switchUser: (id: string) => Promise<void>;
  saveUser: (user: User) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
}

export const StoreContext = createContext<AppStore | null>(null);

export function useStore(): AppStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore outside StoreContext');
  return store;
}
