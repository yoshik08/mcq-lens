// Firefox suite: the real built add-on (.output/firefox-mv3) in real, headless
// Firefox via Puppeteer + WebDriver BiDi, against the practice pages and the mock
// AI Mode. Highlights are verified from screenshot pixels, as in the Chrome suite.
//   npm run build:firefox && node tests/e2e/firefox.mjs [section ...]
// FIREFOX=<path to firefox.exe> overrides the default install location.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, stats, control } from './serve.mjs';
import { rightIndex } from './stress-pages.mjs';
import { decodePng, isMagenta, reporter, artifacts, MAGENTA } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(here, '../../.output/firefox-mv3');
const FIREFOX = process.env.FIREFOX ?? 'C:/Program Files/Mozilla Firefox/firefox.exe';
const UUID = '3c1b1c0e-6d2b-4a51-9e4e-6f0c7a1d9b01';
const ADDON_ID = 'mcq-lens@yoshik.xyz';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.argv.slice(2);
const { results, check, failed } = reporter();

if (!fs.existsSync(path.join(extDir, 'manifest.json'))) throw new Error('Build first: npm run build:firefox');
if (!fs.existsSync(FIREFOX)) throw new Error(`Firefox not found at ${FIREFOX} (set FIREFOX=...)`);

const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}`;

function resetStats() {
  stats.requests.length = 0;
  stats.maxConcurrent = 0;
  stats.blocked = 0;
  control.captcha = false;
  control.answerDelayMs = 100;
}
const countReq = (frag) => stats.requests.filter((q) => q.includes(frag)).length;

async function launch() {
  const browser = await puppeteer.launch({
    browser: 'firefox',
    executablePath: FIREFOX,
    headless: true,
    // lets the test script reach the add-on's own pages (moz-extension://)
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    extraPrefsFirefox: { 'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: UUID }) },
  });
  await browser.installExtension(extDir);
  // the add-on opens its settings (#welcome) on install: that tab is our handle
  let ext;
  for (let k = 0; k < 60 && !ext; k++) {
    for (const p of await browser.pages()) {
      const href = await p.evaluate(() => location.href).catch(() => '');
      if (href.startsWith(`moz-extension://${UUID}/options.html`)) ext = p;
    }
    if (!ext) await sleep(200);
  }
  if (!ext) throw new Error('welcome/settings tab never opened');
  const set = (patch) =>
    ext.evaluate(async (p) => {
      const cur = (await browser.storage.local.get('settings')).settings ?? {};
      await browser.storage.local.set({ settings: { ...cur, ...p } });
    }, patch);
  const cache = () => ext.evaluate(async () => (await browser.storage.session.get('cache')).cache ?? {});
  const newPage = async () => {
    const p = await browser.newPage();
    await p.setViewport({ width: 1100, height: 800 });
    return p;
  };
  return { browser, ext, set, cache, newPage };
}

/**
 * Viewport rect of an element or Range given as a JS expression evaluated in the
 * page (it may reach into iframes and shadow roots). Scrolls it into view first.
 */
async function rectOf(page, expr) {
  return page
    .evaluate((src) => {
      const t = new Function(`return (${src});`)();
      if (!t) return null;
      const el = t instanceof Range ? t.startContainer.parentElement : t;
      el.scrollIntoView({ block: 'center' });
      const r = t.getBoundingClientRect();
      let x = r.left, y = r.top;
      for (let w = el.ownerDocument.defaultView; w && w.frameElement; w = w.parent) {
        const fr = w.frameElement.getBoundingClientRect();
        x += fr.left;
        y += fr.top;
      }
      return { x, y, w: r.width, h: r.height };
    }, expr)
    .catch(() => null);
}

async function isHighlighted(page, expr) {
  const r = await rectOf(page, expr);
  if (!r || !r.w) return false;
  await sleep(150);
  const img = decodePng(Buffer.from(await page.screenshot()));
  const x = r.x - 3;
  return [0.3, 0.5, 0.7].map((f) => r.y + r.h * f).filter((y) => isMagenta(img.px(x, y))).length >= 2;
}

