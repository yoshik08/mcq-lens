# Store submission kit

Everything both stores ask for, ready to paste. Packages come from `npm run zip`
(also attached to each GitHub release):

| Store | Upload | Also upload |
|---|---|---|
| Chrome Web Store | `mcq-lens-<version>-chrome.zip` | — |
| addons.mozilla.org | `mcq-lens-<version>-firefox.zip` | `mcq-lens-<version>-sources.zip` (AMO asks for source because the code is bundled) |

Images are in `store/assets/` (regenerate with `node scripts/store-assets.mjs`).

---

## Shared listing text

**Name:** MCQ Lens

**Summary** (Chrome ≤ 132 chars, AMO ≤ 250):
> Highlights the likely answer to multiple-choice questions on your practice pages, using Google AI Mode in your own browser.

**Category:** Chrome: *Education*. AMO: *Other* (or *Search Tools*).

**Description:**

> MCQ Lens is a study aid for practice quizzes. It spots the multiple-choice
> questions on the page you're studying, asks Google AI Mode in your own
> browser, and highlights the suggested option right where it is. You still
> pick and submit every answer yourself.
>
> HOW IT WORKS
> • Switch it on and allow your practice site. Nothing runs anywhere else.
> • Questions are sent to Google AI Mode in a background tab of your own
>   browser, signed in as you. No API key, no account, no servers.
> • A box and a letter appear around the suggested option, plus a small panel
>   listing every answer. No clicks or keyboard shortcuts needed.
> • When the page moves to the next question, the highlight follows.
>
> WORKS ON REAL QUIZ PAGES
> Radio buttons, "select all that apply" checkboxes, dropdowns, plain A) B) C)
> text, button quizzes, image options, Moodle-, Canvas- and Google-Forms-style
> pages, web components and embedded frames.
>
> STAYS OUT OF THE WAY
> • Highlights only: it never ticks, clicks or submits anything.
> • Clicks pass straight through the overlay, which stays above pop-ups.
> • The answer panel moves to a corner that doesn't cover the options.
> • One search per question: answers are cached and duplicates merged.
>
> PRIVATE
> Only the question and its options are sent, to Google, by your browser.
> E-mails, card numbers, phone numbers and links are blanked out first.
> No analytics, no tracking.
>
> Please note: answers come from Google's AI and can be wrong. Use MCQ Lens to
> check your reasoning, and only where outside help is allowed.

**Homepage / support URL:** https://github.com/yoshik08/mcq-lens
**Privacy policy URL:** https://github.com/yoshik08/mcq-lens/blob/main/PRIVACY.md

---

## Chrome Web Store: Privacy practices tab

**Single purpose:**
> Highlight the likely correct option of multiple-choice questions on pages the user allows, using Google AI Mode in the user's own browser.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `storage` | Saves the user's settings (on/off, allowed domains, colour, opacity, interval) and caches answers for the browser session so a question is not searched twice. |
| `tabs` | Opens one background tab for Google AI Mode, reuses it for later questions, and leaves it alone if the user is viewing it. Also reads the active tab's address in the popup to offer "Allow this site". |
| `scripting` | Reads the answer text from the Google AI Mode tab the extension opened (a read-only snapshot of the page). |
| Host permission `<all_urls>` | The user chooses which quiz sites to use it on (any domain), so the content script must be able to run there; it exits immediately on every site that is not in the user's Allowed domains list. Access to google.com is needed to read the AI Mode answer. |
| Remote code | **No.** All code is in the package. |

**Data usage** (tick these):
- ☑ **Website content**: question and option text is sent to Google AI Mode through the user's browser to get an answer.
- Everything else: not collected.

**Certifications** (all true):
- ☑ I do not sell or transfer user data to third parties, outside of the approved use cases
- ☑ I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- ☑ I do not use or transfer user data to determine creditworthiness or for lending purposes

**Images:** icon `public/icon/128.png` · screenshots `store/assets/screenshot-1-quiz.png`, `screenshot-2-settings.png` (1280×800) · small promo tile `promo-small-440x280.png` · marquee (optional) `promo-marquee-1400x560.png`

---

## addons.mozilla.org

- **Platforms:** Firefox desktop only (Firefox for Android is untested).
- **Minimum version:** 140 (set in the manifest).
- **Data collection** is declared in the manifest: `websiteContent` (required). AMO shows it in the install prompt.
- **Source code:** upload the sources zip. Reviewer notes:

> Built with WXT 0.21 (Vite) + TypeScript. To reproduce the exact package:
> Node 20+, `npm ci`, `npm run build:firefox` → `.output/firefox-mv3/`
> (or `npm run zip` for the zip). No minified third-party code is included;
> the bundle is the project's own TypeScript plus WXT's small runtime.
>
> How to test: install, switch it on in the welcome tab, then open any page with
> multiple-choice questions on an allowed domain. For a quick local test,
> `npm run pages` serves practice pages on http://127.0.0.1:5177/ (127.0.0.1 is
> allowed by default). Answers come from Google AI Mode
> (google.com/search?udm=50) in a background tab, which needs a Google session
> where AI Mode is available.

- **Images:** same screenshots as Chrome.

---

## Before you submit (review risks worth knowing)

- Both stores give **`<all_urls>`** an in-depth review. The justification above explains why it's needed.
- MCQ Lens runs searches on google.com from a background tab. Google's Terms of Service restrict automated access to its services. This is the user's own session at human pace (one search at a time, ≥ 2.5 s apart), but a reviewer or Google may still object.
- Quiz-answering tools can draw academic-integrity questions from reviewers. The listing states it is a study aid for practice, never submits answers, and tells users to use it only where outside help is allowed.
