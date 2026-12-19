// Dev tool: check that the deployed site loads and its service worker activates.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 393, height: 852 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto('https://jtzpos-ai.github.io/golf-coach/');
await p.locator('.tabbar').waitFor();
console.log('title', await p.title(), '| h1', await p.locator('h1').first().textContent());
console.log('sw', await p.evaluate(async () => !!(await navigator.serviceWorker.ready).active));
await b.close();
