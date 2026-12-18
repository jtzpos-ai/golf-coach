import { useStore } from '../store';

export function PracticePage() {
  const { currentUser } = useStore();
  return (
    <>
      <h1>練習</h1>
      <section class="card">
        <h2>本週重點</h2>
        <p class="muted">還沒有紀錄。完成第一次練習後，教練重點和 AI 建議會顯示在這裡。</p>
      </section>
      <button class="primary big" disabled>開始今天的練習</button>
      <p class="muted center">（{currentUser.name} 的練習紀錄功能將在階段 5 完成）</p>
    </>
  );
}