async function waitHighlighted(page, expr, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await isHighlighted(page, expr)) return true;
    await sleep(400);
  }
  return false;
}

// expressions for the generated stress pages
const fsLabel = (prefix, i, k) => `document.querySelectorAll('fieldset[data-q="${prefix}-${i}"] label')[${k}]`;
const right = (prefix, i) => fsLabel(prefix, i, rightIndex(i));
const wrong = (prefix, i) => fsLabel(prefix, i, (rightIndex(i) + 1) % 4);
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)})`;

async function section(name, fn, settings = {}) {
  if (only.length && !only.includes(name)) return;
  console.log(`\n=== firefox: ${name} ===`);
  resetStats();
  const t0 = Date.now();
  let b;
  try {
    b = await launch();
    await b.set({ enabled: true, intervalSec: 2, allowedDomains: ['127.0.0.1'], highlightColor: MAGENTA, overlayOpacity: 1, providerUrl: `${base}/mock-ai/search?udm=50&q=`, ...settings });
    await fn(b);
  } catch (e) {
    check(`${name}: section crashed`, false, String(e?.stack ?? e).slice(0, 300));
  } finally {
    console.log(`(${name} took ${Math.round((Date.now() - t0) / 1000)}s, ${stats.requests.length} searches)`);
    await b?.browser.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
await section('basics', async ({ ext, set, cache, newPage, browser }) => {
  check('welcome tab opens on install', (await ext.evaluate(() => !document.getElementById('welcome').hidden)) === true);
  check('site access granted at install', await ext.evaluate(() => browser.permissions.contains({ origins: ['<all_urls>'] })));

  // off by default: a fresh profile has no settings
  await ext.evaluate(() => browser.storage.local.remove('settings'));
  const idle = await newPage();
  await idle.goto(`${base}/radio-form.html`);
  await sleep(2500);
  check('disabled by default: no searches', stats.requests.length === 0, `${stats.requests.length}`);
  await idle.close();
  await set({ enabled: true, intervalSec: 2, allowedDomains: ['127.0.0.1'], highlightColor: MAGENTA, overlayOpacity: 1, providerUrl: `${base}/mock-ai/search?udm=50&q=` });

  const page = await newPage();
  await page.goto(`${base}/radio-form.html`);
  const lab = (t) => byText('label', t);
  check('radio/legend: Paris highlighted', await waitHighlighted(page, lab('Paris')));
  check('radio/legend: Berlin not highlighted', !(await isHighlighted(page, lab('Berlin'))));
  check('radio/label[for]: Mars highlighted', await waitHighlighted(page, `document.querySelector('label[for=q2b]')`));
  check('radio/plain wrapper: Pacific highlighted', await waitHighlighted(page, `[...document.querySelectorAll('span')].find((s) => s.textContent === 'Pacific Ocean').parentElement`));
  check('never selects an option', (await page.evaluate(() => document.querySelectorAll('input:checked').length)) === 0);
  check('never submits', (await page.evaluate(() => document.body.dataset.submitted)) === undefined);
  check('one background AI tab', (await Promise.all((await browser.pages()).map((p) => p.evaluate(() => location.href).catch(() => '')))).filter((u) => u.includes('/mock-ai/')).length === 1);
  check('quiz tab stayed visible', (await page.evaluate(() => document.visibilityState)) === 'visible');
  await page.screenshot({ path: path.join(artifacts, 'ff-radio-form.png') });

  const before = stats.requests.length;
  await page.reload();
  check('cached after reload', await waitHighlighted(page, lab('Paris'), 10000));
  await sleep(2500);
  check('no duplicate searches after reload', stats.requests.length === before, `${stats.requests.length - before} new`);

  await page.goto(`${base}/text-list.html`);
  check('text: "B) Au"', await waitHighlighted(page, byText('div', 'B) Au')));
  check('text: "(b) 6"', await waitHighlighted(page, byText('li', '(b) 6')));
  check('text: "Carbon dioxide"', await waitHighlighted(page, byText('li', 'Carbon dioxide')));

  await page.goto(`${base}/quiz-app.html`);
  check('app/buttons: Shakespeare', await waitHighlighted(page, byText('#app button', 'William Shakespeare')));
  check('app/aria: JavaScript', await waitHighlighted(page, byText('[role=radio]', 'JavaScript')));
  check('app/checkbox multi: 2', await waitHighlighted(page, byText('label', '2')));
  check('app/checkbox multi: 7', await waitHighlighted(page, byText('label', '7')));
  check('app/checkbox multi: 4 not highlighted', !(await isHighlighted(page, byText('label', '4'))));
  await page.click('#next');
  check('question changed: 144', await waitHighlighted(page, byText('#app button', '144')));
  check('extension never clicked an option', (await page.evaluate(() => document.body.dataset.clicked)) === undefined);

  await page.goto(`${base}/modal.html`);
  check('modal: highlight above the dialog (top layer)', await waitHighlighted(page, byText('dialog label', '100 °C')));
  await page.screenshot({ path: path.join(artifacts, 'ff-modal.png') });

  await page.goto(`${base}/sensitive.html`);
  check('sensitive: Heart', await waitHighlighted(page, byText('label', 'Heart')));
  const sq = stats.requests.find((q) => q.includes('pumps blood')) ?? '';
  check('sensitive: redacted before sending', !/jane\.doe|4111|415|@/.test(sq) && sq.includes('[email]'), sq.split('\n')[2]);
  check('every search starts with the instruction', stats.requests.every((q) => q.startsWith('Answer only with the correct option')));
  check('never two searches at once', stats.maxConcurrent === 1);
  check('no question searched twice', stats.requests.length === new Set(stats.requests).size);

  await page.goto(`${base}/radio-form.html`);
  await waitHighlighted(page, lab('Paris'), 10000);
  await set({ highlightColor: '#00ffff' });
  await sleep(500);
  check('color change applies live', !(await isHighlighted(page, lab('Paris'))));
  await set({ highlightColor: MAGENTA, allowedDomains: ['example.org'] });
  await sleep(600);
  check('removing the domain removes the overlay', (await page.evaluate(() => document.querySelectorAll('mcq-lens-overlay').length)) === 0);
  await set({ allowedDomains: ['127.0.0.1'] });
  check('re-allowed: highlight back', await waitHighlighted(page, lab('Paris'), 10000));
  await set({ enabled: false });
  await sleep(600);
  check('turning off removes the overlay', (await page.evaluate(() => document.querySelectorAll('mcq-lens-overlay').length)) === 0);

  // popup renders inside the extension (tab)
  await ext.evaluate((u) => (location.href = u), `moz-extension://${UUID}/popup.html`);
  await sleep(700);
  check('popup renders', (await ext.evaluate(() => !!document.getElementById('enabled'))) === true);
  check('popup: no access warning when access is granted', (await ext.evaluate(() => document.getElementById('perm').hidden)) === true);
});

