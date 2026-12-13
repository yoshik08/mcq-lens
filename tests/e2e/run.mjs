// End-to-end test: loads the built extension into headless Chromium, points it
// at the local practice pages and the mock AI Mode, and checks the highlights by
// sampling screenshot pixels (the overlay is a closed shadow root on purpose).
import fs from 'node:fs';
import path from 'node:path';
import { startServer, stats } from './serve.mjs';
import { launch, artifacts, MAGENTA, isHighlighted, waitHighlighted, settingsSetter, reporter } from './lib.mjs';

const { results, check, failed } = reporter();

async function main() {
  const server = await startServer(0);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const { context, sw, close } = await launch();

  try {
    check('extension service worker started', !!sw);

    const setSettings = settingsSetter(() => sw);

    // Off by default: nothing must happen.
    const idle = await context.newPage();
    await idle.goto(`${base}/radio-form.html`);
    await idle.waitForTimeout(2500);
    check('disabled by default: no searches', stats.requests.length === 0, `${stats.requests.length} requests`);
    await idle.close();

    await setSettings({
      enabled: true,
      intervalSec: 2,
      allowedDomains: ['127.0.0.1'],
      highlightColor: MAGENTA,
      overlayOpacity: 1,
      providerUrl: `${base}/mock-ai/search?udm=50&q=`,
    });

    // ---- radio form
    const page = await context.newPage();
    await page.goto(`${base}/radio-form.html`);
    const lbl = (text) => page.locator('label', { hasText: new RegExp(`^\\s*${text}\\s*$`) }).first();
    check('radio/legend: Paris highlighted', await waitHighlighted(page, lbl('Paris')));
    check('radio/legend: Berlin not highlighted', !(await isHighlighted(page, lbl('Berlin'))));
    check('radio/label[for]: Mars highlighted', await waitHighlighted(page, page.locator('label[for=q2b]')));
    check('radio/label[for]: Venus not highlighted', !(await isHighlighted(page, page.locator('label[for=q2a]'))));
    check('radio/plain wrapper: Pacific highlighted', await waitHighlighted(page, page.locator('div', { has: page.locator('span', { hasText: 'Pacific Ocean' }) }).last()));
    const checkedCount = await page.locator('input:checked').count();
    check('never selects an option', checkedCount === 0, `${checkedCount} checked`);
    check('never submits', (await page.evaluate(() => document.body.dataset.submitted)) === undefined);
    await page.screenshot({ path: path.join(artifacts, 'radio-form.png'), fullPage: false });

    const aiTabs = context.pages().filter((p) => p.url().includes('/mock-ai/'));
    check('one reused background AI tab', aiTabs.length === 1, `${aiTabs.length} AI tabs`);
    check('page tab stayed in front', await page.evaluate(() => document.visibilityState === 'visible'));

    // ---- duplicates / caching: reload must not search again
    const before = stats.requests.length;
    await page.reload();
    check('cached after reload: Paris highlighted again', await waitHighlighted(page, lbl('Paris'), 10000));
    await page.waitForTimeout(2500);
    check('no duplicate searches after reload', stats.requests.length === before, `${stats.requests.length - before} new`);

    // ---- text lists
    await page.goto(`${base}/text-list.html`);
    check('text: "B) Au" highlighted', await waitHighlighted(page, page.locator('div', { hasText: /^B\) Au$/ })));
    check('text: "(b) 6" highlighted', await waitHighlighted(page, page.locator('li', { hasText: '(b) 6' })));
    check('text: "Carbon dioxide" highlighted', await waitHighlighted(page, page.locator('li', { hasText: 'Carbon dioxide' })));
    check('text: "A) Ag" not highlighted', !(await isHighlighted(page, page.locator('div', { hasText: /^A\) Ag$/ }))));
    await page.screenshot({ path: path.join(artifacts, 'text-list.png') });

    // ---- quiz app: buttons, aria, checkboxes, question change
    await page.goto(`${base}/quiz-app.html`);
    const btn = (t) => page.locator('#app button', { hasText: t });
    check('app/buttons: Shakespeare highlighted', await waitHighlighted(page, btn('William Shakespeare')));
    check('app/aria: JavaScript highlighted', await waitHighlighted(page, page.locator('[role=radio]', { hasText: 'JavaScript' })));
    check('app/checkbox multi: 2 highlighted', await waitHighlighted(page, page.locator('label', { hasText: /^\s*2\s*$/ })));
    check('app/checkbox multi: 7 highlighted', await waitHighlighted(page, page.locator('label', { hasText: /^\s*7\s*$/ })));
    check('app/checkbox multi: 4 not highlighted', !(await isHighlighted(page, page.locator('label', { hasText: /^\s*4\s*$/ }))));
    await page.locator('#next').click(); // the TEST clicks Next, not the extension
    check('question changed: 144 highlighted', await waitHighlighted(page, btn('144')));
    check('question changed: old answer gone', (await page.locator('#app button', { hasText: 'Shakespeare' }).count()) === 0);
    check('extension never clicked an option', (await page.evaluate(() => document.body.dataset.clicked)) === undefined);
    await page.screenshot({ path: path.join(artifacts, 'quiz-app.png') });

    // ---- top layer: modal dialog with a dark backdrop
    await page.goto(`${base}/modal.html`);
    check('modal: 100 °C highlighted above the dialog', await waitHighlighted(page, page.locator('dialog label', { hasText: '100 °C' })));
    await page.screenshot({ path: path.join(artifacts, 'modal.png') });

    // ---- sensitive data never leaves the page
    await page.goto(`${base}/sensitive.html`);
    check('sensitive: Heart highlighted', await waitHighlighted(page, page.locator('label', { hasText: 'Heart' })));
    const sensitiveQ = stats.requests.filter((q) => q.includes('pumps blood'));
    const leaked = sensitiveQ.filter((q) => /jane\.doe|@|4111|415|school\.edu/i.test(q));
    check('sensitive: question was searched', sensitiveQ.length === 1);
    check('sensitive: no e-mail/card/phone in the search', leaked.length === 0, leaked[0]?.slice(0, 120));
    check('sensitive: search was redacted', sensitiveQ[0]?.includes('[email]') && sensitiveQ[0]?.includes('[number]'), sensitiveQ[0]?.split('\n')[2]);

    // ---- prompt format
    check('every search starts with the instruction', stats.requests.every((q) => q.startsWith('Answer only with the correct option')));
    check('never more than one search at a time', stats.maxConcurrent === 1, `max ${stats.maxConcurrent}`);
    const dupes = stats.requests.length - new Set(stats.requests).size;
    check('no question searched twice', dupes === 0, `${dupes} duplicates of ${stats.requests.length}`);

    // ---- settings: opacity + color applied live
    await page.goto(`${base}/radio-form.html`);
    await waitHighlighted(page, lbl('Paris'), 10000);
    await setSettings({ highlightColor: '#00ffff' });
    await page.waitForTimeout(400);
    check('color change applies live (magenta gone)', !(await isHighlighted(page, lbl('Paris'))));
    await setSettings({ highlightColor: MAGENTA });
    check('color back to magenta', await waitHighlighted(page, lbl('Paris'), 5000));

    // ---- domain filter
    const before2 = stats.requests.length;
    await setSettings({ allowedDomains: ['example.org'] });
    await page.waitForTimeout(500);
    check('removing the domain removes the overlay', !(await isHighlighted(page, lbl('Paris'))));
    await page.goto(`${base}/text-list.html`);
    await page.waitForTimeout(2500);
    check('not-allowed domain: no searches', stats.requests.length === before2);

    // ---- master switch
    await setSettings({ allowedDomains: ['127.0.0.1'] });
    await page.goto(`${base}/radio-form.html`);
    check('re-allowed: highlight back', await waitHighlighted(page, lbl('Paris'), 10000));
    await setSettings({ enabled: false });
    await page.waitForTimeout(500);
    check('turning off removes highlights', !(await isHighlighted(page, lbl('Paris'))));

    // ---- popup + options render
    const extId = sw.url().split('/')[2];
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    check('popup renders toggle', await popup.locator('#enabled').count() === 1);
    await popup.screenshot({ path: path.join(artifacts, 'popup.png') });
    const opts = await context.newPage();
    await opts.goto(`chrome-extension://${extId}/options.html`);
    await opts.waitForTimeout(300);
    check('options shows saved domains', (await opts.locator('#allowedDomains').inputValue()).includes('127.0.0.1'));
    await opts.screenshot({ path: path.join(artifacts, 'options.png'), fullPage: true });

  } finally {
    await close();
    server.close();
  }

  console.log(`\n${results.length - failed()}/${results.length} checks passed. Searches made: ${stats.requests.length}.`);
  fs.writeFileSync(path.join(artifacts, 'results.json'), JSON.stringify({ results, searches: stats.requests.length }, null, 2));
  process.exit(failed() ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
