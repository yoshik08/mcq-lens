# Progress

## 2026-12-13: intense testing round (v1.1.0)

Ran a much harsher round of tests: real LMS markup, a large set of AI reply formats, stress, hostile pages, and every failure mode. Bugs found and fixed:

| # | Found by | Bug | Fix |
|---|---|---|---|
| 1 | Moodle fixture | Used the screen-reader-only "Select one:" as the question | Generic LMS phrases are stripped (`cleanQuestion`) |
| 2 | Moodle fixture | Multi-select checkboxes with different `name`s never grouped | Checkboxes grouped by their shared container |
| 3 | Canvas fixture | Question became "Group of answer choices" | Same as 1 |
| 4 | Google Forms fixture | Required-field `*` kept in the question; only the radio circle highlighted | `*` stripped; the whole `<label>` is highlighted |
| 5 | hand-written fixture | `<input> 7<br>` options had no text | Option = text range up to the next `<br>`/input, highlighted via `Range` |
| 6 | table fixture | Radio in its own `<td>`: no option text | Climb to the row when the cell is empty |
| 7 | select fixture | `<select>` dropdowns unsupported | New `fromSelects`; placeholder skipped |
| 8 | images fixture | Image-only options had no text | `alt` text used |
| 9 | not-quizzes fixture | Shop "Brand" filter took the nav bar as its question; "Theme" toggle read as a question | Nav/header/footer/aside excluded; question needs ≥ 8 chars |
| 10 | reply corpus | `**B**`, letters on separate lines, "Options A and C are correct" not understood | Markdown stripped; per-line multi-letter parsing |
| 11 | storm stress | Constant DOM churn starved the MutationObserver debounce, so new questions were missed | Throttle instead of debounce, adaptive gap (≤ ~5% CPU) |
| 12 | re-render stress | innerHTML re-renders every 300 ms left the highlight on detached nodes | Rescan on the next frame when a highlighted node is detached |
| 13 | hostile stress | Page CSS (`display:none !important`) and a script removing foreign nodes killed the overlay | Inline `!important` host styles + a guard that re-attaches it at once |
| 14 | shadow stress | Web-component (open shadow root) quizzes not found | All open shadow roots are scanned |
| 15 | iframe stress | Quizzes in iframes not found | `allFrames: true` |
| 16 | failures stress | One bad question blocked good ones for 103 s | Error pages detected in ~6 s; 25 s answer timeout; retries capped at 2 |
| 17 | sw-killed stress | Chrome restarting the background worker lost the queue; 1/6 answered | Pages re-ask unanswered questions after 45 s (duplicates are merged, so it costs nothing) |
| 18 | captcha stress | After a CAPTCHA, the stale /sorry page was re-detected, so answers waited an extra 60 s | Old page tagged stale before navigating |
| 19 | captcha stress | Solving the CAPTCHA still waited out the full 60 s backoff | Tab watched during backoff; resumes within seconds |
| 20 | tab-closed stress | Closing the AI tab mid-search cost 78 s | Closed tab detected immediately and retried at once in a fresh tab |
| 21 | user-views-ai-tab stress | An AI tab you were viewing got navigated away if its window wasn't focused (switched app, second monitor) | Any AI tab that is its window's shown tab counts as in use; a fresh background tab is used |
| 22 | README screenshots | The answer panel sat in the bottom-right corner over the options; "1.Which" was missing a space | Panel picks the first corner that covers no option (fades if none); spacing fixed after leading numbers |

Test bugs fixed along the way: the leak check matched "Jane Austen"; stress pages inlined a helper as `${fn}(i)` (parsed as an arrow function, so no option was right); the pixel helper timed out on re-rendered nodes.

### Real Google findings (signed-in Chrome, 2026-12-13)
- `snapshotAiMode` reads real answers: `B) Paris`, `C) Nitrogen`, `B) Saturn`, `B) NaCl`, `C) White blood cells`.
- Google sets `data-complete="true"` **before** any answer text arrives, then keeps appending text (explanations) after it. The extension already treats empty text as "waiting" and needs 1.2 s of stable text. The mock now copies this order, and a unit test covers it.
- A tab that was hidden from load until 6.9 s held the complete answer 0.6 s after becoming visible, which strongly suggests AI Mode renders in background tabs. In the Claude-in-Chrome setup tabs always report `visible`, so a fully hidden run against real Google couldn't be recorded there.

### Verified (`npm run test:all`)
- typecheck clean
- unit: 90 tests (extraction incl. 8 real-world layouts and a no-false-positives page, 44-reply matcher set, AI Mode snapshot states, redaction, settings)
- `e2e` (run.mjs): 41 checks, headless, pixel-verified highlights
- `hidden-tab-raw.mjs`: no Playwright (it fakes visibility). Chromium off-screen, raw DevTools protocol; AI tab `hidden` in 39/39 samples, 5/5 answers right
- `stress.mjs`: 14 sections (40-question page, two tabs, re-render, storm, 5,000-paragraph page, hostile page, shadow DOM, iframe, failure modes, CAPTCHA, AI tab closed, user viewing AI tab, worker killed, toggle spam, idle cost)

Measured: first answer ~2.4 s; ~2.5 s per question (the deliberate gap between searches); scan of a 5,000-paragraph page p50 11 ms; idle cost 15 ms per 20 s; 0 duplicate searches.

### Still not verified
- The extension end to end in the user's own Chrome with real AI Mode. Automation can't load an unpacked extension there, and a fresh signed-out browser gets a Google CAPTCHA on the first search (handled correctly: paused, message shown, nothing clicked).
- **Check after loading it:** `npm run pages`, allow `127.0.0.1`, open http://127.0.0.1:5177/radio-form.html, and leave the Google tab in the background. All 3 questions should be highlighted within ~15 s.

### Known limits
- Closed shadow roots and cross-origin iframes on non-allowed domains are not read (by design).
- An FAQ page with "Which ...?" followed by a short list on an *allowed* domain can be read as a question.
- Quizzes that draw options on `<canvas>` or as images without `alt` can't be read.

## 2026-12-13: v1.0.0
First complete build: all requested features, 31 unit tests and 41 e2e checks.
