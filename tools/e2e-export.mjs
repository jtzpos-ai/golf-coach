// Dev tool: render a shareable swing video in headless Chrome and save it for inspection.
// Usage: node tools/e2e-export.mjs <video> [screenshotDir]   (needs the dev server)
import { writeFileSync } from 'node:fs';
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
await tab('設定');
await page.getByPlaceholder('用來把移動量換算成公分').nth(1).fill('162'); // Bernice
await page.locator('h1').click();
await page.locator('.user-switcher button', { hasText: 'Bernice' }).click();
await tab('練習');
await page.getByRole('button', { name: '開始今天的練習' }).click();
await page.getByPlaceholder(/教練今天說了什麼/).fill('頂點不要停太久');
await page.locator('h1').click();
await page.locator('input[type=file]').setInputFiles(video);
await page.getByText(/找到 \d+ 次揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
await page.getByRole('button', { name: /儲存並分析/ }).click();
await page.getByText(/已儲存 \d+ 支揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
console.log(secs(), 'imported (as Bernice, for the test)');

await page.locator('.thumb').first().click();
await page.locator('.stage video').waitFor();
// One hand-drawn line so the export includes annotations.
await page.locator('.phase-bar button').nth(0).click();
await page.getByRole('button', { name: /畫線/ }).click();
const canvas = page.locator('.stage canvas');
const box = await canvas.boundingBox();
await canvas.click({ position: { x: box.width * 0.55, y: box.height * 0.92 } });
await canvas.click({ position: { x: box.width * 0.15, y: box.height * 0.45 } });
await page.getByRole('button', { name: /畫線/ }).click();

await page.getByRole('button', { name: /分享（影片＋文字摘要）/ }).click();
await page.getByRole('button', { name: '0.5x 慢動作' }).click();
const r0 = Date.now();
await page.getByRole('button', { name: '製作影片' }).click();
for (let i = 0; i < 60; i++) {
  if (await page.locator('.export-preview, .sheet .error').count()) break;
  if (i % 5 === 0) console.log(secs(), 'sheet:', (await page.locator('.sheet-body').textContent()).slice(0, 80), await page.locator('.progress > div').getAttribute('style').catch(() => ''));
  await page.waitForTimeout(2000);
}
if (await page.locator('.sheet .error').count()) { console.log('ERROR', await page.locator('.sheet .error').textContent()); process.exit(1); }
await page.locator('.export-preview').waitFor({ timeout: 1000 });
console.log(secs(), `rendered in ${((Date.now() - r0) / 1000).toFixed(1)}s`);
await page.waitForFunction(() => document.querySelector('.export-preview')?.readyState >= 1);
const info = await page.evaluate(async () => {
  const v = document.querySelector('.export-preview');
  const blob = await (await fetch(v.src)).blob();
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { duration: v.duration, w: v.videoWidth, h: v.videoHeight, kb: Math.round(blob.size / 1024), b64: btoa(s),
    name: document.querySelector('a[download]')?.getAttribute('download') };
});
writeFileSync(`${shots}/e2e-export.mp4`, Buffer.from(info.b64, 'base64'));
console.log(secs(), `export: ${info.w}x${info.h}, ${info.duration.toFixed(2)}s, ${info.kb} KB, name=${info.name}`);
console.log('--- summary ---\n' + await page.locator('.summary-text').textContent() + '\n---------------');
await page.getByRole('button', { name: /分享影片＋文字/ }).click();
await page.waitForTimeout(300);
console.log(secs(), 'share click ->', await page.locator('.sheet .notice').textContent().catch(() => '(share sheet opened)'));
await page.screenshot({ path: `${shots}/e2e-export-sheet.png` });
await browser.close();
