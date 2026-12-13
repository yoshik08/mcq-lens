# MCQ Lens

A Chrome extension (Manifest V3, TypeScript, WXT) for practice pages. It finds the multiple-choice questions you can see, asks **Google AI Mode in your own signed-in Chrome**, and highlights the suggested option right on the page.

It **only highlights**. It never selects, clicks or submits anything.

- No API keys, no backend: it opens AI Mode in one background tab of your browser and reads the answer.
- It runs only on the domains you allow (default: `localhost`, `127.0.0.1`) and is **off** until you switch it on.

## Install

```bash
npm install
npm run build
```

1. Open `chrome://extensions`, turn on **Developer mode**.
2. **Load unpacked** → pick `.output/chrome-mv3`.
3. Make sure you're signed in to Google in this Chrome, and that `https://www.google.com/search?udm=50&q=hi` shows AI Mode.
4. Click the toolbar icon → switch **on** → **Allow** for the current site.

After code changes run `npm run build` again and press the reload icon on the extension card.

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
                                          wait for complete + stable text                [data-container-id=main-col] text
draw highlight + panel       ◀── answer   match "B) Paris" / "B" / "Paris"
(closed Shadow DOM, top layer)            to an option, cache it
```

**Finding questions** (`utils/extract.ts`), on any page, in every frame, including inside open shadow roots (web components):

- radio/checkbox groups: `fieldset > legend`, `label[for]`, wrapping labels, `aria-labelledby`, table rows, and bare `<input> text<br>` markup (highlighted as a text range)
- ARIA `role=radiogroup` / `listbox` / `group` (Google Forms style)
- `<select>` dropdowns (placeholder like "Choose..." skipped; the dropdown is boxed and the panel shows the answer)
- plain text options that start with `A)`, `(b)`, `C.`, `1)`…
- short `ul`/`ol` lists or button groups right after a line ending in `?` or `:`
- image-only options are read by their `alt` text

LMS boilerplate such as Moodle's "Select one:" or Canvas's "Group of answer choices" is never taken as the question. Text in `nav`/`header`/`footer` never is either, and option groups inside `nav`/`aside` (shop filters) are ignored. Tested on Moodle-, Canvas- and Google-Forms-style markup (`test-pages/realistic/`).

Checkbox groups are "pick all that apply" and can get more than one highlight. Up to 12 questions per frame are handled, nearest to the screen first.

**The overlay** (`utils/overlay.ts`) is a `<mcq-lens-overlay>` element with a **closed** shadow root, `z-index: 2147483647`, and `pointer-events: none`. Its host styles are inline `!important`, so page CSS can't hide it. It sits in the browser's **top layer** (`popover="manual"`), so it stays above modal dialogs and fullscreen, and if a page script removes it, it is put back immediately. It never takes a click. It shows a box around each suggested option plus a small panel in the bottom-right with every question's answer (or `…` while searching).

**Keeping up with the page** (`entrypoints/content.ts`): a MutationObserver triggers a rescan at most every 0.5 s (throttled, so pages that never stop changing still get rescanned). The gap grows automatically if a scan is slow, capping the cost at ~5% of one core. The refresh interval is a backstop on top of that.

**Failure handling** (`entrypoints/background.ts`): one search at a time, ≥2.5 s apart. A question is never searched twice: answers are cached, and duplicate asks from several tabs are merged. An error page is detected within ~6 s, a closed AI tab immediately, and no answer within 25 s is a timeout. Failed questions are retried at most twice (after 20 s, then 40 s). If Chrome restarts the background worker mid-queue, pages re-ask after 45 s and the work continues.

## Settings

Popup: ON/OFF and Allow/Remove for the current site. **Settings** page:

| Setting | Default | Notes |
|---|---|---|
| Enabled | off | master switch |
| Refresh interval | 5 s | rescan period (2–3600). DOM changes are picked up right away anyway. |
| Allowed domains | `localhost`, `127.0.0.1` | one per line, subdomains included; `file://` for local files (also tick *Allow access to file URLs*); `*` = every site |
| Highlight color | green | |
| Overlay opacity | 90 % | applies to boxes and panel |
| Answer cache | | kept until Chrome closes; **Clear** forces new searches |
| Advanced → Search URL prefix | Google AI Mode | only for testing against the mock server |

## Privacy and safety

- Text sent to Google is only the question and its options. E-mail addresses, links, card-like numbers, phone numbers and long tokens are replaced with `[email]`, `[link]`, `[number]`, `[phone]`, `[token]`. Radio/checkbox groups inside a `<form>` that also has a password, e-mail, phone or card field are skipped entirely.
- Nothing is stored except your settings (`storage.local`) and the answer cache (`storage.session`, cleared when Chrome closes).
- If Google shows a **CAPTCHA, cookie-consent or sign-in page**, the extension pauses for 60 s and the on-page panel tells you to deal with it in the MCQ Lens Google tab. It never solves or bypasses these itself.
- The AI tab is never navigated while you're looking at it: if you switch to it, the next search opens a fresh background tab.

## Development

```bash
npm run dev        # WXT dev mode with hot reload
npm run typecheck  # tsc
npm test           # unit tests (vitest + jsdom): extraction, matching, redaction, settings
npm run e2e        # build + full browser test against local pages and a mock AI Mode
npm run pages      # serve the practice pages yourself at http://127.0.0.1:5177/
node tests/e2e/live-google.mjs   # real Google, signed-out profile (usually gets a CAPTCHA, see PROGRESS.md)
```

`npm run e2e` runs headless (no window appears). It loads the built extension and checks **41** things on the pages in `test-pages/`, using screenshot pixels to confirm the right option is boxed and the wrong ones aren't. Coverage: radio forms, label-for, plain-text options, lists, button quizzes, ARIA groups, multi-select checkboxes, a question changing in place, a modal `<dialog>`, redaction, cache/no-duplicate searches, one search at a time, live color change, domain filter, master switch, and never checking or submitting anything. Screenshots land in `tests/e2e/artifacts/`.

To try it by hand: `npm run pages`, then allow `127.0.0.1` in the popup. With the real Google provider you get real answers. Set *Advanced → Search URL prefix* to `http://127.0.0.1:5177/mock-ai/search?udm=50&q=` for canned offline answers.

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
test-pages/                 practice MCQ pages
tests/unit, tests/e2e       tests (mock AI Mode in tests/e2e/serve.mjs)
```

## If Google changes AI Mode

All Google-specific reading is in `utils/aimode.ts` (`snapshotAiMode`). The selectors were taken from the live page on 2026-12-13. If they stop matching, a fallback reads `[role=main]` minus the echoed prompt. Check the live DOM and update that one function.
