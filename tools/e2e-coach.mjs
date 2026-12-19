// Dev tool: exercise the AI coach UI against a mocked Claude API (no real key, no cost).
// Usage: node tools/e2e-coach.mjs <video> [screenshotDir]   (needs the dev server)
import { chromium } from 'playwright-core';

const [video, shots = 'test-media'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu'] });
const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const tab = (name) => page.locator('.tabbar button', { hasText: name }).click();

// ---- mock API ----
const requests = [];
let nextReply = '', nextStatus = 200;
const cors = {
  'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
  'access-control-allow-methods': 'POST, OPTIONS', 'access-control-expose-headers': '*',
};
function sse(text) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const usage = { input_tokens: 1800, output_tokens: 420, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  let out = ev('message_start', { message: { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage } });
  out += ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } });
  out += ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'sig' } });
  out += ev('content_block_stop', { index: 0 });
  out += ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } });
  for (const chunk of text.match(/[\s\S]{1,12}/g)) out += ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: chunk } });
  out += ev('content_block_stop', { index: 1 });
  out += ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 420 } });
  out += ev('message_stop', {});
  return out;
}
await page.route('https://api.anthropic.com/**', async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  requests.push({ headers: req.headers(), body: JSON.parse(req.postData()) });
  if (nextStatus !== 200) {
    return route.fulfill({ status: nextStatus, headers: { ...cors, 'content-type': 'application/json', 'x-should-retry': 'false' },
      body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
  }
  return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse(nextReply) });
});

// ---- setup: key + one imported session ----
await page.goto(process.env.APP_URL ?? 'https://localhost:5173/');
await tab('設定');
await page.getByPlaceholder('用來把移動量換算成公分').first().fill('175');
await page.getByPlaceholder('sk-ant-…').fill('sk-ant-test-not-real');
await page.locator('h1').click();
await page.waitForTimeout(800);
await tab('練習');
await page.getByRole('button', { name: '開始今天的練習' }).click();
await page.getByPlaceholder(/教練今天說了什麼/).fill('頂點不要停太久');
await page.locator('input[type=file]').setInputFiles(video);
await page.getByText(/找到 \d+ 次揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
await page.getByRole('button', { name: /儲存並分析/ }).click();
await page.getByText(/已儲存 \d+ 支揮桿|出了點問題/).waitFor({ timeout: 30 * 60_000 });
console.log(secs(), 'imported');

// ---- swing review with keyframes ----
nextReply = '## 最重要的一件事\n擊球時脊椎角度少了 **13°**，身體站起來了。\n\n- 練習：屁股貼著椅背空揮 10 次\n- 感覺提示：「胸口對著球久一點」';
await page.locator('.thumb').first().click();
await page.getByRole('button', { name: /請 AI 教練點評這支/ }).click();
await page.locator('.coach-text').first().waitFor();
await page.waitForTimeout(500);
const r1 = requests.at(-1);
const userContent = r1.body.messages[0].content;
console.log(secs(), 'swing request:', JSON.stringify({
  model: r1.body.model, effort: r1.body.output_config?.effort, fallbacks: r1.body.fallbacks,
  beta: r1.headers['anthropic-beta'], browserHeader: r1.headers['anthropic-dangerous-direct-browser-access'],
  images: userContent.filter((b) => b.type === 'image').length,
  imageKB: userContent.filter((b) => b.type === 'image').map((b) => Math.round(b.source.data.length * 0.75 / 1024)),
  hasName: JSON.stringify(r1.body).includes('Junho'), stream: r1.body.stream,
}));
console.log('--- prompt ---\n' + userContent.find((b) => b.type === 'text').text + '\n--------------');

nextReply = '每次 10 球就好，做完再正常打 5 球確認。';
await page.getByPlaceholder(/追問/).fill('這個練習要做幾球？');
await page.getByRole('button', { name: '送出' }).click();
await page.getByText('每次 10 球就好').waitFor();
const r2 = requests.at(-1);
console.log(secs(), 'follow-up history:', r2.body.messages.map((m) => `${m.role}:${Array.isArray(m.content) ? m.content.map((b) => b.type).join('+') : 'text'}`).join(' | '));
await page.locator('section.coach').screenshot({ path: `${shots}/e2e-coach-swing.png` });

// ---- session summary -> home focus ----
await page.getByRole('button', { name: '‹ 返回' }).click().catch(() => {});
await tab('揮桿'); await tab('練習');
await page.locator('.session-row').first().click();
nextReply = '這次 5 支節奏很穩定，一致性 69。\n\n## 下次練習重點\n- 頂點默數「一」就開始下桿\n- 每 5 球做一次屁股貼椅背空揮';
await page.getByRole('button', { name: '請 AI 教練總結這次練習' }).click();
await page.getByText('頂點默數').waitFor();
await page.getByRole('button', { name: '‹ 練習' }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/e2e-coach-home.png` });
console.log(secs(), 'home focus:', (await page.locator('section.card').first().textContent()).replace(/\s+/g, ' '));

// ---- error: bad key ----
nextStatus = 401;
await page.locator('.session-row').first().click();
await page.getByRole('button', { name: '重新點評' }).click();
await page.getByRole('button', { name: '請 AI 教練總結這次練習' }).click();
await page.locator('.coach .error').waitFor();
console.log(secs(), 'error shown:', await page.locator('.coach .error').textContent());
await tab('設定');
await page.waitForTimeout(500);
console.log(secs(), 'cost:', (await page.locator('.spread-row', { hasText: '本月 AI 教練' }).textContent()).replace(/\s+/g, ' '));
console.log(secs(), `requests sent: ${requests.length}`);
await browser.close();
