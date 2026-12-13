// Store images for the Chrome Web Store and addons.mozilla.org.
//   npm run build && node scripts/screenshots.mjs && node scripts/store-assets.mjs
// Writes store/assets/: screenshot-1-quiz.png, screenshot-2-settings.png (1280x800),
// promo-small-440x280.png, promo-marquee-1400x560.png.
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../tests/e2e/serve.mjs';
import { extPath, findChromium } from '../tests/e2e/lib.mjs';

const out = path.resolve('store/assets');
fs.mkdirSync(out, { recursive: true });
const demo = fs.readFileSync(path.resolve('test-pages/demo.html'), 'utf8');
const img = (f) => `data:image/png;base64,${fs.readFileSync(path.resolve(f)).toString('base64')}`;
const icon = img('public/icon/128.png');

const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcq-lens-store-'));
const context = await chromium.launchPersistentContext(dir, {
  executablePath: findChromium(),
  headless: true,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});
await context.route('https://learn.example.edu/**', (r) => r.fulfill({ contentType: 'text/html', body: demo }));
const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
await sw.evaluate(async (p) => chrome.storage.local.set({ settings: p }), {
  enabled: true, intervalSec: 5, allowedDomains: ['learn.example.edu'], highlightColor: '#22c55e', overlayOpacity: 0.95,
  providerUrl: `${base}/mock-ai/search?udm=50&q=`,
});

// 1. real extension on the demo quiz, exactly 1280x800
const page = await context.newPage();
await page.goto('https://learn.example.edu/biology/chapter-3');
for (let k = 0; k < 60; k++) {
  const n = await sw.evaluate(async () => Object.values((await chrome.storage.session.get('cache')).cache ?? {}).filter((a) => a.ok).length);
  if (n >= 3) break;
  await page.waitForTimeout(500);
}
await page.bringToFront();
await page.evaluate(() => scrollTo(0, 0));
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(out, 'screenshot-1-quiz.png') });

// 2..4: composed on a black canvas from the README shots
const canvas = await context.newPage();
const shell = (w, h, body) => `<!doctype html><html><head><style>
  *{box-sizing:border-box;margin:0} body{width:${w}px;height:${h}px;background:#000;color:#f5f5f5;
  font-family:system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden;display:flex;align-items:center}
  .k{color:#22c55e} .m{color:#8a8a8a}
</style></head><body>${body}</body></html>`;

await canvas.setViewportSize({ width: 1280, height: 800 });
await canvas.setContent(shell(1280, 800, `
  <div style="padding:0 72px;width:420px;flex:none">
    <img src="${icon}" width="64" height="64" style="border-radius:14px">
    <h1 style="font-size:44px;letter-spacing:-.02em;margin:22px 0 14px;line-height:1.05">Set it once.<br><span class="k">Answers appear.</span></h1>
    <p class="m" style="font-size:18px;line-height:1.5">Switch it on, allow your practice site, pick a colour. No clicks or shortcuts after that, and it never ticks or submits anything.</p>
  </div>
  <div style="flex:1;position:relative;height:800px">
    <img src="${img('docs/screenshots/settings.png')}" style="position:absolute;left:0;top:130px;width:480px;border-radius:16px">
    <img src="${img('docs/screenshots/popup.png')}" style="position:absolute;left:510px;top:300px;width:320px;border-radius:16px;border:1px solid #222">
  </div>`));
await canvas.waitForTimeout(300);
await canvas.screenshot({ path: path.join(out, 'screenshot-2-settings.png') });

await canvas.setViewportSize({ width: 440, height: 280 });
await canvas.setContent(shell(440, 280, `
  <div style="padding:0 34px">
    <div style="display:flex;align-items:center;gap:14px"><img src="${icon}" width="56" height="56" style="border-radius:12px">
    <div style="font-size:34px;font-weight:700;letter-spacing:-.02em">MCQ Lens</div></div>
    <div style="font-size:19px;line-height:1.35;margin-top:16px">See the likely answer<br><span class="k">while you practise.</span></div>
  </div>`));
await canvas.waitForTimeout(200);
await canvas.screenshot({ path: path.join(out, 'promo-small-440x280.png') });

await canvas.setViewportSize({ width: 1400, height: 560 });
await canvas.setContent(shell(1400, 560, `
  <div style="padding:0 80px;width:620px;flex:none">
    <div style="display:flex;align-items:center;gap:16px"><img src="${icon}" width="72" height="72" style="border-radius:16px">
    <div style="font-size:48px;font-weight:700;letter-spacing:-.02em">MCQ Lens</div></div>
    <div style="font-size:30px;line-height:1.3;margin-top:22px">See the likely answer<br><span class="k">while you practise.</span></div>
    <div class="m" style="font-size:17px;margin-top:16px">Google AI Mode in your own browser. Highlights only.</div>
  </div>
  <div style="flex:1;height:560px;overflow:hidden;position:relative">
    <img src="${img('docs/screenshots/quiz.png')}" style="position:absolute;left:0;top:40px;width:900px;border-radius:14px 0 0 14px">
  </div>`));
await canvas.waitForTimeout(300);
await canvas.screenshot({ path: path.join(out, 'promo-marquee-1400x560.png') });

await context.close();
server.close();
fs.rmSync(dir, { recursive: true, force: true });
for (const f of fs.readdirSync(out)) console.log(f);
