// Dev tool: render public/icon.svg to the PNG sizes iOS and the manifest need.
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const svg = readFileSync('public/icon.svg', 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
for (const [size, name, maskable] of [[180, 'apple-touch-icon.png', true], [192, 'icon-192.png', false], [512, 'icon-512.png', false], [512, 'icon-maskable-512.png', true]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  // iOS and maskable icons get their own rounding, so fill the square edge to edge.
  const body = maskable ? svg.replace('rx="112"', 'rx="0"') : svg;
  await page.setContent(`<html><body style="margin:0;background:transparent">${body.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: `public/${name}`, omitBackground: !maskable });
  await page.close();
}
await browser.close();