// ---------------------------------------------------------------------------
await section('layouts', async ({ newPage }) => {
  const page = await newPage();
  await page.goto(`${base}/stress/bare`);
  // the same range the extension builds: from just after the radio to the end of the text
  const rangeExpr = (i) => `(() => { const s = [...document.querySelectorAll('span.t')].find((e) => e.textContent === 'BARE-${i}'); const r = document.createRange(); r.setStartAfter(s.previousElementSibling); r.setEndAfter(s); return r; })()`;
  check('bare <input> text<br>: BARE-1 (text range)', await waitHighlighted(page, rangeExpr(1)));
  check('bare <input> text<br>: BARE-2 (text range)', await waitHighlighted(page, rangeExpr(2)));
  await page.goto(`${base}/stress/table`);
  const row = (i) => `[...document.querySelectorAll('table[data-q="TABLE-${i}"] tr')].find((tr) => tr.textContent.trim() === 'TABLE-${i}')`;
  check('table rows: TABLE-1', await waitHighlighted(page, row(1)));
  check('table rows: TABLE-2', await waitHighlighted(page, row(2)));
  await page.goto(`${base}/stress/select`);
  check('dropdown: boxed', await waitHighlighted(page, `document.getElementById('s1')`));
  check('dropdown: answers right', countReq('SELECT-1?') === 1);
  await page.goto(`${base}/stress/shadow`);
  const sh = (i) => `document.querySelector('quiz-card[data-i="${i}"]').shadowRoot.querySelectorAll('label')[${rightIndex(i)}]`;
  check('shadow DOM: SHADOW-1', await waitHighlighted(page, sh(1)));
  check('shadow DOM: SHADOW-2', await waitHighlighted(page, sh(2)));
  await page.goto(`${base}/stress/iframe`);
  check('iframe: LONG-1', await waitHighlighted(page, `document.querySelector('iframe').contentDocument.querySelectorAll('fieldset[data-q="LONG-1"] label')[${rightIndex(1)}]`));
});

