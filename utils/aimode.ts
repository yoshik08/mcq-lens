export type Snapshot =
  | { state: 'blocked'; reason: 'captcha' | 'consent' | 'signin' }
  | { state: 'wrong-page'; q: string }
  | { state: 'waiting' }
  /** Page finished loading but has no AI Mode structure at all (error page, 5xx, odd interstitial). */
  | { state: 'not-ai-page' }
  | { state: 'ok'; text: string; complete: boolean };

/**
 * Runs inside the AI Mode tab via browser.scripting.executeScript, so it must be
 * self-contained (no imports, no closures). It only reads the page.
 *
 * Google's markup (checked 2026-12-13): each answer is a
 *   [data-scope-id="turn"][data-complete="true|false"]
 * whose prose sits in [data-container-id="main-col"] inside [data-subtree="aimc"].
 * Sources live in [data-container-id="rhs-col"] and are ignored.
 */
/** Injected into the AI tab right before navigating it away. */
export function markStale(): void {
  (globalThis as { __mcqLensStale?: boolean }).__mcqLensStale = true;
}

export function snapshotAiMode(expectedQuery: string): Snapshot {
  const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
  // The previous page is tagged before each navigation; until the new one commits
  // we must not read it (an old CAPTCHA page would otherwise look like a new one).
  if ((globalThis as { __mcqLensStale?: boolean }).__mcqLensStale) return { state: 'wrong-page', q: '' };
  const host = location.hostname;
  if (host.startsWith('consent.')) return { state: 'blocked', reason: 'consent' };
  if (location.pathname.startsWith('/sorry') || document.querySelector('form#captcha-form, #recaptcha, iframe[src*="recaptcha"]'))
    return { state: 'blocked', reason: 'captcha' };
  if (host.startsWith('accounts.')) return { state: 'blocked', reason: 'signin' };

  const q = new URLSearchParams(location.search).get('q') ?? '';
  if (squash(q) !== squash(expectedQuery)) return { state: 'wrong-page', q: q.slice(0, 40) };

  const turns = document.querySelectorAll('[data-scope-id="turn"]');
  const turn = turns[turns.length - 1] as HTMLElement | undefined;
  const scope: Element | null = turn ?? document.querySelector('[data-subtree="aimc"]');
  const main = (scope?.querySelector('[data-container-id="main-col"]') ?? scope) as HTMLElement | null;
  if (main) {
    const text = (main.innerText || main.textContent || '').trim();
    if (!text) return { state: 'waiting' };
    const flag = turn?.getAttribute('data-complete') ?? main.closest('[data-complete]')?.getAttribute('data-complete');
    return { state: 'ok', text: text.slice(0, 4000), complete: flag === 'true' };
  }

  // Fallback if Google renames things: the main region minus the echoed prompt.
  const region = document.querySelector('[role="main"]') as HTMLElement | null;
  if (!region) return document.readyState === 'complete' ? { state: 'not-ai-page' } : { state: 'waiting' };
  let text = (region.innerText || '').trim();
  const firstLine = expectedQuery.split('\n')[0];
  const lastOpt = expectedQuery.trim().split('\n').pop() ?? '';
  const idx = lastOpt ? text.lastIndexOf(lastOpt) : -1;
  if (idx >= 0) text = text.slice(idx + lastOpt.length);
  text = text.replace(firstLine, '').trim();
  return text ? { state: 'ok', text: text.slice(0, 4000), complete: false } : { state: 'waiting' };
}
