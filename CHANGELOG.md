# Changelog

## 1.2.0: Firefox

- **Firefox 140+.** Same code, cross-browser `browser.*` API; Firefox manifest with add-on ID, minimum versions and the `websiteContent` data-collection declaration AMO requires. Passes Mozilla's add-on linter with no errors or warnings.
- **Welcome page** on first install with three setup steps.
- **Site-access check:** Firefox lets users revoke site access; the popup now says so and offers **Grant access**.
- **Fixed:** dropdown answers starting with "Select", "Choose", "Pick" or "Please" (e.g. "Selective breeding") were dropped as placeholders.
- **Fixed:** the letter badge could cover the next option's text; it now sits beside the box.
- **Fixed:** the answer panel faded when it only grazed an option; it now fades only on real overlap.
- Answer timeout 25 s → 20 s, so one unanswerable question holds the queue for less time.
- Store kit: privacy policy, listing text, permission justifications, 1280×800 screenshots and promo tiles.

## 1.1.0: intense testing

22 bugs found and fixed by a much harsher test round (see [PROGRESS.md](PROGRESS.md)), including:

- Moodle, Canvas and Google Forms layouts, tables, dropdowns, image options, shadow DOM and iframes.
- Pages with constant DOM churn, innerHTML re-renders, or CSS/JS that hides overlays.
- Recovery from a slow or broken Google answer, CAPTCHA (resumes seconds after solving), a closed Google tab, and Chrome restarting the background worker.
- The answer panel moves to a corner that covers no option.

## 1.0.0

First release: ON/OFF, refresh interval, allowed domains, highlight colour and opacity; question extraction; Google AI Mode in a reused background tab; Shadow DOM top-layer overlay; caching and one-search-at-a-time queue; never selects or submits.