// ---------------------------------------------------------------------------
await section('hostile', async ({ newPage }) => {
  const page = await newPage();
  await page.goto(`${base}/stress/hostile`);
  check('hostile: highlighted', await waitHighlighted(page, right('HOST', 1)));
  let seen = 0;
  for (let k = 0; k < 8; k++) { if (await isHighlighted(page, right('HOST', 1))) seen++; await sleep(500); }
  check('hostile: stays visible while the page fights it', seen >= 7, `${seen}/8`);
});

// ---------------------------------------------------------------------------
await section('rerender', async ({ newPage }) => {
  const page = await newPage();
  await page.goto(`${base}/stress/rerender`);
  const ans = (q) => `[...document.querySelectorAll('.answer')].find((e) => e.textContent.trim() === 'RR-${q}')`;
  check('rerender: RR-1 highlighted through 300ms re-renders', await waitHighlighted(page, ans(1)));
  await sleep(5000);
  check('rerender: countdown causes no new searches', countReq('RR-1?') === 1, `${countReq('RR-1?')}`);
  await page.click('#next');
  check('rerender: RR-2 after Next', await waitHighlighted(page, ans(2)));
});

// ---------------------------------------------------------------------------
await section('long', async ({ newPage }) => {
  const page = await newPage();
  await page.goto(`${base}/stress/long?n=15`);
  let ok = 0, bad = 0;
  for (let i = 1; i <= 15; i++) {
    if (await waitHighlighted(page, right('LONG', i), 45000)) ok++;
    if (await isHighlighted(page, wrong('LONG', i))) bad++;
  }
  check('long: 15/15 right', ok === 15, `${ok}/15`);
  check('long: no wrong highlights', bad === 0, `${bad}`);
  check('long: one search per question', stats.requests.length === 15, `${stats.requests.length}`);
  check('long: never overlapping', stats.maxConcurrent === 1);
});

// ---------------------------------------------------------------------------
await section('failures', async ({ newPage, cache }) => {
  const page = await newPage();
  await page.goto(`${base}/stress/failures`);
  const t0 = Date.now();
  const ok = (await waitHighlighted(page, right('OK', 1), 90000)) && (await waitHighlighted(page, right('OK', 2), 30000));
  const took = Math.round((Date.now() - t0) / 1000);
  check('failures: good questions answered after bad ones', ok, `${took}s`);
  check('failures: queue not blocked for long (< 60s)', took < 60, `${took}s`);
  const c = Object.values(await cache());
  check('failures: nonsense recorded as not in options', c.some((a) => !a.ok && a.error === 'answer not in options'));
  check('failures: stuck answer accepted once stable', c.some((a) => a.ok && a.raw?.includes('FAIL-2')));
});

