// Dev tool: backup, delete old videos (stills kept), restore on a fresh phone, filming guide.
// Usage: node tools/e2e-data.mjs <video> [outDir]   (needs the dev server)
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [video, out = 'test-media'] = process.argv.slice(2);
const url = process.env.APP_URL ?? 'https://localhost:5173/';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu'] });
const opts = { ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 };
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';

async function open() {
  const page = await (await browser.newContext(opts)).newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
  await page.goto(url);
  return page;
}
const tab = (page, name) => page.locator('.tabbar button', { hasText: name }).click();

// ---- phone A: import, back up, drop videos ----
const a = await open();
await tab(a, '練習');
await a.getByRole('button', { name: '開始今天的練習' }).click();
await a.locator('input[type=file]').setInputFiles(video);
await a.getByText(/找到 \d+ 次揮桿/).waitFor({ timeout: 20 * 60_000 });
await a.getByRole('button', { name: /儲存並分析/ }).click();
await a.getByText(/已儲存 \d+ 支揮桿/).waitFor({ timeout: 20 * 60_000 });
console.log(secs(), 'imported');

await tab(a, '設定');
await a.getByRole('button', { name: '製作備份檔' }).click();
await a.getByText('備份檔已準備好').waitFor();
const backup = await a.evaluate(async () => {
  const link = document.querySelector('a[download$=".golfbackup"]');
  const buf = new Uint8Array(await (await fetch(link.href)).arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { name: link.getAttribute('download'), b64: btoa(s) };
});
const backupPath = `${out}/${backup.name}`;
writeFileSync(backupPath, Buffer.from(backup.b64, 'base64'));
console.log(secs(), 'backup:', backup.name, (await a.getByText('備份檔已準備好').textContent()));

const before = await a.locator('.card', { hasText: '儲存空間' }).locator('p').first().textContent();
await a.locator('.video-row input').first().check();
await a.getByRole('button', { name: /刪除所選練習的影片/ }).click();
await a.getByRole('button', { name: /確定刪除/ }).click();
await a.getByText(/已刪除影片，釋放約/).waitFor({ timeout: 5 * 60_000 });
console.log(secs(), 'storage before:', before);
console.log(secs(), (await a.locator('.notice').last().textContent()));
console.log(secs(), 'storage after:', await a.locator('.card', { hasText: '儲存空間' }).locator('p').first().textContent());

await tab(a, '揮桿');
await a.locator('.thumb').first().click();
await a.locator('.stage img').waitFor();
await a.locator('.phase-bar button', { hasText: '擊球' }).click();
await a.waitForTimeout(500);
await a.screenshot({ path: `${out}/e2e-stills.png` });
console.log(secs(), 'stills view; play controls shown =', await a.locator('.controls').count(), '; share shown =', await a.getByText('分享（影片').count());

// ---- phone B: fresh install, restore ----
const b = await open();
await tab(b, '設定');
await b.locator('.file-button input').setInputFiles(backupPath);
await b.getByText(/的備份：/).waitFor();
console.log(secs(), 'restore preview:', (await b.locator('.card', { hasText: '從備份還原' }).locator('p').first().textContent()).replace(/\s+/g, ' '));
await Promise.all([b.waitForEvent('load'), b.getByRole('button', { name: '確定還原' }).click()]);
await tab(b, '揮桿');
await b.waitForTimeout(800);
console.log(secs(), 'restored swings on B:', await b.locator('.thumb').count());
await b.locator('.thumb').first().click();
await b.locator('.metrics').waitFor();
console.log(secs(), 'B swing view: metrics ok; video deleted message =', await b.getByText('影片已刪除').count());

await tab(b, '練習');
await b.locator('.session-row').first().click();
await b.getByText('怎麼拍才分析得準').click();
await b.locator('.guide').screenshot({ path: `${out}/e2e-guide.png` });
console.log(secs(), 'guide ok');
await browser.close();
