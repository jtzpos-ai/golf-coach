import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_CLUBS } from '../../storage/db';
import { AutoSaveField } from '../AutoSaveField';
import { estimateCostUsd } from '../../coach/prompt';
import { listCoachReplies } from '../../storage/db';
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
        <p class="muted">
          金鑰只存在這支手機裡，App 會直接從手機呼叫 Claude API（使用 Claude Opus 5.5）。為了安全，建議在 Claude Console
          另外開一個只給這個 App 用的工作區和金鑰，設定每月花費上限和到期日；金鑰外流時直接在 Console 停用即可。
        </p>
        <CoachCost />
      </section>

      <StorageCard />
    </>
  );
}

function UserCard({ user }: { user: User }) {
  const { saveUser } = useStore();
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
        <AutoSaveField value={user.name} onCommit={(v) => { if (v) void commit({ name: v }); }} />
      </label>
      <label class="field">
        <span>身高（公分）</span>
        <AutoSaveField
          type="number"
          min={100}
          max={230}
          placeholder="用來把移動量換算成公分"
          value={user.heightCm?.toString() ?? ''}
          onCommit={(raw) => {
            const cm = Number(raw);
            if (!raw) void commit({ heightCm: null });
            else if (cm >= 100 && cm <= 230 && cm !== user.heightCm) void commit({ heightCm: cm });
            // Anything else is a half-typed number: wait for more.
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

/** This month's AI coach usage across both users (estimate from token counts). */
function CoachCost() {
  const { db, users } = useStore();
  const [summary, setSummary] = useState<{ count: number; usd: number } | null>(null);
  useEffect(() => {
    void (async () => {
      const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
      const replies = (await Promise.all(users.map((u) => listCoachReplies(db, u.id)))).flat()
        .filter((r) => r.createdAt >= start.getTime());
      const usd = replies.reduce((sum, r) => sum + estimateCostUsd({
        input: r.inputTokens, output: r.outputTokens, cacheWrite: r.cacheWriteTokens, cacheRead: r.cacheReadTokens,
      }), 0);
      setSummary({ count: replies.length, usd });
    })();
  }, [users]);
  if (!summary) return null;
  return (
    <div class="spread-row">
      <span>本月 AI 教練</span>
      <span class="muted">{summary.count} 次 · 約 US${summary.usd.toFixed(2)}</span>
    </div>
  );
}
