// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.google.com/search?udm=50&q=Answer+only+with+the+correct+option.%0A%0AQuestion%3A+Q%3F%0AA%29+x%0AB%29+y&mstk=abc&csuir=1"}
import { describe, expect, it } from 'vitest';
import { snapshotAiMode } from '@/utils/aimode';

const PROMPT = 'Answer only with the correct option.\n\nQuestion: Q?\nA) x\nB) y';
const turn = (complete: string | null, text: string) =>
  `<div role="main"><h1>AI Mode conversation: ${PROMPT}</h1>
   <div data-scope-id="turn" ${complete === null ? '' : `data-complete="${complete}"`}><div data-subtree="aimc"><div data-container-id="main-col">${text}</div></div></div>
   <div data-container-id="rhs-col">Sources mentioning x</div></div>`;

describe('snapshotAiMode (markup copied from live AI Mode, 2026-12-13)', () => {
  it('complete flag set but no text yet: still waiting (Google flips the flag first)', () => {
    document.body.innerHTML = turn('true', '');
    expect(snapshotAiMode(PROMPT)).toEqual({ state: 'waiting' });
  });
  it('turn just created, no flag', () => {
    document.body.innerHTML = turn(null, '');
    expect(snapshotAiMode(PROMPT)).toEqual({ state: 'waiting' });
  });
  it('answer present', () => {
    document.body.innerHTML = turn('true', 'B) y <div>Vedantu</div> +1');
    const s = snapshotAiMode(PROMPT);
    expect(s.state).toBe('ok');
    expect(s.state === 'ok' && s.text.startsWith('B) y')).toBe(true);
    expect(s.state === 'ok' && s.complete).toBe(true);
  });
  it('ignores the sources column', () => {
    document.body.innerHTML = turn('false', 'B) y');
    const s = snapshotAiMode(PROMPT);
    expect(s.state === 'ok' && s.text).toBe('B) y');
  });
  it('uses the LAST turn when there are follow-ups', () => {
    document.body.innerHTML = turn('true', 'A) x') + turn('true', 'B) y');
    const s = snapshotAiMode(PROMPT);
    expect(s.state === 'ok' && s.text).toBe('B) y');
  });
  it('wrong page (old query still loaded) is reported, not read', () => {
    document.body.innerHTML = turn('true', 'A) x');
    expect(snapshotAiMode('something else').state).toBe('wrong-page');
  });
  it('CAPTCHA form', () => {
    document.body.innerHTML = '<form id="captcha-form"></form>';
    expect(snapshotAiMode(PROMPT)).toEqual({ state: 'blocked', reason: 'captcha' });
  });
});
