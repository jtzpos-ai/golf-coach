import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_CLUBS } from '../../storage/db';
import type { User } from '../../storage/types';
import { useStore } from '../store';

export function SettingsPage() {
  const { users, settings, updateSettings } = useStore();
  return (
    <>
      <h1>設定</h1>
      {users.map((u) => <UserCard key={u.id} user={u} />)}

      <section class="card">
        <h2>AI 教練</h2>
        <label class="field">
          <span>Claude API 金鑰</span>
          <input
            type="password"
            autoComplete="off"
            placeholder="sk-ant-…"
            value={settings.apiKey}
            onChange={(e) => updateSettings({ apiKey: e.currentTarget.value.trim() })}
          />
        </label>
        <label class="toggle">
          <input
            type="checkbox"
            checked={settings.uploadKeyframes}
            onChange={(e) => updateSettings({ uploadKeyframes: e.currentTarget.checked })}
          />
          <span>分析時上傳 4 張關鍵截圖（完整影片不會上傳）</span>
        </label>
        <p class="muted">金鑰只存在這支手機裡。</p>
      </section>

      <StorageCard />
    </>
  );
}

function UserCard({ user }: { user: User }) {
  const { saveUser } = useStore();
  const [name, setName] = useState(user.name);
  const [height, setHeight] = useState(user.heightCm?.toString() ?? '');

  useEffect(() => {
    setName(user.name);
    setHeight(user.heightCm?.toString() ?? '');
  }, [user]);

  const commit = (patch: Partial<User>) => saveUser({ ...user, ...patch });

  const toggleClub = (club: string) => {
    const clubs = user.clubs.includes(club)
      ? user.clubs.filter((c) => c !== club)
      : DEFAULT_CLUBS.filter((c) => c === club || user.clubs.includes(c));
    void commit({ clubs });
  };

  return (
    <section class="card">
      <h2>{user.name}</h2>
      <label class="field">
        <span>名字</span>
        <input
          value={name}
          onInput={(e) => setName(e.currentTarget.value)}
          onBlur={() => name.trim() && name !== user.name && commit({ name: name.trim() })}
        />
      </label>
      <label class="field">
        <span>身高（公分）</span>
        <input
          type="number"
          inputMode="numeric"
          min={100}
          max={230}
          placeholder="用來把移動量換算成公分"
          value={height}
          onInput={(e) => setHeight(e.currentTarget.value)}
          onBlur={() => {
            const cm = Number(height);
            void commit({ heightCm: height && cm >= 100 && cm <= 230 ? cm : null });
          }}
        />
      </label>
      <div class="field">
        <span>常用球桿</span>
        <div class="chips">
          {DEFAULT_CLUBS.map((c) => (
            <button
              key={c}
              class={`chip ${user.clubs.includes(c) ? 'on' : ''}`}
              onClick={() => toggleClub(c)}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function StorageCard() {
  const [usage, setUsage] = useState<string>('計算中…');
  const [persisted, setPersisted] = useState<boolean | null>(null);

  useEffect(() => {
    navigator.storage?.estimate?.().then(({ usage = 0, quota = 0 }) => {
      const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
      setUsage(`${mb(usage)} MB／可用 ${(quota / 1024 / 1024 / 1024).toFixed(1)} GB`);
    });
    navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  return (
    <section class="card">
      <h2>儲存空間</h2>
      <p>{usage}</p>
      <p class="muted">
        {persisted === null ? '' : persisted ? '✅ 資料已設為永久保存' : '⚠️ 資料尚未設為永久保存（加入主畫面後會改善）'}
      </p>
    </section>
  );
}
