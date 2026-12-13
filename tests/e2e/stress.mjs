// Stress / failure-mode suite. Headless unless a section needs a real hidden tab.
//   node tests/e2e/stress.mjs                 all sections
//   node tests/e2e/stress.mjs long storm      only these
import fs from 'node:fs';
import path from 'node:path';
import { startServer, stats, control } from './serve.mjs';
import { rightIndex } from './stress-pages.mjs';
import { launch, artifacts, MAGENTA, isHighlighted, waitHighlighted, settingsSetter, reporter } from './lib.mjs';

const { results, check, failed } = reporter();
const only = process.argv.slice(2);
const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function resetStats() {
  stats.requests.length = 0;
  stats.maxConcurrent = 0;
  stats.blocked = 0;
  control.captcha = false;
  control.answerDelayMs = 100;
}
const countReq = (frag) => stats.requests.filter((q) => q.includes(frag)).length;

/** Fresh browser per section so one section's state can't help or hurt another. */
async function withBrowser(name, fn, { settings = {}, headed = false } = {}) {
  if (only.length && !only.includes(name)) return;
  console.log(`\n=== ${name} ===`);
  resetStats();
  const b = await launch({ headed });
  const set = settingsSetter(() => b.sw);
  await b.sw.evaluate(() => chrome.storage.local.set({ debug: true }));
  await set({ enabled: true, intervalSec: 2, allowedDomains: ['127.0.0.1'], highlightColor: MAGENTA, overlayOpacity: 1, providerUrl: `${base}/mock-ai/search?udm=50&q=`, ...settings });
  const t0 = Date.now();
  try {
    await fn({ ...b, set });
  } catch (e) {
    check(`${name}: section crashed`, false, String(e).slice(0, 300));
  } finally {
    console.log(`(${name} took ${Math.round((Date.now() - t0) / 1000)}s, ${stats.requests.length} searches)`);
    await b.close();
  }
}

/** Scan timings logged by the content script in debug mode. */
function scanLog(page) {
  const scans = [];
  page.on('console', (m) => {
    const r = /\[MCQ Lens\] scan ([\d.]+)ms found=(\d+)/.exec(m.text());
    if (r) scans.push({ at: Date.now(), ms: Number(r[1]), found: Number(r[2]) });
  });
  return scans;
}

const cacheOf = (sw) => sw.evaluate(async () => (await chrome.storage.session.get('cache')).cache ?? {});
const rightLabel = (page, prefix, i, scope = page) => scope.locator(`fieldset[data-q="${prefix}-${i}"] label`).nth(rightIndex(i));
const wrongLabel = (page, prefix, i, scope = page) => scope.locator(`fieldset[data-q="${prefix}-${i}"] label`).nth((rightIndex(i) + 1) % 4);

