# MCQ Lens

**See the likely answer while you practise.** MCQ Lens is a browser extension
for Chrome and Firefox that spots the multiple-choice questions on your practice pages, asks Google AI
Mode in your own browser, and highlights the suggested option right where it
is. You still pick and submit every answer yourself.

<p align="center">
  <img src="docs/screenshots/quiz.png" width="760" alt="A Cell Biology practice page with three questions. MCQ Lens has drawn green boxes around Mitochondria (B), White blood cells (C), and Neon and Argon (A and C) for the select-all question. A small dark panel in the corner lists all three answers.">
</p>

| | |
|---|---|
| **Version** | 1.2.0 |
| **Browsers** | Chrome 114+ and Firefox 140+ (Manifest V3) |
| **Download** | [Latest release](https://github.com/yoshik08/mcq-lens/releases/latest) |
| **Needs** | A Google account signed in to Chrome with AI Mode available |
| **Costs** | Nothing. No API keys, no servers, no accounts. |

## What's new in 1.2

- **Firefox.** The same extension now runs on Firefox 140+, tested in real Firefox with its own 69-check suite.
- **Welcome page.** On first install, the settings open with three setup steps.
- **Dropdown fix.** Answers that start with "Select", like "Selective breeding", were being dropped.
- **Tidier highlights.** The letter badge now sits beside the box, so it never covers the next option. The answer panel only fades when it really covers an option.
- **Site-access check (Firefox).** If you revoke MCQ Lens's site access, the popup says so and offers **Grant access**.

<details><summary>What was new in 1.1</summary>

- **Works on real quiz sites.** Moodle, Canvas and Google Forms layouts, tables, dropdowns, image options, web components and quizzes inside iframes.
- **The answer panel moves out of the way.** It picks a screen corner that covers no option.
- **Much tougher.** One bad question no longer holds up the rest. A solved CAPTCHA resumes in seconds. Closing the Google tab, or Chrome restarting the extension, no longer loses questions.
- **Stays on screen.** Pages that rebuild themselves or try to hide overlays can't knock the highlight off.

</details>

Full history: [CHANGELOG.md](CHANGELOG.md).

## What it does

- **Uses your own Google.** Questions go to [Google AI Mode](https://www.google.com/search?udm=50) in a background tab of *your* browser, signed in as you. No API key and no middleman.
- **Highlights, never answers for you.** A box and a letter go around the suggested option. It never ticks a box, clicks a button or submits a form.
- **Hands-free.** No clicks or shortcuts: answers appear as soon as questions are on screen and update when the page moves to the next question.
- **Reads real quiz pages.** Radio buttons, checkboxes ("select all that apply" gets every right option), dropdowns, plain `A) B) C)` text, button quizzes and image options. LMS boilerplate like "Select one:" is never mistaken for the question.
- **Stays out of the way.** Clicks pass straight through the overlay. It sits above pop-up dialogs and fullscreen. The page's own styles can't touch it.
- **One question, one search.** Answers are cached, the same question in two tabs is searched once, and searches never overlap.
- **Careful with your data.** Only the question and its options are sent. E-mails, card numbers, phone numbers, links and tokens are blanked out first.
- **Only where you say.** It's off until you switch it on, and only runs on the sites you allow.

<table>
  <tr>
    <td width="46%" valign="top"><img src="docs/screenshots/popup.png" alt="The popup: an on/off switch, the current site learn.example.edu with a Remove button, the status 'Watching this page every 5s.', and a Settings button."><br><sub><b>Popup.</b> On/off and allow this site.</sub></td>
    <td width="54%" valign="top"><img src="docs/screenshots/settings.png" alt="The settings page: Enabled switch, refresh interval, allowed domains list, highlight color, overlay opacity slider and answer cache with a Clear button."><br><sub><b>Settings.</b> Interval, sites, colour, opacity.</sub></td>
  </tr>
</table>

## Get started

Store listings are on the way. Until then, download the zip for your browser
from the [latest release](https://github.com/yoshik08/mcq-lens/releases/latest).

**Chrome / Edge / Brave**
1. Unzip `mcq-lens-1.2.0-chrome.zip`.
2. Open `chrome://extensions`, turn on **Developer mode** (top right), click
   **Load unpacked** and pick the unzipped folder.

**Firefox**
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `mcq-lens-1.2.0-firefox.zip`.
   Temporary add-ons are removed when Firefox closes. The permanent install
   comes with the addons.mozilla.org listing.

**Then, in either browser**
1. Make sure you're signed in to Google and that
   [AI Mode](https://www.google.com/search?udm=50&q=hello) opens for you.
2. On first install the settings open. Switch MCQ Lens **on**.
3. Open a practice page, click the MCQ Lens icon and press **Allow**.

Answers show up within a few seconds. The first time, a Google tab opens quietly in the background. Leave it there; MCQ Lens reuses it.

**Build it yourself** (Node.js 20+): `npm install`, then `npm run build`
(Chrome, `.output/chrome-mv3`) or `npm run build:firefox` (`.output/firefox-mv3`).

**Try it on the built-in practice pages:** run `npm run pages`, allow
`127.0.0.1` in the popup, and open <http://127.0.0.1:5177/demo.html>.

## Settings

| Setting | Default | |
|---|---|---|
| Enabled | Off | Master switch, same as the popup. |
| Refresh interval | 5 s | How often the page is rescanned (2–3600 s). Changes on the page are picked up right away anyway. |
| Allowed domains | `localhost`, `127.0.0.1` | One per line; subdomains included. `file://` for local files (also tick *Allow access to file URLs* on the extension card); `*` for every site. |
| Highlight color | Green | |
| Overlay opacity | 90% | Boxes and panel. |
| Answer cache | | Kept until you close the browser. **Clear** asks again. |

## FAQ

**Does it pick or submit answers for me?**
No. It only draws on top of the page, and the overlay can't even receive clicks.

**Do I need an API key or an account?**
No. It uses Google AI Mode in your own signed-in Chrome, the same as typing the question into Google yourself.

**Why did a Google tab open?**
That's where the questions are asked. It opens in the background and gets reused. If you switch to it, MCQ Lens leaves it alone and uses a fresh tab for the next question.

**Google is showing a CAPTCHA.**
The panel on the page tells you when that happens. Solve it in the Google tab yourself; answers continue a few seconds later. MCQ Lens never solves or skips CAPTCHAs.

**Is the highlighted answer always right?**
No. It's what Google's AI suggests, and AI can be wrong. Use it to check your reasoning, not as the final word.

**Which quiz sites work?**
Anything that shows questions as normal web page content: Moodle, Canvas and Google Forms style pages, plain HTML quizzes, tables, dropdowns and quiz apps with button options. Questions drawn on a `<canvas>`, or shown only as images with no alt text, can't be read.

**Can I use it on a graded test?**
Only where outside help is allowed. It's built for practice and self-study.

## Permissions

| Permission | Why |
|---|---|
| Access to sites (`<all_urls>`) | To read questions on the sites *you* allow (it exits immediately everywhere else) and to read the answer from the Google tab. |
| `tabs` | To open and reuse the one background Google tab. |
| `scripting` | To read the answer text from that tab. |
| `storage` | Your settings, and the answer cache (cleared when the browser closes). |

## Privacy

- Nothing goes anywhere except Google, through your own browser, and only the question and its options.
- No analytics, no tracking, no servers of its own.
- Stored on your computer only: your settings, plus the answers from this browser session.
- Full policy: [PRIVACY.md](PRIVACY.md).

## For developers

```bash
npm run dev        # hot-reload development build
npm test           # 90 unit tests
npm run e2e        # 41 browser checks against a mock AI Mode
npm run e2e:firefox # the Firefox suite (real Firefox, headless)
npm run zip        # store packages for both browsers into .output/
npm run test:all   # everything, both browsers
```

How it works, the failure handling and the test suites are described in [docs/TECHNICAL.md](docs/TECHNICAL.md). Progress and known limits are in [PROGRESS.md](PROGRESS.md).

Store submission material (listing text, permission justifications, images) is in [store/](store/LISTING.md).

Built with [WXT](https://wxt.dev) and TypeScript. MIT licensed, see [LICENSE](LICENSE).
