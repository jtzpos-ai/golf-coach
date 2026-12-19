import { DEFAULT_CLUBS } from '../../storage/db';
import { AutoSaveField } from '../AutoSaveField';
import { BackupCard, StorageCard } from './DataCards';
import { GuideLink } from '../FilmingGuide';
import type { User } from '../../storage/types';
import { useStore } from '../store';

export function SettingsPage() {
  const { users } = useStore();
  return (
    <>
      <h1>設定</h1>
      {users.map((u) => <UserCard key={u.id} user={u} />)}

      <section class="card">
        <h2>拍攝指引</h2>
        <GuideLink />
      </section>
      <BackupCard />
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

