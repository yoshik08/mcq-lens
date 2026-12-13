import { browser } from 'wxt/browser';
import { markStale, snapshotAiMode, type Snapshot } from '@/utils/aimode';
import { matchAnswer } from '@/utils/match';
import type { AnswerPayload, AskItem, Status, ToBackground, ToContent } from '@/utils/messages';
import { loadSettings, type Settings } from '@/utils/settings';
import { buildPrompt } from '@/utils/text';

const CACHE_LIMIT = 300;
const MIN_GAP_MS = 2500; // between two searches, to stay polite and avoid CAPTCHAs
const ANSWER_TIMEOUT_MS = 20_000;
const NOT_AI_PAGE_MS = 6_000; // loaded, but no AI Mode markup at all for this long = error page
const POLL_MS = 600;
const STABLE_MS = 1200; // text unchanged this long + Google's "complete" flag
const STABLE_NO_FLAG_MS = 4000; // when the flag never shows up
const BLOCK_BACKOFF_MS = 60_000;

interface Job {
  item: AskItem;
  tabs: Set<number>;
  reopened?: boolean;
}

const queue: Job[] = [];
const pending = new Map<string, Job>();
let busy = false;
let lastSearchAt = 0;
let lastError: string | undefined;
let blockedUntil = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- cache (session storage: survives worker restarts, gone when Chrome closes)

let cache: Map<string, AnswerPayload> | null = null;

async function getCache(): Promise<Map<string, AnswerPayload>> {
  if (!cache) {
    const raw = await browser.storage.session.get('cache');
    cache = new Map(Object.entries((raw.cache as Record<string, AnswerPayload>) ?? {}));
  }
  return cache;
}

async function putCache(a: AnswerPayload) {
  const c = await getCache();
  c.delete(a.key);
  c.set(a.key, a);
  while (c.size > CACHE_LIMIT) c.delete(c.keys().next().value!);
  await browser.storage.session.set({ cache: Object.fromEntries(c) });
}

// ---------- the reused AI Mode tab

/**
 * Ask Chrome not to discard the AI tab to save memory. Firefox doesn't support
 * this property everywhere, so it's a separate call whose failure is ignored
 * (never bundled with the navigation, which must not fail because of it).
 */
function keepLoaded(tabId: number) {
  try {
    browser.tabs.update(tabId, { autoDiscardable: false } as Parameters<typeof browser.tabs.update>[1]).catch(() => {});
  } catch {
    /* unsupported property threw synchronously */
  }
}

/** Navigates our own background tab to `url`, or opens one. Returns its id. */
async function openInAiTab(url: string): Promise<number> {
  const { aiTabId } = (await browser.storage.session.get('aiTabId')) as { aiTabId?: number };
  if (aiTabId != null) {
    try {
      const tab = await browser.tabs.get(aiTabId);
      // Never navigate a tab the user may be reading: if it's the shown tab of its
      // window (focused or not, e.g. on a second monitor), open a fresh one instead.
      if (!tab.active) {
        await browser.scripting.executeScript({ target: { tabId: aiTabId }, func: markStale }).catch(() => {});
        await browser.tabs.update(aiTabId, { url, active: false });
        keepLoaded(aiTabId);
        return aiTabId;
      }
    } catch {
      /* closed by the user */
    }
  }
  const tab = await browser.tabs.create({ url, active: false });
  await browser.storage.session.set({ aiTabId: tab.id });
  keepLoaded(tab.id!);
  return tab.id!;
}

async function snapshot(tabId: number, prompt: string): Promise<Snapshot | null> {
  try {
    const [res] = await browser.scripting.executeScript({ target: { tabId }, func: snapshotAiMode, args: [prompt] });
    return (res?.result as Snapshot) ?? null;
  } catch {
    return null; // page mid-navigation
  }
}

const BLOCK_TEXT: Record<string, string> = {
  captcha: 'Google is asking for a CAPTCHA. Open the MCQ Lens Google tab and solve it yourself, then answers resume.',
  consent: 'Google wants cookie consent. Open the MCQ Lens Google tab and choose an option, then answers resume.',
  signin: 'Google wants you to sign in. Sign in in the MCQ Lens Google tab, then answers resume.',
};

class Blocked extends Error {}
/** The user closed the AI tab mid-search: not the question's fault, retry right away. */
class TabClosed extends Error {}

async function askGoogle(item: AskItem, settings: Settings): Promise<string> {
  const prompt = buildPrompt(item.question, item.options, item.multi);
  const url = settings.providerUrl + encodeURIComponent(prompt);

  const wait = lastSearchAt + MIN_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastSearchAt = Date.now();

  // The snapshot checks the page's q= against the prompt, so the old page or a
  // half-loaded one simply reads as "not yet".
  const tabId = await openInAiTab(url);

  const start = Date.now();
  let lastText = '';
  let changedAt = Date.now();
  let notAiSince = 0;
  while (Date.now() - start < ANSWER_TIMEOUT_MS) {
    const snap = await snapshot(tabId, prompt);
    if (snap === null && !(await browser.tabs.get(tabId).catch(() => null))) throw new TabClosed('The AI Mode tab was closed');
    if (snap?.state === 'blocked') throw new Blocked(BLOCK_TEXT[snap.reason]);
    if (snap?.state === 'not-ai-page') {
      notAiSince ||= Date.now();
      if (Date.now() - notAiSince > NOT_AI_PAGE_MS) throw new Error('Google returned an error page');
    } else notAiSince = 0;
    if (snap?.state === 'ok') {
      if (snap.text !== lastText) {
        lastText = snap.text;
        changedAt = Date.now();
      }
      const quiet = Date.now() - changedAt;
      if ((snap.complete && quiet >= STABLE_MS) || quiet >= STABLE_NO_FLAG_MS) return snap.text;
    }
    await sleep(POLL_MS);
  }
  if (lastText) return lastText;
  throw new Error('No answer from Google AI Mode in time');
}

