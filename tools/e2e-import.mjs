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
await browser.close();