// ---------------------------------------------------------------------------
await withBrowser('long', async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/long?n=40`);
  const t0 = Date.now();
  let ok = 0, wrong = 0, firstAt = 0;
  const misses = [];
  for (let i = 1; i <= 40; i++) {
    if (await waitHighlighted(page, rightLabel(page, 'LONG', i), 60000)) {
      ok++;
      if (!firstAt) firstAt = Date.now() - t0;
    } else misses.push(i);
    if (await isHighlighted(page, wrongLabel(page, 'LONG', i))) wrong++;
  }
  check('long: all 40 right options highlighted', ok === 40, `${ok}/40, missed ${misses.slice(0, 8).join(',')}`);
  check('long: no wrong option highlighted', wrong === 0, `${wrong} wrong`);
  check('long: exactly one search per question', stats.requests.length === 40, `${stats.requests.length} searches`);
  check('long: never two searches at once', stats.maxConcurrent === 1);
  check('long: first answer within 8s', firstAt < 8000, `${firstAt}ms`);
  console.log(`  total ${Math.round((Date.now() - t0) / 1000)}s for 40 questions`);
  const checked = await page.locator('input:checked').count();
  check('long: nothing selected', checked === 0);
});

// ---------------------------------------------------------------------------
await withBrowser('two-tabs', async ({ context }) => {
  const [a, b] = [await context.newPage(), await context.newPage()];
  await Promise.all([a.goto(`${base}/stress/same`), b.goto(`${base}/stress/same`)]);
  let okA = 0, okB = 0;
  for (let i = 1; i <= 6; i++) {
    await a.bringToFront();
    if (await waitHighlighted(a, rightLabel(a, 'SAME', i), 40000)) okA++;
  }
  for (let i = 1; i <= 6; i++) {
    await b.bringToFront();
    if (await waitHighlighted(b, rightLabel(b, 'SAME', i), 20000)) okB++;
  }
  check('two tabs: tab A got all 6', okA === 6, `${okA}/6`);
  check('two tabs: tab B got all 6', okB === 6, `${okB}/6`);
  check('two tabs: each question searched once', stats.requests.length === 6, `${stats.requests.length} searches`);
});

// ---------------------------------------------------------------------------
await withBrowser('rerender', async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/rerender`);
  const ans = (q) => page.locator('.answer', { hasText: new RegExp(`^RR-${q}$`) });
  check('rerender: RR-1 highlighted while card re-renders every 300ms', await waitHighlighted(page, ans(1), 30000));
  await sleep(6000);
  check('rerender: countdown text does not cause new searches', countReq('RR-1?') === 1, `${countReq('RR-1?')} searches for RR-1`);
  let stable = 0;
  for (let k = 0; k < 6; k++) { if (await isHighlighted(page, ans(1))) stable++; await sleep(300); }
  check('rerender: highlight follows the fresh nodes', stable >= 5, `${stable}/6 samples`);
  await page.locator('#next').click();
  check('rerender: next question RR-2 highlighted', await waitHighlighted(page, ans(2), 30000));
  check('rerender: total searches 2', stats.requests.length === 2, `${stats.requests.length}`);
});

// ---------------------------------------------------------------------------
await withBrowser('storm', async ({ context }) => {
  const page = await context.newPage();
  const scans = scanLog(page);
  await page.goto(`${base}/stress/storm`);
  let ok = 0;
  for (let i = 1; i <= 8; i++) if (await waitHighlighted(page, rightLabel(page, 'STORM', i), 40000)) ok++;
  check('storm: all 8 answered despite constant churn', ok === 8, `${ok}/8`);
  check('storm: question added during churn gets answered (MutationObserver path)', await waitHighlighted(page, rightLabel(page, 'STORM', 99), 30000));
  const s0 = scans.length, t0 = Date.now();
  await sleep(10000);
  const window = scans.slice(s0);
  const per10s = window.length * (10000 / (Date.now() - t0));
  const cpu = window.reduce((a, s) => a + s.ms, 0);
  check('storm: scans stay bounded (≤ 25 per 10s)', per10s <= 25, `${per10s.toFixed(0)} scans/10s, ${cpu.toFixed(0)}ms CPU`);
}, { settings: { intervalSec: 60 } });

// ---------------------------------------------------------------------------
await withBrowser('huge', async ({ context }) => {
  const page = await context.newPage();
  const scans = scanLog(page);
  await page.goto(`${base}/stress/huge`);
  let ok = 0;
  for (let i = 1; i <= 10; i++) if (await waitHighlighted(page, rightLabel(page, 'HUGE', i), 40000)) ok++;
  check('huge: all 10 answered on a 5000-paragraph page', ok === 10, `${ok}/10`);
  const ms = scans.map((s) => s.ms).sort((a, b) => a - b);
  const p50 = ms[Math.floor(ms.length / 2)], max = ms[ms.length - 1];
  check('huge: median scan under 50ms', p50 < 50, `p50 ${p50}ms, max ${max}ms over ${ms.length} scans`);
});