// ---------- queue

function broadcast(tabs: Iterable<number>, msg: ToContent) {
  for (const id of tabs) browser.tabs.sendMessage(id, msg).catch(() => {});
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const settings = await loadSettings();
      if (!settings.enabled) {
        queue.length = 0;
        pending.clear();
        break;
      }
      if (Date.now() < blockedUntil) {
        await sleep(Math.min(3000, blockedUntil - Date.now()));
        // resume as soon as the user has cleared the CAPTCHA/consent page in the tab
        const { aiTabId } = (await browser.storage.session.get('aiTabId')) as { aiTabId?: number };
        const snap = aiTabId != null ? await snapshot(aiTabId, '') : null;
        if (snap && snap.state !== 'blocked') blockedUntil = 0;
        continue;
      }
      const job = queue[0];
      let answer: AnswerPayload;
      try {
        const raw = await askGoogle(job.item, settings);
        const m = matchAnswer(raw, job.item.options, job.item.multi);
        answer = m.indices.length
          ? { key: job.item.key, ok: true, indices: m.indices, raw: raw.slice(0, 300) }
          : { key: job.item.key, ok: false, raw: raw.slice(0, 300), error: 'answer not in options' };
        lastError = undefined;
        await putCache(answer);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        lastError = msg;
        if (e instanceof TabClosed && !job.reopened) {
          job.reopened = true; // next round opens a fresh tab
          continue;
        }
        if (e instanceof Blocked) {
          // keep the job, tell the pages, and back off instead of hammering Google
          blockedUntil = Date.now() + BLOCK_BACKOFF_MS;
          broadcast(job.tabs, { type: 'status', text: msg });
          continue;
        }
        answer = { key: job.item.key, ok: false, error: msg.length > 60 ? 'failed' : msg };
      }
      queue.shift();
      pending.delete(job.item.key);
      broadcast(job.tabs, { type: 'answer', answer });
      broadcast(job.tabs, { type: 'status', text: '' });
    }
  } finally {
    busy = false;
  }
}

async function ask(items: AskItem[], tabId: number) {
  const c = await getCache();
  for (const item of items) {
    const hit = c.get(item.key);
    if (hit) {
      broadcast([tabId], { type: 'answer', answer: hit });
      continue;
    }
    const existing = pending.get(item.key);
    if (existing) {
      existing.tabs.add(tabId);
      continue;
    }
    const job: Job = { item, tabs: new Set([tabId]) };
    pending.set(item.key, job);
    queue.push(job);
  }
  void pump();
}

function forget(keys: string[], tabId: number) {
  for (const key of keys) {
    const job = pending.get(key);
    if (!job) continue;
    job.tabs.delete(tabId);
    // drop questions nobody is looking at any more, unless already being searched
    if (job.tabs.size === 0 && queue[0] !== job) {
      pending.delete(key);
      queue.splice(queue.indexOf(job), 1);
    }
  }
}

function status(): Status {
  return { queue: queue.length, busy, lastError, blockedUntil: blockedUntil > Date.now() ? blockedUntil : undefined, answered: cache?.size ?? 0 };
}

export default defineBackground(() => {
  // First install: open the settings with a short "getting started" note.
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.tabs.create({ url: browser.runtime.getURL('/options.html#welcome') });
  });

  browser.runtime.onMessage.addListener((msg: ToBackground, sender, sendResponse) => {
    const tabId = sender.tab?.id;
    switch (msg.type) {
      case 'ask':
        if (tabId != null && tabId >= 0) void ask(msg.items, tabId);
        sendResponse({ ok: true });
        break;
      case 'forget':
        if (tabId != null) forget(msg.keys, tabId);
        sendResponse({ ok: true });
        break;
      case 'status':
        void getCache().then(() => sendResponse(status()));
        return true;
      case 'clear-cache':
        cache = new Map();
        lastError = undefined;
        blockedUntil = 0;
        void browser.storage.session.remove('cache').then(async () => {
          for (const t of await browser.tabs.query({})) if (t.id != null) browser.tabs.sendMessage(t.id, { type: 'reset' } satisfies ToContent).catch(() => {});
          sendResponse({ ok: true });
        });
        return true;
    }
    return false;
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    for (const job of [...pending.values()]) if (job.tabs.has(tabId)) forget([job.item.key], tabId);
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings && !(changes.settings.newValue as Settings | undefined)?.enabled) {
      queue.length = 0;
      pending.clear();
      blockedUntil = 0;
    }
  });
});