// ---------------------------------------------------------------------------
await section('captcha', async ({ newPage, browser, cache }) => {
  control.captcha = true;
  const page = await newPage();
  await page.goto(`${base}/stress/long?n=3`);
  await sleep(15000);
  check('captcha: backs off (≤ 2 hits in 15s)', stats.blocked <= 2 && stats.blocked >= 1, `${stats.blocked}`);
  check('captcha: nothing answered while blocked', Object.keys(await cache()).length === 0);
  let ai;
  for (const p of await browser.pages()) if ((await p.evaluate(() => location.pathname).catch(() => '')).startsWith('/sorry')) ai = p;
  check('captcha: Google tab left on the CAPTCHA', !!ai);
  control.captcha = false;
  const t0 = Date.now();
  await ai?.evaluate((u) => (location.href = u), `${base}/mock-ai/search?udm=50&q=solved`);
  await page.bringToFront();
  const first = await waitHighlighted(page, right('LONG', 1), 30000);
  const firstAt = Math.round((Date.now() - t0) / 1000);
  let ok = first ? 1 : 0;
  for (let i = 2; i <= 3; i++) if (await waitHighlighted(page, right('LONG', i), 30000)) ok++;
  check('captcha: resumes after solving', ok === 3, `${ok}/3 in ${Math.round((Date.now() - t0) / 1000)}s`);
  check('captcha: first answer within 10s of solving', first && firstAt <= 10, `${firstAt}s`);
});

// ---------------------------------------------------------------------------
await section('tab-closed', async ({ newPage, browser }) => {
  control.answerDelayMs = 6000;
  const page = await newPage();
  await page.goto(`${base}/stress/long?n=3`);
  let ai;
  for (let k = 0; k < 40 && !ai; k++) {
    await sleep(250);
    for (const p of await browser.pages()) if ((await p.evaluate(() => location.href).catch(() => '')).includes('/mock-ai/')) ai = p;
  }
  await sleep(500);
  await ai?.close();
  control.answerDelayMs = 100;
  const t0 = Date.now();
  let ok = 0;
  for (let i = 1; i <= 3; i++) if (await waitHighlighted(page, right('LONG', i), 60000)) ok++;
  check('tab closed mid-search: all answered', ok === 3, `${ok}/3`);
  check('tab closed mid-search: recovers < 20s', (Date.now() - t0) / 1000 < 20, `${Math.round((Date.now() - t0) / 1000)}s`);
});

// ---------------------------------------------------------------------------
await section('hidden-ai-tab', async ({ newPage, browser }) => {
  const page = await newPage();
  await page.goto(`${base}/stress/long?n=4`);
  const vis = [];
  let ok = 0;
  for (let i = 1; i <= 4; i++) {
    for (const p of await browser.pages()) {
      const [href, v] = await p.evaluate(() => [location.href, document.visibilityState]).catch(() => ['', '']);
      if (href.includes('/mock-ai/')) vis.push(v);
    }
    if (await waitHighlighted(page, right('LONG', i), 45000)) ok++;
  }
  check('AI tab is a hidden background tab in Firefox', vis.length > 0 && vis.every((v) => v === 'hidden'), JSON.stringify(vis));
  check('answers arrive from the hidden tab', ok === 4, `${ok}/4`);
});

// ---------------------------------------------------------------------------
await section('toggle-spam', async ({ newPage, set }) => {
  const page = await newPage();
  await page.goto(`${base}/stress/long?n=2`);
  await waitHighlighted(page, right('LONG', 1), 30000);
  for (let k = 0; k < 20; k++) await set({ enabled: k % 2 === 1 });
  await set({ enabled: true });
  await sleep(1500);
  check('toggle spam: exactly one overlay', (await page.evaluate(() => document.querySelectorAll('mcq-lens-overlay').length)) === 1);
  check('toggle spam: highlight back', await waitHighlighted(page, right('LONG', 1), 15000));
  check('toggle spam: no extra searches', stats.requests.length === 2, `${stats.requests.length}`);
});

server.close();
const fails = failed();
console.log(`\n${results.length - fails}/${results.length} Firefox checks passed.`);
fs.writeFileSync(path.join(artifacts, 'firefox-results.json'), JSON.stringify(results, null, 2));
process.exit(fails ? 1 : 0);
