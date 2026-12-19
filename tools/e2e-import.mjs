// Dev tool: drive the import flow in local headless Chrome against the dev server.
// Usage: node tools/e2e-import.mjs <video> [screenshotDir]
import { chromium } from 'playwright-core';

const [video, shots = 'test-media'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu'] });
const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';

await page.goto(process.env.APP_URL ?? 'https://localhost:5173/');
await page.getByRole('button', { name: /揮桿/ }).last().click();
await page.locator('input[type=file]').setInputFiles(video);

await page.getByText(/找到 \d+ 次揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
const heading = await page.locator('.sheet h2').textContent();
console.log(secs(), 'scan:', heading);
await page.screenshot({ path: `${shots}/e2e-review.png` });
if (!/找到/.test(heading)) {
  console.log(await page.locator('.sheet').textContent());
  process.exit(1);
}

await page.getByRole('button', { name: /儲存並分析/ }).click();
await page.getByText(/已儲存 \d+ 支揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
console.log(secs(), 'save:', await page.locator('.notice, .sheet h2').first().textContent());
await page.screenshot({ path: `${shots}/e2e-list.png` });

await page.locator('.thumb').last().click();
await page.locator('.stage video').waitFor();
await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2);
// Screenshot the stage at each phase (falls back to 2s if phases are missing).
const phaseButtons = page.locator('.phase-bar button');
if (await phaseButtons.count()) {
  for (const [i, name] of ['address', 'top', 'impact', 'finish'].entries()) {
    await phaseButtons.nth(i).click();
    await page.waitForTimeout(700);
    await page.locator('.stage').screenshot({ path: `${shots}/e2e-${name}.png` });
  }
} else {
  await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 2.0; });
  await page.waitForTimeout(800);
}
await page.screenshot({ path: `${shots}/e2e-viewer.png`, fullPage: true });
console.log(secs(), 'viewer ok');

if (process.env.DRAW) {
  await page.locator('.phase-bar button').nth(0).click(); // address
  await page.getByRole('button', { name: /畫線/ }).click();
  const canvas = page.locator('.stage canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => canvas.click({ position: { x: box.width * x, y: box.height * y } });
  await at(0.55, 0.92); await at(0.15, 0.45); // a plane-style line
  await page.getByRole('button', { name: /量角度/ }).click();
  await at(0.33, 0.33); await at(0.12, 0.55); await at(0.22, 0.72); // shoulder–hip–knee
  await page.waitForTimeout(500);
  await page.locator('.stage').screenshot({ path: `${shots}/e2e-draw.png` });
  console.log(secs(), 'draw ok');
}

if (process.env.EXPORT) {
  // Dump every swing's pose + phases from IndexedDB for offline comparison.
  const dump = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('golf-coach'); r.onsuccess = () => res(r.result); r.onerror = rej; });
    const all = await new Promise((res) => { const r = db.transaction('swings').objectStore('swings').getAll(); r.onsuccess = () => res(r.result); });
    return all.map((s) => ({ source: s.source, phases: s.phases, metrics: s.metrics, aspect: s.pose?.aspect,
      times: Array.from(s.pose?.times ?? []), landmarks: Array.from(s.pose?.landmarks ?? []) }));
  });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(process.env.EXPORT, JSON.stringify(dump));
  console.log(secs(), `exported ${dump.length} swings`);
}

if (process.env.COMPARE) {
  // Mark this swing as best, open another one, check the delta, then compare side by side.
  await page.getByRole('button', { name: /設為最佳揮桿/ }).click();
  await page.getByRole('button', { name: /返回/ }).click();
  await page.locator('.thumb').first().click();
  await page.locator('.best-delta').first().waitFor({ timeout: 10_000 });
  console.log(secs(), 'best delta:', await page.locator('.best-delta').first().textContent());
  await page.getByRole('button', { name: '並排比較' }).click();
  await page.locator('.thumb').first().click();
  await page.locator('.compare-grid video').nth(1).waitFor();
  await page.waitForTimeout(1500);
  await page.locator('.phase-bar button').nth(2).click(); // impact
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${shots}/e2e-compare.png`, fullPage: true });
  console.log(secs(), 'compare ok');
}
await browser.close();
