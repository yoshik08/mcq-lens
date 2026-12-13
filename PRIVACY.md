# MCQ Lens privacy policy

_Last updated: 14 December 2026_

MCQ Lens is a browser extension that highlights the likely answer to
multiple-choice questions on pages you allow. This policy explains what data it
handles. The short version: **it has no servers, no accounts and no analytics.
The only thing that leaves your device is the question you're looking at, sent
to Google through your own browser.**

## What MCQ Lens reads

Only on websites you have added to its *Allowed domains* list, and only while
it is switched on, MCQ Lens reads the text of multiple-choice questions and
their answer options from the page. It does not read pages on other websites,
and it does not read form fields, passwords or anything you type.

It also reads the answer text from the Google AI Mode tab it opens.

## What it sends, and to whom

For each question, MCQ Lens opens Google AI Mode (`https://www.google.com/search`)
in a background tab of your browser and searches for:

- the instruction "Answer only with the correct option", and
- the question text and its answer options.

Before anything is sent, e-mail addresses, web links, card-like numbers, phone
numbers and long tokens in that text are replaced with placeholders such as
`[email]`. Question groups inside a form that also asks for a password, e-mail,
phone number or card number are skipped entirely.

This search happens in your browser with your Google session, exactly as if you
had typed the question into Google yourself. Google's own
[Privacy Policy](https://policies.google.com/privacy) applies to it. MCQ Lens
sends nothing to its developer or to anyone else.

## What it stores

On your device only:

- **Your settings** (on/off, refresh interval, allowed domains, highlight
  colour, overlay opacity), in the browser's extension storage.
- **Answers from this browser session**, so the same question isn't searched
  twice. They are kept in session storage and deleted when you close the
  browser, or earlier with *Settings → Answer cache → Clear*.

## What it doesn't do

- No analytics, telemetry, tracking or advertising.
- No selling, sharing or transferring of data to third parties, other than the
  search described above, which your browser sends to Google.
- No remote code: everything the extension runs is inside the package you
  install.
- It never selects, clicks or submits answers.

## Your control

Switch MCQ Lens off, remove a site from *Allowed domains*, clear the answer
cache, or uninstall the extension at any time. Uninstalling deletes its
settings.

## Contact

Questions about this policy: open an issue at
<https://github.com/yoshik08/mcq-lens/issues>.
