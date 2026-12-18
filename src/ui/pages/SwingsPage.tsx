import { useStore } from '../store';

export function SwingsPage() {
  const { currentUser } = useStore();
  return (
    <>
      <h1>揮桿</h1>
      <section class="card">
        <p class="muted">{currentUser.name} 還沒有揮桿影片。</p>
        <p class="muted">影片匯入與自動分析將在階段 2 完成。</p>
      </section>
    </>
  );
}
