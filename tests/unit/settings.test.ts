import { describe, expect, it } from 'vitest';
import { isHostAllowed, normalizeDomain, sanitizeSettings, DEFAULT_SETTINGS } from '@/utils/settings';
import { redact } from '@/utils/redact';
import { buildPrompt, mcqKey, stripOptionMarker } from '@/utils/text';

describe('domains', () => {
  it('normalizes entries', () => {
    expect(normalizeDomain(' https://Quiz.Example.com:8080/path?x ')).toBe('quiz.example.com');
    expect(normalizeDomain('*.example.com')).toBe('example.com');
    expect(normalizeDomain('file')).toBe('file://');
  });
  it('matches hosts and subdomains only', () => {
    const list = ['example.com', 'localhost'];
    expect(isHostAllowed('https://example.com/a', list)).toBe(true);
    expect(isHostAllowed('https://quiz.example.com/a', list)).toBe(true);
    expect(isHostAllowed('https://notexample.com/a', list)).toBe(false);
    expect(isHostAllowed('http://localhost:5177/x', list)).toBe(true);
    expect(isHostAllowed('chrome://extensions', ['*'])).toBe(false);
    expect(isHostAllowed('file:///C:/q.html', list)).toBe(false);
    expect(isHostAllowed('file:///C:/q.html', ['file://'])).toBe(true);
  });
});

describe('sanitizeSettings', () => {
  it('clamps and repairs', () => {
    const s = sanitizeSettings({ intervalSec: 0, overlayOpacity: 7, highlightColor: 'red', providerUrl: 'javascript:alert(1)' });
    expect(s.intervalSec).toBe(2);
    expect(s.overlayOpacity).toBe(1);
    expect(s.highlightColor).toBe(DEFAULT_SETTINGS.highlightColor);
    expect(s.providerUrl).toBe(DEFAULT_SETTINGS.providerUrl);
    expect(s.enabled).toBe(false);
  });
});

describe('redact', () => {
  it('removes personal data and secrets', () => {
    const out = redact('Mail jane.doe@school.edu, card 4111 1111 1111 1111, call +1 415 555 0134, see https://x.io/?token=abc, key tok_FAKE0abcdefghijklmnopqrstuvwxyz1234');
    expect(out).not.toMatch(/jane|4111|415|token=|tok_FAKE0/);
    expect(out).toContain('[email]');
  });
  it('keeps ordinary numbers', () => {
    expect(redact('What is 12 multiplied by 12? 144 or 1984?')).toBe('What is 12 multiplied by 12? 144 or 1984?');
  });
});

describe('text helpers', () => {
  it('strips option markers', () => {
    expect(stripOptionMarker('A) Paris')).toBe('Paris');
    expect(stripOptionMarker('(b) 6')).toBe('6');
    expect(stripOptionMarker('C. Rome')).toBe('Rome');
    expect(stripOptionMarker('2 apples')).toBe('2 apples');
  });
  it('keys are stable and whitespace/case-insensitive', () => {
    expect(mcqKey('Q?', ['A', 'B'])).toBe(mcqKey(' q? ', ['a', ' b']));
    expect(mcqKey('Q?', ['A', 'B'])).not.toBe(mcqKey('Q?', ['B', 'A']));
  });
  it('builds the prompt with the required instruction first', () => {
    const p = buildPrompt('Capital?', ['Berlin', 'Paris'], false);
    expect(p.startsWith('Answer only with the correct option')).toBe(true);
    expect(p).toContain('B) Paris');
  });
});
