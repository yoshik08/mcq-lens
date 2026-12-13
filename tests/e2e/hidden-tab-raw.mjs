// Hidden-tab check WITHOUT Playwright (Playwright fakes focus/visibility on every
// page it controls). Launches Chromium off-screen with the built extension, talks
// raw DevTools protocol, and verifies that answers arrive while the AI tab is a
// genuinely hidden background tab (document.visibilityState === 'hidden').
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, stats } from './serve.mjs';
import { extPath, findChromium } from './lib.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const N = 5;

const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}`;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcq-lens-raw-'));
const chrome = spawn(findChromium(), [
  `--user-data-dir=${userDataDir}`,
  `--disable-extensions-except=${extPath}`,
  `--load-extension=${extPath}`,
  '--remote-debugging-port=0',
  '--no-first-run',
  '--no-default-browser-check',
  '--window-position=-20000,-20000',
  '--window-size=1100,800',
  '--disable-features=CalculateNativeWinOcclusion',
  'about:blank',
], { stdio: 'ignore' });

let ws;
let exitCode = 1;
try {
  // DevTools port
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  for (let k = 0; k < 100 && !fs.existsSync(portFile); k++) await sleep(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();

  ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const waiting = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)(m);
      waiting.delete(m.id);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      waiting.set(n, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
      ws.send(JSON.stringify({ id: n, method, params, sessionId }));
    });
  const targets = async () => (await send('Target.getTargets')).targetInfos;
  const evalIn = async (sessionId, expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(`evaluate failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  };
  const attach = async (targetId) => (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;

  // the extension's service worker
  // Chromium has built-in extensions with workers too: find ours by manifest name
  let sw = null;
  const tried = new Set();
  for (let k = 0; k < 100 && !sw; k++) {
    for (const t of (await targets()).filter((t) => t.type === 'service_worker' && !tried.has(t.targetId))) {
      tried.add(t.targetId);
      const s = await attach(t.targetId);
      const name = await evalIn(s, `globalThis.chrome?.runtime?.getManifest?.().name ?? ''`).catch(() => '');
      if (name === 'MCQ Lens') sw = s;
    }
    if (!sw) await sleep(100);
  }
  if (!sw) throw new Error('extension service worker not found');
  await evalIn(sw, `chrome.storage.local.set({ settings: ${JSON.stringify({ enabled: true, intervalSec: 2, allowedDomains: ['127.0.0.1'], highlightColor: '#ff00ff', overlayOpacity: 1, providerUrl: `${base}/mock-ai/search?udm=50&q=` })} }).then(() => true)`);

  // the quiz page, in front
  const { targetId: pageId } = await send('Target.createTarget', { url: `${base}/stress/long?n=${N}` });
  await send('Target.activateTarget', { targetId: pageId });
  const pageS = await attach(pageId);

  const t0 = Date.now();
  const aiVis = [];
  let aiS = null;
  let answers = {};
  while (Date.now() - t0 < 90_000) {
    await sleep(700);
    if (!aiS) {
      const ai = (await targets()).find((t) => t.type === 'page' && t.url.includes('/mock-ai/'));
      if (ai) aiS = await attach(ai.targetId);
    }
    if (aiS) aiVis.push(await evalIn(aiS, 'document.visibilityState').catch(() => 'navigating'));
    answers = (await evalIn(sw, `chrome.storage.session.get('cache').then(r => r.cache ?? {})`)) ?? {};
    if (Object.keys(answers).length >= N) break;
  }
  const took = ((Date.now() - t0) / 1000).toFixed(1);
  const pageVis = await evalIn(pageS, 'document.visibilityState');
  const right = Object.values(answers).filter((a) => a.ok && a.raw?.startsWith(`${'ABCD'[a.indices[0]]})`)).length;
  const counts = aiVis.reduce((m, v) => ((m[v] = (m[v] ?? 0) + 1), m), {});

  console.log(`AI tab visibility samples: ${JSON.stringify(counts)}`);
  console.log(`quiz page visibility: ${pageVis}`);
  console.log(`answers: ${Object.keys(answers).length}/${N}, matched to the right letter: ${right}, in ${took}s, searches: ${stats.requests.length}`);
  const hiddenAlways = (counts.visible ?? 0) === 0 && (counts.hidden ?? 0) > 0;
  const pass = hiddenAlways && pageVis === 'visible' && right === N;
  console.log(pass ? 'PASS  answers arrive while the AI tab is genuinely hidden' : 'FAIL  hidden-tab check');
  exitCode = pass ? 0 : 1;
} catch (e) {
  console.error(e);
} finally {
  ws?.close();
  chrome.kill();
  server.close();
  await sleep(500);
  fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(exitCode);