// ---------------------------------------------------------------------------
await withBrowser('hostile', async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/hostile`);
  check('hostile: HOST-1 highlighted', await waitHighlighted(page, rightLabel(page, 'HOST', 1), 30000));
  let seen = 0;
  for (let k = 0; k < 10; k++) { if (await isHighlighted(page, rightLabel(page, 'HOST', 1))) seen++; await sleep(500); }
  check('hostile: stays visible while page CSS/JS fights it', seen >= 8, `${seen}/10 samples`);
  await page.screenshot({ path: path.join(artifacts, 'stress-hostile.png') });
});

// ---------------------------------------------------------------------------
await withBrowser('shadow', async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/shadow`);
  const lab = (i) => page.locator(`quiz-card[data-i="${i}"]`).locator('label').nth(rightIndex(i));
  check('shadow: question inside open shadow root answered', await waitHighlighted(page, lab(1), 25000));
  check('shadow: second web component answered', await waitHighlighted(page, lab(2), 15000));
});

// ---------------------------------------------------------------------------
await withBrowser('iframe', async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/iframe`);
  const frame = page.frameLocator('iframe');
  check('iframe: same-origin embedded quiz answered', await waitHighlighted(page, frame.locator('fieldset[data-q="LONG-1"] label').nth(rightIndex(1)), 25000));
});

// ---------------------------------------------------------------------------
await withBrowser('failures', async ({ context, sw }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/failures`);
  const t0 = Date.now();
  const okBoth = (await waitHighlighted(page, rightLabel(page, 'OK', 1), 150000)) && (await waitHighlighted(page, rightLabel(page, 'OK', 2), 30000));
  const took = Math.round((Date.now() - t0) / 1000);
  check('failures: good questions still answered after bad ones', okBoth, `${took}s`);
  check('failures: bad provider replies do not block the queue for long (< 60s)', took < 60, `${took}s`);
  const stuckLabel = page.locator('fieldset', { hasText: '[STUCK]' }).locator('label').nth(rightIndex(2));
  check('failures: never-"complete" answer accepted once stable', await waitHighlighted(page, stuckLabel, 10000));
  const cache = Object.values(await cacheOf(sw));
  const nonsense = cache.find((a) => a.raw?.includes('not able'));
  check('failures: nonsense reply recorded as "answer not in options"', nonsense && !nonsense.ok && nonsense.error === 'answer not in options');
  await sleep(70000);
  const slow = countReq('[SLOW]'), e500 = countReq('[E500]');
  check('failures: broken questions retried a bounded number of times', slow <= 3 && e500 <= 3, `SLOW ${slow}x, E500 ${e500}x after ~3 min`);
  check('failures: never two searches at once', stats.maxConcurrent === 1);
});

// ---------------------------------------------------------------------------
await withBrowser('captcha', async ({ context, sw }) => {
  control.captcha = true;
  const page = await context.newPage();
  await page.goto(`${base}/stress/long?n=3`);
  await sleep(20000);
  // ask the worker for its status the way the popup does
  const pop = await context.newPage();
  await pop.goto(sw.url().replace('background.js', 'popup.html'));
  const status = await pop.evaluate(() => chrome.runtime.sendMessage({ type: 'status' }));
  await pop.close();
  check('captcha: detected and paused', !!status.blockedUntil, JSON.stringify(status).slice(0, 160));
  check('captcha: backs off instead of hammering (≤ 2 hits in 20s)', stats.blocked <= 2, `${stats.blocked} hits`);
  check('captcha: nothing answered while blocked', Object.keys(await cacheOf(sw)).length === 0);
  const aiTab = context.pages().find((p) => p.url().includes('/sorry'));
  check('captcha: the Google tab is left on the CAPTCHA for the user', !!aiTab);
  // "user solves it": Google then sends the tab on to a normal results page
  control.captcha = false;
  const t0 = Date.now();
  await aiTab.goto(`${base}/mock-ai/search?udm=50&q=solved`);
  await page.bringToFront();
  const first = await waitHighlighted(page, rightLabel(page, 'LONG', 1), 30000);
  const firstAt = Math.round((Date.now() - t0) / 1000);
  let ok = first ? 1 : 0;
  for (let i = 2; i <= 3; i++) if (await waitHighlighted(page, rightLabel(page, 'LONG', i), 30000)) ok++;
  const resumed = Math.round((Date.now() - t0) / 1000);
  check('captcha: resumes by itself after it is solved', ok === 3, `${ok}/3 in ${resumed}s`);
  check('captcha: first answer within 10s of solving (no full backoff)', first && firstAt <= 10, `${firstAt}s`);
  if (ok !== 3) {
    console.log('  cache:', JSON.stringify(Object.values(await cacheOf(sw)).map((a) => ({ ok: a.ok, i: a.indices, e: a.error, raw: a.raw?.slice(0, 30) }))));
    console.log('  searches:', stats.requests.map((q) => q.split('\n')[2]?.slice(0, 40)));
  }
});

