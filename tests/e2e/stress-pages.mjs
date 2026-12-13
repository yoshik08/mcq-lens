// Generated stress pages. Every question is "Which option says TOKEN?" so the
// mock AI (serve.mjs) knows the right answer and the test knows what to expect.

const head = (title, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:15px/1.5 system-ui;max-width:720px;margin:24px auto;color:#111;background:#fff}
fieldset{border:1px solid #ccc;border-radius:8px;margin:0 0 18px;padding:10px 14px}label{display:block;padding:3px 0}</style>${extra}</head><body>`;

/** Deterministic position of the right answer for question i. */
export const rightIndex = (i) => (i * 7 + 3) % 4;
export const token = (prefix, i) => `${prefix}-${i}`;

export function radioQuestion(prefix, i, { name = `${prefix}${i}`, label = `Q${i}.` } = {}) {
  const opts = [0, 1, 2, 3].map((k) => (k === rightIndex(i) ? token(prefix, i) : `${prefix}-${i}-x${k}`));
  return `<fieldset data-q="${token(prefix, i)}"><legend>${label} Which option says ${token(prefix, i)}?</legend>
${opts.map((o) => `<label><input type="radio" name="${name}"> ${o}</label>`).join('\n')}</fieldset>`;
}

const PAGES = {
  // 40 questions on one long page
  long(url) {
    const n = Number(url.searchParams.get('n') ?? 40);
    return head('Long quiz') + `<h1>Long quiz (${n})</h1>` + Array.from({ length: n }, (_, i) => radioQuestion('LONG', i + 1)).join('\n') + '</body></html>';
  },

  // opened in two tabs at once
  same() {
    return head('Same quiz') + Array.from({ length: 6 }, (_, i) => radioQuestion('SAME', i + 1)).join('\n') + '</body></html>';
  },

  // framework-style: whole card re-rendered every 300 ms, with a live countdown in the card
  rerender() {
    return head('Re-render') + `<h1>Timed quiz</h1><div id="app"></div><button id="next">Next</button>
<script>
let q = 1, t = 600;
function render() {
  const right = (${rightIndex.toString()})(q);
  const opts = [0,1,2,3].map(k => k === right ? 'RR-' + q : 'RR-' + q + '-x' + k);
  document.getElementById('app').innerHTML =
    '<div class="card"><div class="timer">Time left: ' + (t--) + 's</div>' +
    '<p class="qtext">Question ' + q + ' of 3: Which option says RR-' + q + '?</p>' +
    '<div class="answers">' + opts.map(o => '<div class="answer"><input type="radio" name="rr"><span>' + o + '</span></div>').join('') + '</div></div>';
}
render();
setInterval(render, 300);
document.getElementById('next').onclick = () => { q++; render(); };
</script></body></html>`;
  },

  // constant unrelated DOM churn (a ticker rewriting 200 spans every 50 ms)
  storm() {
    return head('Storm') + `<div id="ticker">${'<span>0</span>'.repeat(200)}</div>` +
      Array.from({ length: 8 }, (_, i) => radioQuestion('STORM', i + 1)).join('\n') +
      `<script>let n=0;setInterval(()=>{n++;for(const s of document.querySelectorAll('#ticker span'))s.textContent=n%97;},50);
       setTimeout(()=>{document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(radioQuestion('STORM', 99))});}, 4000);</script></body></html>`;
  },

  // a big document: 5000 paragraphs, a 500-row table, a 300-link nav, 10 questions spread out
  huge() {
    const parts = [];
    parts.push('<nav><ul>' + Array.from({ length: 300 }, (_, i) => `<li><a href="#${i}">Section ${i}</a></li>`).join('') + '</ul></nav>');
    parts.push('<table>' + Array.from({ length: 500 }, (_, i) => `<tr><td>${i}</td><td>Row ${i}</td><td>${i * 3}</td></tr>`).join('') + '</table>');
    for (let i = 0; i < 5000; i++) {
      parts.push(`<p>Paragraph ${i}: lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor.</p>`);
      if (i % 500 === 250) parts.push(radioQuestion('HUGE', i / 500 + 0.5));
    }
    return head('Huge') + parts.join('\n') + '</body></html>';
  },

  // page CSS/JS that fights overlays
  hostile() {
    return head('Hostile', `<style>
      * { z-index: 0 !important; }
      mcq-lens-overlay, body > *:not(main) , html > *:not(head):not(body) { display: none !important; opacity: 0 !important; visibility: hidden !important; }
      #banner { position: fixed; inset: 0 0 auto 0; height: 100vh; background: rgba(255,255,255,0.0); z-index: 2147483647 !important; pointer-events: none; }
    </style>`) + `<main>${radioQuestion('HOST', 1)}${radioQuestion('HOST', 2)}</main><div id="banner"></div>
    <script>
      // remove anything foreign attached to <html> once per second
      setInterval(() => { for (const el of [...document.documentElement.children]) if (!['HEAD','BODY'].includes(el.tagName)) el.remove(); }, 1000);
    </script></body></html>`;
  },

  // questions inside web components (open shadow roots)
  shadow() {
    return head('Shadow') + `<quiz-card data-i="1"></quiz-card><quiz-card data-i="2"></quiz-card>
<script>
customElements.define('quiz-card', class extends HTMLElement {
  connectedCallback() {
    const i = Number(this.dataset.i);
    const right = (${rightIndex.toString()})(i);
    const opts = [0,1,2,3].map(k => k === right ? 'SHADOW-' + i : 'SHADOW-' + i + '-x' + k);
    this.attachShadow({ mode: 'open' }).innerHTML = '<style>label{display:block}</style><fieldset><legend>Which option says SHADOW-' + i + '?</legend>' +
      opts.map(o => '<label><input type="radio" name="s"> ' + o + '</label>').join('') + '</fieldset>';
  }
});
</script></body></html>`;
  },

  // a quiz in a same-origin iframe
  iframe() {
    return head('Iframe') + `<h1>Embedded quiz</h1><iframe src="/stress/long?n=2" style="width:700px;height:500px;border:1px solid #ccc"></iframe></body></html>`;
  },

  // provider failure modes, followed by normal questions that must still work
  failures() {
    const bad = ['[SLOW]', '[STUCK]', '[NONSENSE]', '[E500]'];
    return head('Failures') + bad.map((tag, k) => {
      const i = k + 1;
      const opts = [0, 1, 2, 3].map((x) => (x === rightIndex(i) ? token('FAIL', i) : `FAIL-${i}-x${x}`));
      return `<fieldset><legend>${tag} Which option says ${token('FAIL', i)}?</legend>${opts.map((o) => `<label><input type="radio" name="f${i}"> ${o}</label>`).join('')}</fieldset>`;
    }).join('\n') + radioQuestion('OK', 1) + radioQuestion('OK', 2) + '</body></html>';
  },
};

const opts4 = (prefix, i) => [0, 1, 2, 3].map((k) => (k === rightIndex(i) ? token(prefix, i) : `${prefix}-${i}-x${k}`));

Object.assign(PAGES, {
  // bare "<input> text<br>" markup: options are text ranges, not elements
  bare() {
    return head('Bare inputs') + '<form>' + [1, 2].map((i) =>
      `<p>Q${i}. Which option says ${token('BARE', i)}?</p>\n` +
      opts4('BARE', i).map((o) => `<input type="radio" name="b${i}"> <span class="t">${o}</span><br>`).join('\n')
    ).join('\n') + '</form></body></html>';
  },
  // radio in its own table cell, text in the next cell
  table() {
    return head('Table quiz') + [1, 2].map((i) =>
      `<table data-q="TABLE-${i}"><tr><td colspan="2">${i}. Which option says ${token('TABLE', i)}?</td></tr>` +
      opts4('TABLE', i).map((o) => `<tr><td><input type="radio" name="t${i}"></td><td>${o}</td></tr>`).join('') + '</table><br>'
    ).join('\n') + '</body></html>';
  },
  // dropdowns with a placeholder
  select() {
    return head('Dropdown quiz') + [1, 2].map((i) =>
      `<p><label for="s${i}">Which option says ${token('SELECT', i)}?</label><br>` +
      `<select id="s${i}"><option value="">Choose...</option>${opts4('SELECT', i).map((o) => `<option>${o}</option>`).join('')}</select></p>`
    ).join('\n') + '</body></html>';
  },
});

export function stressPage(url) {
  const name = url.pathname.split('/')[2];
  return PAGES[name]?.(url) ?? null;
}
