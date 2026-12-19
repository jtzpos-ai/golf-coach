// Dev tool: simulate several sessions and check issue tracking in headless Chrome.
// Usage: node tools/e2e-progress.mjs <video> [screenshotDir]   (needs the dev server)
import { chromium } from 'playwright-core';

const [video, shots = 'test-media'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu'] });
const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const tab = (name) => page.locator('.tabbar button', { hasText: name }).click();

await page.goto(process.env.APP_URL ?? 'https://localhost:5173/');
// Height so centimetre metrics exist.
await tab('設定');
await page.getByPlaceholder('用來把移動量換算成公分').first().fill('175');
await page.locator('h1').click();
await tab('練習');
await page.getByRole('button', { name: '開始今天的練習' }).click();
await page.locator('input[type=file]').setInputFiles(video);
await page.getByText(/找到 \d+ 次揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
await page.getByRole('button', { name: /儲存並分析/ }).click();
await page.getByText(/已儲存 \d+ 支揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
console.log(secs(), 'imported');

// Copy today's real swings into four earlier sessions with chosen medians.
const today = await page.evaluate(async () => {
  const m = await import('/src/storage/db.ts');
  const db = await m.openGolfDB();
  const settings = await m.getSettings(db);
  const userId = settings.currentUserId;
  const swings = await m.listSwings(db, userId);
  const plan = {
    '2026-11-21': { spineAngleChange: -12, headRiseImpactCm: 7, topPauseSec: 0.2, tempoRatio: 4.5 },
    '2026-11-28': { spineAngleChange: -4, headRiseImpactCm: 3, topPauseSec: 0.15, tempoRatio: 3.0 },
    '2026-12-05': { spineAngleChange: -3, headRiseImpactCm: 2, topPauseSec: 0.1, tempoRatio: 3.2 },
    '2026-12-12': { spineAngleChange: -2, headRiseImpactCm: 3, topPauseSec: 0.4, tempoRatio: 3.1 },
  };
  for (const [date, targets] of Object.entries(plan)) {
    const s = await m.sessionForDate(db, userId, date, '大直練習場');
    for (const [i, w] of swings.entries()) {
      const metrics = { ...w.metrics };
      for (const [k, v] of Object.entries(targets)) metrics[k] = { value: v + (i - 2) * 0.01, reliable: true };
      await m.saveSwing(db, { ...w, id: m.newId(), sessionId: s.id, metrics, createdAt: Date.parse(date) + i });
    }
    await m.saveSession(db, { ...(await m.getSession(db, s.id)), ballCount: 80 });
    await m.refreshConsistency(db, s.id);
  }
  const issues = await m.listIssues(db, userId);
  const real = swings.map((w) => w.metrics);
  const med = (k) => real.map((x) => x?.[k]?.value).filter((v) => v != null).sort((a, b) => a - b)[2];
  return {
    medians: Object.fromEntries(['spineAngleChange', 'headRiseImpactCm', 'topPauseSec', 'tempoRatio'].map((k) => [k, med(k)])),
    issues: issues.map((i) => `${i.name}=${i.status}`),
  };
});
console.log(secs(), 'today medians', JSON.stringify(today.medians));
console.log(secs(), 'issues', today.issues.join(' | '));

await page.reload();
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/e2e-home-relapse.png` });
await tab('進步');
await page.locator('h1', { hasText: '進步' }).waitFor();
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/e2e-progress.png`, fullPage: true });
await page.locator('.issue-row').first().click();
await page.waitForTimeout(1000);
await page.screenshot({ path: `${shots}/e2e-issue.png`, fullPage: true });
const cmp = page.getByRole('button', { name: /前後對比/ });
if (await cmp.count()) {
  await cmp.click();
  await page.locator('.compare-grid').waitFor();
  await page.locator('.phase-bar button').nth(2).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${shots}/e2e-before-after.png` });
  console.log(secs(), 'before/after ok');
}

// Pin a coach note from today's session.
await tab('練習');
await page.locator('.session-row').first().click();
await page.getByPlaceholder(/教練今天說了什麼/).fill('右膝要保持彎曲');
await page.locator('h1').click();
await page.getByRole('button', { name: /把教練重點變成追蹤的問題/ }).click();
await page.getByRole('button', { name: '上桿時右膝打直' }).click();
await page.getByText(/已追蹤：上桿時右膝打直/).waitFor();
await tab('進步');
await page.waitForTimeout(800);
console.log(secs(), 'pinned row:', (await page.locator('.issue-row', { hasText: '📌' }).first().textContent())?.replace(/\s+/g, ' '));
await browser.close();
