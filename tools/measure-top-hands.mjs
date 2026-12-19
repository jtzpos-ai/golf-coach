// Dev tool: hand height at the top, measured across the TILTED shoulder line.
// 0 = on the shoulder line, 1 = on the parallel line through the ears.
// Usage: node tools/measure-top-hands.mjs <video>   (needs the dev server)
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [video] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu'] });
const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 } });
await page.goto(process.env.APP_URL ?? 'https://localhost:5173/');
await page.locator('.tabbar button', { hasText: '練習' }).click();
await page.getByRole('button', { name: '開始今天的練習' }).click();
await page.locator('input[type=file]').setInputFiles(video);
await page.getByText(/找到 \d+ 次揮桿/).waitFor({ timeout: 20 * 60_000 });
await page.getByRole('button', { name: /儲存並分析/ }).click();
await page.getByText(/已儲存 \d+ 支揮桿/).waitFor({ timeout: 20 * 60_000 });

const result = await page.evaluate(async () => {
  const { openGolfDB } = await import('/src/storage/db.ts');
  const db = await openGolfDB();
  const swings = (await db.getAll('swings')).sort((a, b) => a.source.start - b.source.start);
  const W = 300, H = 533;
  const c = document.createElement('canvas'); c.width = W * swings.length; c.height = H;
  const ctx = c.getContext('2d');
  const rows = [];
  for (const [k, s] of swings.entries()) {
    const { times, landmarks, aspect } = s.pose;
    const top = times.findIndex((t) => t >= s.phases.top);
    // Points in an isotropic space (x scaled by aspect) so angles and distances are real.
    const P = (f, i) => ({ x: landmarks[(f * 33 + i) * 4] * aspect, y: landmarks[(f * 33 + i) * 4 + 1], v: landmarks[(f * 33 + i) * 4 + 3] });
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const level = (f) => {
      const ls = P(f, 11), rs = P(f, 12), ear = mid(P(f, 7), P(f, 8)), hands = mid(P(f, 15), P(f, 16));
      const dx = rs.x - ls.x, dy = rs.y - ls.y, len = Math.hypot(dx, dy);
      // Signed distance from the shoulder line, positive toward the ears.
      const n = { x: dy / len, y: -dx / len };
      const d = (p) => (p.x - ls.x) * n.x + (p.y - ls.y) * n.y;
      const sign = Math.sign(d(ear)) || 1;
      return { lv: d(hands) / d(ear), ls, rs, ear, hands, n: { x: n.x * sign, y: n.y * sign }, earD: Math.abs(d(ear)),
        tilt: Math.atan2(-(rs.y - ls.y), Math.abs(rs.x - ls.x)) * 180 / Math.PI, vis: [P(f, 11).v, P(f, 12).v] };
    };
    const L = level(top);
    rows.push({ src: s.source.start, lv: L.lv, near: [-2, -1, 1, 2].map((d) => level(top + d).lv), tilt: L.tilt, vis: L.vis });

    // Draw: frame, shoulder line (blue), parallel ear line (orange), band, hands dot.
    const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(s.video);
    await new Promise((r) => { v.onloadeddata = r; });
    v.currentTime = s.phases.top; await new Promise((r) => { v.onseeked = r; });
    ctx.drawImage(v, k * W, 0, W, H);
    ctx.save(); ctx.beginPath(); ctx.rect(k * W, 0, W, H); ctx.clip();
    const px = (p) => [k * W + (p.x / aspect) * W, p.y * H];
    const dir = { x: L.rs.x - L.ls.x, y: L.rs.y - L.ls.y }; const dl = Math.hypot(dir.x, dir.y); dir.x /= dl; dir.y /= dl;
    const lineThrough = (p, color) => {
      const a = px({ x: p.x - dir.x, y: p.y - dir.y }), b = px({ x: p.x + dir.x, y: p.y + dir.y });
      ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    };
    const earOnNormal = { x: L.ls.x + L.n.x * L.earD, y: L.ls.y + L.n.y * L.earD };
    // band
    const q = [{ x: L.ls.x - dir.x, y: L.ls.y - dir.y }, { x: L.ls.x + dir.x, y: L.ls.y + dir.y },
      { x: earOnNormal.x + dir.x, y: earOnNormal.y + dir.y }, { x: earOnNormal.x - dir.x, y: earOnNormal.y - dir.y }].map(px);
    ctx.fillStyle = 'rgba(80,200,120,0.28)'; ctx.beginPath(); ctx.moveTo(...q[0]); q.slice(1).forEach((p) => ctx.lineTo(...p)); ctx.fill();
    lineThrough(L.ls, '#3b82f6'); lineThrough(earOnNormal, '#f59e0b');
    const ok = L.lv >= 0 && L.lv <= 1;
    const [hx, hy] = px(L.hands);
    ctx.fillStyle = ok ? '#22c55e' : '#ef4444'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(hx, hy, 8, 0, 7); ctx.fill(); ctx.stroke();
    for (const p of [L.ls, L.rs]) { const [x, y] = px(p); ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(k * W, H - 40, W, 40);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 20px sans-serif';
    ctx.fillText(`@${s.source.start.toFixed(0)}s  ${L.lv.toFixed(2)} ${ok ? '✓' : L.lv < 0 ? '太低' : '太高'}`, k * W + 10, H - 13);
  }
  return { rows, img: c.toDataURL('image/jpeg', 0.85) };
});
writeFileSync('test-media/top-hands-tilted.jpg', Buffer.from(result.img.split(',')[1], 'base64'));
for (const r of result.rows) {
  console.log(`@${r.src.toFixed(1)}s level=${r.lv.toFixed(2)} ±2f: ${r.near.map((x) => x.toFixed(2)).join(' ')}  shoulder tilt=${r.tilt.toFixed(0)}°  vis L/R shoulder=${r.vis.map((x) => x.toFixed(2)).join('/')}`);
}
await browser.close();
