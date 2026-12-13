import { browser } from 'wxt/browser';
import { extractMcqs, type ExtractedMcq } from '@/utils/extract';
import type { AnswerPayload, ToBackground, ToContent } from '@/utils/messages';
import { Overlay, type OverlayItem } from '@/utils/overlay';
import { isHostAllowed, loadSettings, type Settings } from '@/utils/settings';

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  // quizzes are often embedded in iframes (LMS players); each frame gets its own overlay
  allFrames: true,
  main() {
    // Never run inside the AI Mode results themselves.
    if (location.hostname.endsWith('google.com') && new URLSearchParams(location.search).get('udm') === '50') return;

    let settings: Settings | null = null;
    let overlay: Overlay | null = null;
    let observer: MutationObserver | null = null;
    let timer = 0;
    let debounce = 0;
    let current: ExtractedMcq[] = [];
    /** key -> when it was last sent to the background. */
    let asked = new Map<string, number>();
    const REASK_MS = 45_000;
    const answers = new Map<string, AnswerPayload>();
    const retries = new Map<string, number>();
    const MAX_RETRIES = 2;
    let statusText = '';

    const send = (msg: ToBackground) => browser.runtime.sendMessage(msg).catch(() => {});

    function render() {
      if (!overlay) return;
      const items: OverlayItem[] = current.map((m) => {
        const a = answers.get(m.key);
        return {
          key: m.key,
          question: m.question,
          options: m.options,
          optionEls: m.optionEls,
          state: !a ? 'pending' : a.ok ? 'done' : 'error',
          indices: a?.indices,
          error: a?.error,
        };
      });
      overlay.update(items, statusText);
    }

    let debug = false;
    browser.storage.local.get('debug').then((r) => (debug = !!r.debug));

    function scan() {
      if (!settings || document.hidden) return;
      let found: ExtractedMcq[];
      const t0 = performance.now();
      try {
        found = extractMcqs(document, { maxQuestions: 12 });
        lastScanMs = performance.now() - t0;
        if (debug) console.log(`[MCQ Lens] scan ${lastScanMs.toFixed(1)}ms found=${found.length}`);
      } catch (e) {
        console.debug('[MCQ Lens] scan failed', e);
        return;
      }
      const keys = new Set(found.map((m) => m.key));
      const gone = [...asked.keys()].filter((k) => !keys.has(k) && !answers.has(k));
      if (gone.length) send({ type: 'forget', keys: gone });
      asked = new Map([...asked].filter(([k]) => keys.has(k) || answers.has(k)));

      // New questions, plus ones asked long ago with no answer: Chrome may have
      // restarted the background worker and lost its queue. Re-asking is free
      // otherwise, because the background merges duplicates.
      const now = Date.now();
      const fresh = found.filter((m) => !answers.has(m.key) && now - (asked.get(m.key) ?? 0) > REASK_MS);
      if (fresh.length) {
        fresh.forEach((m) => asked.set(m.key, now));
        send({
          type: 'ask',
          items: fresh.map(({ key, question, options, multi }) => ({ key, question, options, multi })),
        });
      }
      current = found;
      render();
    }

    // Throttle, not debounce: a page that never stops mutating (tickers, timers)
    // would starve a debounce forever. The gap grows if scans get expensive, so
    // a heavy page never costs more than ~5% of one core.
    let lastScanMs = 0;
    let soon = 0;
    function anchorsDetached(): boolean {
      return current.some((m) => answers.get(m.key)?.ok && m.optionEls.some((a) => !(a instanceof Range ? a.startContainer : a).isConnected));
    }
    function scanSoon() {
      if (soon) return;
      soon = requestAnimationFrame(() => {
        soon = 0;
        clearTimeout(debounce);
        debounce = 0;
        scan();
      });
    }
    function scheduleScan() {
      if (debounce) return;
      const gap = Math.max(500, lastScanMs * 20);
      debounce = window.setTimeout(() => {
        debounce = 0;
        scan();
      }, gap);
    }

    function start(s: Settings) {
      settings = s;
      if (!overlay) overlay = new Overlay({ color: s.highlightColor, opacity: s.overlayOpacity });
      else overlay.setStyle({ color: s.highlightColor, opacity: s.overlayOpacity });

      if (!observer) {
        observer = new MutationObserver((records) => {
          // ignore our own overlay and pure attribute churn on unrelated nodes
          if (records.every((r) => r.target instanceof Element && r.target.closest('mcq-lens-overlay'))) return;
          // Pages that rebuild their DOM (innerHTML re-renders) detach the nodes we
          // highlight; re-find them on the next frame instead of after the throttle.
          if (anchorsDetached()) scanSoon();
          else scheduleScan();
        });
        observer.observe(document.body ?? document.documentElement, { childList: true, subtree: true, characterData: true });
      }
      clearInterval(timer);
      timer = window.setInterval(scan, s.intervalSec * 1000);
      scan();
    }

    function stop() {
      settings = null;
      clearInterval(timer);
      clearTimeout(debounce);
      observer?.disconnect();
      observer = null;
      overlay?.destroy();
      overlay = null;
      if (asked.size) send({ type: 'forget', keys: [...asked.keys()] });
      asked = new Map();
      current = [];
    }

    async function apply() {
      const s = await loadSettings();
      const isProviderPage = location.href.startsWith(s.providerUrl.split('?')[0]);
      if (s.enabled && !isProviderPage && isHostAllowed(location.href, s.allowedDomains)) start(s);
      else stop();
    }

    browser.runtime.onMessage.addListener((msg: ToContent) => {
      if (!settings) return;
      if (msg.type === 'answer') {
        const a = msg.answer;
        if (debug) console.log(`[MCQ Lens] answer ${a.key} ok=${a.ok} ${JSON.stringify(a.indices)} known=${current.some((m) => m.key === a.key)}`);
        answers.set(a.key, a);
        // transient failures (timeouts, closed tab) get up to 2 more tries
        if (!a.ok && !a.raw) {
          const n = (retries.get(a.key) ?? 0) + 1;
          retries.set(a.key, n);
          if (n <= MAX_RETRIES)
            setTimeout(() => {
              if (answers.get(a.key) === a) {
                answers.delete(a.key);
                asked.delete(a.key);
                if (settings) scan();
              }
            }, 20_000 * n);
        }
        render();
      } else if (msg.type === 'reset') {
        answers.clear();
        asked.clear();
        scan();
      } else if (msg.type === 'status') {
        statusText = msg.text;
        render();
      }
    });

    browser.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) void apply();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && settings) scan();
    });

    void apply();
  },
});