// ---------------------------------------------------------------------------
await withBrowser('tab-closed', async ({ context }) => {
  control.answerDelayMs = 6000;
  const page = await context.newPage();
  await page.goto(`${base}/stress/long?n=3`);
  let ai;
  for (let k = 0; k < 40 && !ai; k++) { await sleep(250); ai = context.pages().find((p) => p.url().includes('/mock-ai/')); }
  await sleep(500);
  await ai?.close();
  control.answerDelayMs = 100;
  const t0 = Date.now();
  let ok = 0;
  for (let i = 1; i <= 3; i++) if (await waitHighlighted(page, rightLabel(page, 'LONG', i), 90000)) ok++;
  const took = Math.round((Date.now() - t0) / 1000);
  check('tab closed mid-search: all 3 still answered', ok === 3, `${ok}/3`);
  check('tab closed mid-search: recovers quickly (< 20s)', took < 20, `${took}s`);
});

// ---------------------------------------------------------------------------
await withBrowser('user-views-ai-tab', async ({ context }) => {
  control.answerDelayMs = 100;
  const page = await context.newPage();
  await page.goto(`${base}/stress/long?n=4`);
  await waitHighlighted(page, rightLabel(page, 'LONG', 1), 30000);
  const ai = context.pages().find((p) => p.url().includes('/mock-ai/'));
  await ai.bringToFront();
  const urlWhileViewing = ai.url();
  await sleep(9000);
  check('user viewing the AI tab: it is not navigated away', ai.url() === urlWhileViewing || !(await ai.evaluate(() => document.visibilityState === 'visible')), ai.url().slice(-40));
  await page.bringToFront();
  let ok = 0;
  for (let i = 1; i <= 4; i++) if (await waitHighlighted(page, rightLabel(page, 'LONG', i), 40000)) ok++;
  check('user viewing the AI tab: all answered anyway', ok === 4, `${ok}/4`);
});

// ---------------------------------------------------------------------------
await withBrowser('sw-killed', async ({ context, sw }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/long?n=6`);
  await waitHighlighted(page, rightLabel(page, 'LONG', 1), 30000);
  const cdp = await context.newCDPSession(page);
  // stop the extension's service worker mid-queue (like Chrome does when it decides to)
  const targets = (await cdp.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'service_worker' && t.url === sw.url());
  for (const t of targets) await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
  await sleep(1500);
  const alive = context.serviceWorkers().some((w) => w.url() === sw.url());
  console.log(`  service worker stopped: ${!alive || targets.length === 0 ? 'yes' : 'no'} (${targets.length} targets)`);
  let ok = 0;
  for (let i = 1; i <= 6; i++) if (await waitHighlighted(page, rightLabel(page, 'LONG', i), 120000)) ok++;
  check('worker killed mid-queue: all 6 answered after restart', ok === 6, `${ok}/6`);
});

// ---------------------------------------------------------------------------
await withBrowser('toggle-spam', async ({ context, set }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/long?n=2`);
  await waitHighlighted(page, rightLabel(page, 'LONG', 1), 30000);
  for (let k = 0; k < 20; k++) await set({ enabled: k % 2 === 1 });
  await set({ enabled: true });
  await sleep(1500);
  check('toggle spam: exactly one overlay', (await page.locator('mcq-lens-overlay').count()) === 1, `${await page.locator('mcq-lens-overlay').count()}`);
  check('toggle spam: highlight back', await waitHighlighted(page, rightLabel(page, 'LONG', 1), 15000));
  check('toggle spam: no extra searches', stats.requests.length === 2, `${stats.requests.length}`);
  await set({ enabled: false });
  await sleep(800);
  check('toggle spam: off removes the overlay element', (await page.locator('mcq-lens-overlay').count()) === 0);
});

