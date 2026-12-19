// Dev tool: check the production build works offline after the first use.
// Usage: APP_URL=http://localhost:4173/golf-coach/ node tools/e2e-offline.mjs <short video>
import { execSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const [video] = process.argv.slice(2);
const url = process.env.APP_URL ?? 'http://localhost:4173/golf-coach/';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu'] });
const context = await browser.newContext({ viewport: { width: 393, height: 852 } });
const page = await context.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const tab = (name) => page.locator('.tabbar button', { hasText: name }).click();

async function importVideo() {
  await tab('練習');
  await page.getByRole('button', { name: /開始今天的練習|繼續今天的練習/ }).click();
  await page.locator('input[type=file]').setInputFiles(video);
  await page.getByText(/找到 \d+ 次揮桿|出了點問題/).waitFor({ timeout: 20 * 60_000 });
  if (await page.getByText('出了點問題').count()) throw new Error(await page.locator('.error').first().textContent());
  await page.getByRole('button', { name: /儲存並分析/ }).click();
  await page.getByText(/已儲存 \d+ 支揮桿|出了點問題/).waitFor({ timeout: 20 * 60_000 });
  return (await page.getByText(/已儲存 \d+ 支揮桿/).textContent()).trim();
}

await page.goto(url);
await page.evaluate(() => navigator.serviceWorker.ready);
console.log(secs(), 'service worker ready; controlled =', await page.evaluate(() => !!navigator.serviceWorker.controller));
{ const r = await importVideo(); console.log(secs(), 'online import:', r); }
console.log(secs(), 'caches:', JSON.stringify(await page.evaluate(async () => {
  const out = {};
  for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname.split('/').pop());
  return out;
})));

if (process.env.STOP_SERVER) {
  // Closer to airplane mode than Chrome's offline emulation: the server is simply gone.
  const pid = execSync('lsof -ti tcp:4173 -sTCP:LISTEN').toString().trim();
  execSync(`kill ${pid}`);
  console.log(secs(), `stopped server ${pid}`);
} else if (!process.env.STAY_ONLINE) await context.setOffline(true);
await page.reload();
await page.locator('.tabbar').waitFor({ timeout: 10_000 });
console.log(secs(), 'offline reload ok:', await page.locator('h1').first().textContent());
{ const r = await importVideo(); console.log(secs(), 'second import:', r); }
await tab('揮桿');
await page.waitForTimeout(1000); console.log(secs(), 'swings listed:', await page.locator('.thumb').count(), (await page.locator('main').textContent()).slice(0, 120));
await browser.close();
