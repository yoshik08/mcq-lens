// Serves the practice pages and a mock "AI Mode" whose markup copies Google's
// (checked 2026-12-13): [data-scope-id=turn][data-complete] > ... [data-subtree=aimc]
// [data-container-id=main-col]. It streams the answer in pieces and only then
// flips data-complete, so the extension's wait-for-stable logic is exercised.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stressPage } from './stress-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../test-pages');

// question fragment -> how the fake AI replies (varied formats on purpose)
export const ANSWERS = [
  ['capital of France', 'B) Paris'],
  ['Red Planet', 'Mars'],
  ['largest ocean', 'The correct answer is C) Pacific Ocean.'],
  ['symbol for gold', 'B'],
  ['protons does a carbon', 'B) 6\nCarbon has atomic number 6.'],
  ['plants absorb', 'Carbon dioxide'],
  ['Romeo and Juliet', 'B) William Shakespeare'],
  ['12 multiplied by 12', 'C) 144'],
  ['smallest prime', 'C) 2'],
  ['natively in web browsers', 'B) JavaScript'],
  ['prime numbers', 'A, C'],
  ['boiling point of water', 'B) 100 °C'],
  ['pumps blood', 'B) Heart'],
  // demo.html (README screenshots)
  ['powerhouse of the cell', 'B) Mitochondria'],
  ['blood cells fight infection', 'C) White blood cells'],
  ['noble gases', 'A) Neon, C) Argon'],
];

export const stats = { requests: [], maxConcurrent: 0, active: 0 };

export const control = { captcha: false, answerDelayMs: 400 };

/** The fake AI's reply text, or null for "no reply at all". */
function replyFor(q) {
  if (q.includes('[NONSENSE]')) return "I'm not able to help with that.";
  // Generated pages: "Which option says TOKEN?" -> "C) TOKEN"
  const gen = /Which option says ([\w-]+)\?/.exec(q);
  if (gen) {
    const line = q.split('\n').find((l) => /^[A-P]\) /.test(l) && l.slice(3).trim() === gen[1]);
    return line ? `${line.slice(0, 2)} ${gen[1]}` : 'None of these.';
  }
  const hit = ANSWERS.find(([frag]) => q.includes(frag));
  return hit ? hit[1] : 'I am not sure.';
}

function mockAi(q) {
  const answer = replyFor(q);
  const neverComplete = q.includes('[STUCK]');
  const startDelay = q.includes('[SLOW]') ? 60_000 : control.answerDelayMs;
  const pieces = [];
  for (let i = 0; i < answer.length; i += 4) pieces.push(answer.slice(0, i + 4));
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(q.slice(0, 40))} - Mock AI Mode</title></head>
<body><div role="main">
  <h1>AI Mode conversation: ${escapeHtml(q)}</h1>
  <div data-scope-id="turn" data-complete="false">
    <div data-subtree="aimc"><div data-container-id="main-col"></div></div>
  </div>
  <div data-container-id="rhs-col"><ul><li>Some source mentioning Berlin and Rome and Madrid</li></ul></div>
</div>
<script>
  const pieces = ${JSON.stringify(pieces)};
  const main = document.querySelector('[data-container-id=main-col]');
  let i = 0;
  const turn = document.querySelector('[data-scope-id=turn]');
  // Real AI Mode (observed 2026-12-13) flips data-complete=true BEFORE any text
  // arrives, then keeps appending text. Mirror that unless the test wants a stuck turn.
  const step = () => {
    if (i === 0 && !${neverComplete}) turn.dataset.complete = 'true';
    if (i < pieces.length) { main.textContent = pieces[i++]; setTimeout(step, 120); }
    else if (!${neverComplete}) { main.insertAdjacentHTML('beforeend', '<div>Example source +1</div>'); }
  };
  setTimeout(step, ${startDelay});
</script></body></html>`;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

export function startServer(port = 0) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/__ctl') {
      if (url.searchParams.has('captcha')) control.captcha = url.searchParams.get('captcha') === '1';
      res.writeHead(200).end('ok');
      return;
    }
    if (url.pathname.startsWith('/sorry')) {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<form id="captcha-form">Our systems have detected unusual traffic</form>');
      return;
    }
    if (url.pathname.startsWith('/stress/')) {
      const html = stressPage(url);
      if (html) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
        return;
      }
    }
    if (url.pathname === '/mock-ai/search') {
      const q = url.searchParams.get('q') ?? '';
      if (control.captcha) {
        stats.blocked = (stats.blocked ?? 0) + 1;
        res.writeHead(302, { location: '/sorry/index?continue=x' }).end();
        return;
      }
      if (q.includes('[E500]')) {
        stats.requests.push(q);
        res.writeHead(500, { 'content-type': 'text/html' }).end('<h1>Server error</h1>');
        return;
      }
      stats.requests.push(q);
      stats.active++;
      stats.maxConcurrent = Math.max(stats.maxConcurrent, stats.active);
      // hold the "request" open a little so overlapping searches would be visible
      setTimeout(() => {
        stats.active--;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(mockAi(q));
      }, 150);
      return;
    }
    const file = path.join(root, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const server = await startServer(Number(process.env.PORT ?? 5177));
  const { port } = server.address();
  console.log(`Practice pages: http://127.0.0.1:${port}/`);
  console.log(`Mock AI prefix (Settings → Advanced): http://127.0.0.1:${port}/mock-ai/search?udm=50&q=`);
}
