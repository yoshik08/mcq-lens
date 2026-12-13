// README screenshots at 2x. Runs the real built extension headless on
// test-pages/demo.html served as https://learn.example.edu/… (intercepted
// locally), with the local mock AI Mode supplying the answers.
//   npm run build && node scripts/screenshots.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../tests/e2e/serve.mjs';
import { extPath, findChromium } from '../tests/e2e/lib.mjs';

const out = path.resolve('docs/screenshots');
fs.mkdirSync(out, { recursive: true });
const demo = fs.readFileSync(path.resolve('test-pages/demo.html'), 'utf8');
const DEMO_URL = 'https://learn.example.edu/biology/chapter-3';

const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcq-lens-shots-'));
const context = await chromium.launchPersistentContext(dir, {
  executablePath: findChromium(),
  headless: true,
  viewport: { width: 1200, height: 1180 },
  deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});
await context.route('https://learn.example.edu/**', (r) => r.fulfill({ contentType: 'text/html', body: demo }));
const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const extId = sw.url().split('/')[2];
await sw.evaluate(async (p) => chrome.storage.local.set({ settings: p }), {
  enabled: true,
  intervalSec: 5,
  allowedDomains: ['learn.example.edu'],
  highlightColor: '#22c55e',
  overlayOpacity: 0.95,
  providerUrl: `${base}/mock-ai/search?udm=50&q=`,
});

// 1. the quiz with highlights + panel
const page = await context.newPage();
await page.goto(DEMO_URL);
for (let k = 0; k < 60; k++) {
  const n = await sw.evaluate(async () => Object.values((await chrome.storage.session.get('cache')).cache ?? {}).filter((a) => a.ok).length);
  if (n >= 3) break;
  await page.waitForTimeout(500);
}
await page.bringToFront();
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(out, 'quiz.png') });
console.log('quiz.png');

// 2. popup, as if opened on the quiz tab
const popup = await context.newPage();
await popup.setViewportSize({ width: 324, height: 200 });
await popup.addInitScript((url) => {
  const real = chrome.tabs.query.bind(chrome.tabs);
  chrome.tabs.query = (q) => (q && q.active ? Promise.resolve([{ id: 1, url }]) : real(q));
}, DEMO_URL);
await popup.goto(`chrome-extension://${extId}/popup.html`);
await popup.waitForTimeout(600);
await popup.locator('body').screenshot({ path: path.join(out, 'popup.png') });
console.log('popup.png');

// 3. settings page
const opts = await context.newPage();
await opts.setViewportSize({ width: 680, height: 900 });
await opts.goto(`chrome-extension://${extId}/options.html`);
await opts.waitForTimeout(500);
await opts.locator('details').evaluate((d) => (d.open = false));
await opts.locator('body').screenshot({ path: path.join(out, 'settings.png') });
console.log('settings.png');

await context.close();
server.close();
fs.rmSync(dir, { recursive: true, force: true });
