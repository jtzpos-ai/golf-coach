// Dev tool: walk the practice-log flow in headless Chrome.
// Usage: node tools/e2e-practice.mjs <video> [screenshotDir]
import { chromium } from 'playwright-core';

const [video, shots = 'test-media'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu'] });
const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';

await page.goto(process.env.APP_URL ?? 'https://localhost:5173/');
await page.getByRole('button', { name: '開始今天的練習' }).click();
await page.getByPlaceholder(/大直/).fill('大直練習場');
await page.getByRole('button', { name: '1W', exact: true }).click();
await page.getByPlaceholder('例如：100').fill('80');
await page.getByPlaceholder(/教練今天說了什麼/).fill('上桿頂點不要停太久，下桿時保持前傾');
await page.locator('h1').click(); // blur → save
await page.locator('input[type=file]').setInputFiles(video);
await page.getByText(/找到 \d+ 次揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
console.log(secs(), 'scan:', await page.locator('.sheet h2').textContent());
await page.getByRole('button', { name: /儲存並分析/ }).click();
await page.getByText(/已儲存 \d+ 支揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
console.log(secs(), 'save:', await page.locator('.notice').first().textContent());
await page.waitForTimeout(500);
await page.screenshot({ path: `${shots}/e2e-session.png`, fullPage: true });
console.log(secs(), 'consistency:', (await page.locator('.score-row').first().textContent())?.trim());

// The session page must survive a reload with everything saved.
await page.getByRole('button', { name: '‹ 練習' }).click();
await page.reload();
await page.locator('.session-row').first().waitFor();
await page.screenshot({ path: `${shots}/e2e-practice.png`, fullPage: true });
console.log(secs(), 'focus:', await page.locator('.focus-note').textContent());
console.log(secs(), 'row:', (await page.locator('.session-row').first().textContent())?.replace(/\s+/g, ' '));
await page.locator('.session-row').first().click();
const range = await page.getByPlaceholder(/大直/).inputValue();
const balls = await page.getByPlaceholder('例如：100').inputValue();
console.log(secs(), `reopened: range=${range} balls=${balls} swings=${await page.locator('.thumb').count()}`);
await browser.close();
