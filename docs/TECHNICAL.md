# MCQ Lens: technical notes

Contents: [How it works](#how-it-works) · [Firefox](#firefox) · [Finding questions](#finding-questions) · [The overlay](#the-overlay) · [Keeping up with the page](#keeping-up-with-the-page) · [Talking to AI Mode](#talking-to-ai-mode) · [Failure handling](#failure-handling) · [Tests](#tests) · [Layout](#layout) · [If Google changes AI Mode](#if-google-changes-ai-mode)

## How it works

```
page (content script)                     background (service worker)               AI Mode tab (background)
─────────────────────                     ───────────────────────────               ─────────────────────────
scan on load, DOM change,                 cache hit? → answer right away
and every N seconds          ── ask ──▶   already queued? → just add this tab
extract question + options                else queue (one search at a time,
redact e-mails/cards/phones               ≥2.5 s apart)                ── navigate ──▶  google.com/search?udm=50&q=…
                                                                                         "Answer only with the correct option…"
                                          poll the tab every 0.6 s     ◀── read ──      [data-scope-id=turn][data-complete]
                                          wait for text + 1.2 s stable                   [data-container-id=main-col] text
draw highlight + panel       ◀── answer   match "B) Paris" / "B" / "Paris"
(closed Shadow DOM, top layer)            to an option, cache it
```

Built with [WXT](https://wxt.dev) (Manifest V3, TypeScript, Vite).

## Firefox

One codebase; WXT builds `.output/chrome-mv3` and `.output/firefox-mv3`. Differences that matter:

- All extension calls go through `browser` from `wxt/browser` (Chrome's `chrome.*` on Chrome, Firefox's native promise API on Firefox).
- Firefox MV3 has no service worker: the background is an event page (`background.scripts`). Firefox can suspend it when idle, the same as Chrome stopping its worker; pages re-ask unanswered questions after 45 s.
- `tabs.update({ autoDiscardable })` is Chrome-only, so it's a separate call whose failure is ignored, never part of the navigation.
- Firefox lets users withhold or revoke MV3 site access. The popup checks `permissions.contains({ origins: ['<all_urls>'] })` and offers **Grant access**.
- Manifest (Firefox only): `browser_specific_settings.gecko.id = mcq-lens@yoshik.xyz`, `strict_min_version 140.0` (Android 142.0, needed for the data-collection key), `data_collection_permissions.required = ["websiteContent"]`, because question text goes to Google.
- Requires Firefox 140+, which brings the Popover API (top layer), `checkVisibility`, `color-mix`, `storage.session` and `scripting.executeScript({ func, args })`.

## Finding questions

`utils/extract.ts` runs on any allowed page, in every frame, and inside open shadow roots (web components):

- radio/checkbox groups: `fieldset > legend`, `label[for]`, wrapping labels, `aria-labelledby`, table rows, and bare `<input> text<br>` markup (highlighted as a DOM `Range`)
- ARIA `role=radiogroup` / `listbox` / `group` (Google Forms style); the whole `<label>` is highlighted, not just the radio circle
- `<select>` dropdowns (placeholders like "Choose..." skipped; the dropdown is boxed and the panel names the answer)
- plain text options that start with `A)`, `(b)`, `C.`, `1)`…
- short `ul`/`ol` lists or button groups right after a line ending in `?` or `:`
- image-only options, read by their `alt` text

The question text comes from `aria-labelledby`/`aria-label`, then the `legend`, then the text around the options, then the nearest block above them. LMS boilerplate such as Moodle's "Select one:", Canvas's "Group of answer choices" or a required-field `*` is stripped. Text in `nav`/`header`/`footer` is never used, and option groups inside `nav`/`aside` (shop filters) are ignored. A question needs at least 8 characters.

Checkbox groups are "pick all that apply" and can get several highlights. Up to 12 questions per frame are handled, nearest to the screen first.

Before anything leaves the page, `utils/redact.ts` replaces e-mail addresses, links, card-like numbers, phone numbers and long tokens. Option groups in a `<form>` that also has a password, e-mail, phone or card field are skipped.

## The overlay

`utils/overlay.ts` draws into a `<mcq-lens-overlay>` element with a **closed** shadow root:

- `pointer-events: none` everywhere: it never takes a click.
- Host styles are inline `!important` with `z-index: 2147483647`, so page CSS can't hide or bury it.
- It sits in the browser's **top layer** (`popover="manual"`) and re-raises itself when a modal dialog or fullscreen opens.
- A guard MutationObserver puts it straight back if a page script removes it.
- The answer panel goes in the first screen corner where it covers no option; if every corner would, it fades to 35%.

## Keeping up with the page

`entrypoints/content.ts`:

- A MutationObserver triggers a rescan at most every 0.5 s. This is a throttle, not a debounce, so pages that never stop changing (tickers, countdowns) still get rescanned. The gap grows if a scan is slow, so a heavy page never costs more than ~5% of one core.
- When a page rebuilds its DOM and a highlighted node is detached, it rescans on the next animation frame so the highlight follows.
- The refresh interval setting is a backstop on top of that. Hidden tabs don't scan.
- Questions are keyed by a hash of question + options. Changing text means a new question, and a countdown next to the question does not.

## Talking to AI Mode

- One reused background tab (`active: false`, `autoDiscardable: false`). It is navigated to `https://www.google.com/search?udm=50&q=<prompt>`.
- The prompt starts with "Answer only with the correct option." followed by `Question: …` and `A) … B) …`. Multi-select groups ask for every correct letter.
- The background worker polls the tab every 0.6 s with `chrome.scripting.executeScript(snapshotAiMode)`, a synchronous read-only snapshot. Polling from the worker isn't subject to background-tab timer throttling.
- The snapshot checks that the page's `q=` matches the prompt, so an old or half-loaded page reads as "not yet". Before each navigation the old page is tagged stale, so an old CAPTCHA page can't be mistaken for a new one.
- Real AI Mode sets `data-complete="true"` **before** any text arrives and keeps appending afterwards, so an answer is accepted once there is text and it has been stable for 1.2 s (or 4 s without the flag).
- `utils/match.ts` turns the reply into option indices: letter forms (`B)`, `(B)`, `**B**`, `Answer: B`, `Option B`, `A, C`, `Options A and C`, one letter per line), then text matching (earliest whole-word option in the first line, longest on ties), then the first 600 characters.
- If the AI tab is the shown tab of its window, you may be reading it, so the next search opens a fresh background tab instead.

## Failure handling

| Situation | What happens |
|---|---|
| Several tabs ask the same question | Merged into one search; all tabs get the answer |
| Same question again later | Answered from the session cache, no search |
| CAPTCHA / consent / sign-in page | Paused (up to 60 s) with a message on the page; resumes within seconds once the Google tab is cleared. Never solved or bypassed. |
| Google error page | Detected in ~6 s |
| No answer | 25 s timeout |
| AI tab closed mid-search | Detected immediately, retried once in a fresh tab |
| Failed question | Retried at most twice (after 20 s, then 40 s) |
| Chrome restarts the background worker | Pages re-ask unanswered questions after 45 s |
| Turned off | Queue cleared, overlays removed |

## Tests

| Command | What |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | 90 unit tests (vitest + jsdom): extraction on practice and real-world-style pages (Moodle, Canvas, Google Forms, tables, dropdowns, images, plus a page that must yield nothing), 44 AI reply formats, AI Mode snapshot states, redaction, settings |
| `npm run e2e` | 41 browser checks, headless, with the built extension and a mock AI Mode. Highlights are verified from screenshot pixels because the overlay is a closed shadow root. |
| `npm run e2e:hidden` | No Playwright (it fakes `visibilityState`). Chromium off-screen over the raw DevTools protocol; confirms answers arrive while the AI tab is genuinely hidden. |
| `npm run stress` | 14 sections: 40-question page, two tabs, innerHTML re-renders, DOM churn, a 5,000-paragraph page, hostile CSS/JS, shadow DOM, iframes, provider failures, CAPTCHA, AI tab closed, user viewing the AI tab, worker killed, toggle spam, idle cost |
| `npm run e2e:firefox` | The Firefox suite: the built add-on in real Firefox (headless) via Puppeteer + WebDriver BiDi: the base checks plus layouts, hostile page, re-render, 15 questions, failures, CAPTCHA, closed tab, hidden AI tab and toggle spam. It needs `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` (set by the script) to reach the add-on's own pages, and pins the add-on's UUID with the `extensions.webextensions.uuids` pref. |
| `npm run lint:firefox` | Mozilla's `addons-linter` (what AMO runs on upload), warnings as errors |
| `npm run test:all` | all of the above, both browsers |
| `node tests/e2e/live-google.mjs` | real Google in a fresh signed-out profile (usually gets a CAPTCHA) |
| `node scripts/screenshots.mjs` | the README screenshots |
| `node scripts/store-assets.mjs` | store screenshots (1280×800) and promo tiles |
| `npm run zip` | store packages: `mcq-lens-<v>-chrome.zip`, `-firefox.zip`, `-sources.zip` |

The mock AI Mode (`tests/e2e/serve.mjs`) copies Google's markup and its complete-flag-first streaming order. It can also be slow, stuck, nonsensical, return HTTP 500, or redirect to a CAPTCHA.

To try it by hand: `npm run pages`, then allow `127.0.0.1` in the popup. For canned offline answers, set *Settings → Advanced → Search URL prefix* to `http://127.0.0.1:5177/mock-ai/search?udm=50&q=`.

## Layout

```
entrypoints/background.ts   queue, dedupe, cache, AI tab, polling, backoff
entrypoints/content.ts      scan loop, MutationObserver, overlay wiring
entrypoints/popup/          ON/OFF + per-site allow
entrypoints/options/        settings page
utils/extract.ts            question/option detection
utils/match.ts              AI reply → option index(es)
utils/aimode.ts             snapshot function injected into the AI Mode tab
utils/overlay.ts            shadow-DOM overlay
utils/redact.ts             personal-data scrubbing
utils/settings.ts           settings schema, domain matching
test-pages/                 practice MCQ pages (+ realistic/ LMS-style fixtures, demo.html)
tests/unit, tests/e2e       tests
scripts/                    icon + screenshot generators
```

## If Google changes AI Mode

All Google-specific reading is in `utils/aimode.ts` (`snapshotAiMode`). The selectors were taken from the live page on 2026-12-13. If they stop matching, a fallback reads `[role=main]` minus the echoed prompt. Check the live DOM and update that one function, then the mock in `tests/e2e/serve.mjs`.
