// Live check against the REAL Google AI Mode (signed out, fresh profile).
// Opens the radio-form practice page with the default provider URL and reports
// what the extension highlighted. Makes 3 searches. Never solves CAPTCHAs: if
// Google shows one, the run reports it and stops.
//   node tests/e2e/live-google.mjs            (headless, no window)
//   LIVE_HEADED=1 node tests/e2e/live-google.mjs   (off-screen window)
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const extPath = path.resolve(here, '../../.output/chrome-mv3');
const artifacts = path.join(here, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });

function findChromium() {
  try { const p = chromium.executablePath(); if (fs.existsSync(p)) return p; } catch {}
  const pw = path.join(os.homedir(), 'AppData/Local/ms-playwright');
  for (const d of fs.readdirSync(pw).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
    const p = path.join(pw, d, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(p)) return p;
  }
}

const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}`;
const headed = !!process.env.LIVE_HEADED;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcq-lens-live-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: findChromium(),
  headless: !headed,
  viewport: { width: 1100, height: 800 },
  args: [
    `--disable-extensions-except=${extPath}`,
    `--load-extension=${extPath}`,
    ...(headed ? ['--window-position=-20000,-20000', '--disable-features=CalculateNativeWinOcclusion'] : []),
  ],
});

let exitCode = 1;
try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await sw.evaluate(async () => {
    await chrome.storage.local.set({ settings: { enabled: true, intervalSec: 3, allowedDomains: ['127.0.0.1'], highlightColor: '#22c55e', overlayOpacity: 1 } });
  });
  const page = await context.newPage();
  await page.goto(`${base}/radio-form.html`);

  const t0 = Date.now();
  let aiReport = null;
  let cache = {};
  while (Date.now() - t0 < 120_000) {
    await page.waitForTimeout(2000);
    const ai = context.pages().find((p) => p.url().includes('google.'));
    if (ai && !aiReport) {
      aiReport = { visibility: await ai.evaluate(() => document.visibilityState).catch(() => '?') };
      console.log('AI tab opened in background:', aiReport);
    }
    if (ai) {
      const u = new URL(ai.url());
      if (u.pathname.startsWith('/sorry')) { console.log('Google showed a CAPTCHA (/sorry). Stopping; not solving it.'); break; }
      if (u.hostname.startsWith('consent.')) { console.log('Google showed a consent page. Stopping.'); break; }
    }
    cache = await sw.evaluate(async () => (await chrome.storage.session.get('cache')).cache ?? {});
    const n = Object.keys(cache).length;
    console.log(`${Math.round((Date.now() - t0) / 1000)}s: ${n}/3 answered`);
    if (n >= 3) break;
  }
  for (const a of Object.values(cache)) console.log('answer:', JSON.stringify({ ok: a.ok, indices: a.indices, raw: a.raw?.slice(0, 80), error: a.error }));
  await page.screenshot({ path: path.join(artifacts, 'live-google.png') });
  const okCount = Object.values(cache).filter((a) => a.ok).length;
  console.log(`checked radios: ${await page.locator('input:checked').count()}`);
  exitCode = okCount === 3 ? 0 : 1;
  console.log(okCount === 3 ? 'LIVE PASS: 3/3 answered from real AI Mode' : `LIVE: ${okCount}/3 answered`);
} finally {
  await context.close();
  server.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}
process.exit(exitCode);