// ---------------------------------------------------------------------------
await withBrowser('idle-cost', async ({ context }) => {
  const page = await context.newPage();
  const scans = scanLog(page);
  await page.goto(`${base}/stress/long?n=12`);
  for (let i = 1; i <= 12; i++) await waitHighlighted(page, rightLabel(page, 'LONG', i), 60000);
  await page.evaluate(() => scrollTo(0, 0));
  const s0 = scans.length;
  await sleep(20000);
  const w = scans.slice(s0);
  const total = w.reduce((a, s) => a + s.ms, 0);
  check('idle: scan cost while nothing changes < 1% of 20s', total < 200, `${w.length} scans, ${total.toFixed(1)}ms total`);
  check('idle: no searches when nothing changes', stats.requests.length === 12, `${stats.requests.length}`);
});

// ---------------------------------------------------------------------------
await withBrowser('layouts', async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`${base}/stress/bare`);
  // the extension highlights a text range from just after the radio to the end of the text;
  // its left border sits just right of the radio button
  const bareOk = async (i) => {
    const end = Date.now() + 30000;
    while (Date.now() < end) {
      const r = await page.evaluate((t) => {
        const s = [...document.querySelectorAll('span.t')].find((e) => e.textContent === t);
        const rg = document.createRange(); rg.setStartAfter(s.previousElementSibling); rg.setEndAfter(s);
        const b = rg.getBoundingClientRect(); return { x: b.left, y: b.top, h: b.height };
      }, `BARE-${i}`);
      const { decodePng, isMagenta } = await import('./lib.mjs');
      const img = decodePng(await page.screenshot());
      if ([0.3, 0.5, 0.7].filter((f) => isMagenta(img.px(r.x - 3, r.y + r.h * f))).length >= 2) return true;
      await sleep(400);
    }
    return false;
  };
  check('layouts: bare <input> text<br> BARE-1 (text range)', await bareOk(1));
  check('layouts: bare <input> text<br> BARE-2 (text range)', await bareOk(2));
  await page.goto(`${base}/stress/table`);
  const row = (i) => page.locator(`table[data-q="TABLE-${i}"] tr`, { hasText: new RegExp(`^\\s*TABLE-${i}\\s*$`) });
  check('layouts: table row TABLE-1', await waitHighlighted(page, row(1)));
  check('layouts: table row TABLE-2', await waitHighlighted(page, row(2)));
  await page.goto(`${base}/stress/select`);
  check('layouts: dropdown boxed', await waitHighlighted(page, page.locator('#s1')));
  check('layouts: dropdown options kept (incl. ones starting with "SELECT")', countReq('Which option says SELECT-1?') === 1 && stats.requests.find((q) => q.includes('SELECT-1?'))?.includes('SELECT-1-x0'));
});

// (The genuinely-hidden AI tab case lives in hidden-tab-raw.mjs: Playwright fakes visibility.)

server.close();
const fails = failed();
console.log(`\n${results.length - fails}/${results.length} stress checks passed.`);
fs.writeFileSync(path.join(artifacts, 'stress-results.json'), JSON.stringify(results, null, 2));
process.exit(fails ? 1 : 0);
