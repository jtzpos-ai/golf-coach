import { useCallback, useEffect, useState } from 'preact/hooks';
import { migrateMetrics, recomputeUserMetrics } from '../storage/recompute';
import * as storage from '../storage/db';
import type { AppSettings, User } from '../storage/types';
import { StoreContext, type AppStore } from './store';
import { UserSwitcher } from './UserSwitcher';
import { PracticePage } from './pages/PracticePage';
import { SwingsPage } from './pages/SwingsPage';
import { ProgressPage } from './pages/ProgressPage';
import { SettingsPage } from './pages/SettingsPage';

type Tab = 'practice' | 'swings' | 'progress' | 'settings';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'practice', label: '練習', icon: '🏌️' },
  { id: 'swings', label: '揮桿', icon: '📹' },
  { id: 'progress', label: '進步', icon: '📈' },
  { id: 'settings', label: '設定', icon: '⚙️' },
];

export function App() {
  const [db, setDb] = useState<storage.DB | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [tab, setTab] = useState<Tab>('practice');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const db = await storage.openGolfDB();
      await migrateMetrics(db);
      setUsers(await storage.listUsers(db));
      setSettings(await storage.getSettings(db));
      setDb(db);
      void storage.requestPersistence();
    })().catch((e) => setError(String(e)));
  }, []);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    if (db) setSettings(await storage.updateSettings(db, patch));
  }, [db]);

  const saveUser = useCallback(async (user: User) => {
    if (!db) return;
    const before = users.find((u) => u.id === user.id);
    await storage.saveUser(db, user);
    setUsers(await storage.listUsers(db));
    // Stored metrics depend on height and handedness.
    if (before && (before.heightCm !== user.heightCm || before.handedness !== user.handedness)) {
      await recomputeUserMetrics(db, user.id);
    }
  }, [db, users]);

  if (error) return <div class="page"><p class="error">無法開啟資料庫：{error}</p></div>;
  if (!db || !settings) return <div class="page"><p>載入中…</p></div>;

  const currentUser = users.find((u) => u.id === settings.currentUserId) ?? users[0];
  const store: AppStore = {
    db, users, settings, currentUser, saveUser, updateSettings,
    switchUser: (id) => updateSettings({ currentUserId: id }),
  };

  return (
    <StoreContext.Provider value={store}>
      <header class="topbar">
        <span class="brand">⛳ Golf Coach</span>
        <UserSwitcher />
      </header>
      <main class="page">
        {tab === 'practice' && <PracticePage />}
        {tab === 'swings' && <SwingsPage />}
        {tab === 'progress' && <ProgressPage />}
        {tab === 'settings' && <SettingsPage />}
      </main>
      <nav class="tabbar">
        {TABS.map((t) => (
          <button key={t.id} class={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            <span class="icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </StoreContext.Provider>
  );
}
