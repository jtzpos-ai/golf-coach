// Dev tool: import a video, print topHandLevel per swing, screenshot the top with the band.
// Usage: node tools/e2e-handlevel.mjs <video> [outDir]   (needs the dev server)
import { chromium } from 'playwright-core';

const [video, out = 'test-media'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu'] });
const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(process.env.APP_URL ?? 'https://localhost:5173/');
const tab = (n) => page.locator('.tabbar button', { hasText: n }).click();
await tab('練習');
await page.getByRole('button', { name: '開始今天的練習' }).click();
await page.locator('input[type=file]').setInputFiles(video);
await page.getByText(/找到 \d+ 次揮桿/).waitFor({ timeout: 20 * 60_000 });
await page.getByRole('button', { name: /儲存並分析/ }).click();
await page.getByText(/已儲存 \d+ 支揮桿/).waitFor({ timeout: 20 * 60_000 });

const rows = await page.evaluate(async () => {
  const { openGolfDB, listIssues } = await import('/src/storage/db.ts');
  const db = await openGolfDB();
  const swings = (await db.getAll('swings')).sort((a, b) => a.source.start - b.source.start);
  const issues = await listIssues(db, swings[0].userId);
  return { swings: swings.map((s) => [s.source.start.toFixed(0), s.metrics.topHandLevel]), issues: issues.map((i) => `${i.name}｜${i.status}｜${i.history.at(-1).median}`) };
});
for (const [t, m] of rows.swings) console.log(`@${t}s topHandLevel=${m?.value} reliable=${m?.reliable}`);
console.log('issues:', rows.issues.join(' ; '));

await page.locator('.thumb').first().click();
await page.locator('.stage video').waitFor();
await page.locator('.phase-bar button', { hasText: '頂點' }).click();
await page.waitForTimeout(800);
await page.locator('.stage').screenshot({ path: `${out}/e2e-handlevel-top.png` });
const card = page.locator('.metric', { hasText: '上桿頂點手高' });
console.log('metric card:', (await card.textContent()).replace(/\s+/g, ' '));
await browser.close();
