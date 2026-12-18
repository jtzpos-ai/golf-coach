import { useStore } from './store';

export function UserSwitcher() {
  const { users, currentUser, switchUser } = useStore();
  return (
    <div class="user-switcher" role="tablist" aria-label="切換使用者">
      {users.map((u) => (
        <button
          key={u.id}
          role="tab"
          aria-selected={u.id === currentUser.id}
          class={u.id === currentUser.id ? 'active' : ''}
          onClick={() => switchUser(u.id)}
        >
          {u.name}
        </button>
      ))}
    </div>
  );
}
