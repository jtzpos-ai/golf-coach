import { useStore } from '../store';

export function ProgressPage() {
  const { currentUser } = useStore();
  return (
    <>
      <h1>進步</h1>
      <section class="card">
        <p class="muted">累積幾次練習後，{currentUser.name} 的問題追蹤和成長時間軸會出現在這裡。</p>
      </section>
    </>
  );
}
