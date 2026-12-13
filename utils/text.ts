export const LETTERS = 'ABCDEFGHIJKLMNOP';

export function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Removes "A)", "(b)", "3.", "C:" style markers the page put in front of an option. */
export function stripOptionMarker(s: string): string {
  return collapse(s)
    .replace(/^\(?([A-Pa-p]|[1-9])\)\s*/, '')
    .replace(/^([A-Pa-p]|[1-9])[.:]\s+/, '')
    .trim();
}

/** FNV-1a 32-bit; enough to key a question + its options. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function mcqKey(question: string, options: string[]): string {
  return hash(collapse(question).toLowerCase() + '\u0001' + options.map((o) => collapse(o).toLowerCase()).join('\u0002'));
}

export function buildPrompt(question: string, options: string[], multi: boolean): string {
  const lines = [
    multi
      ? 'Answer only with the correct option. More than one option may be correct; list every correct letter.'
      : 'Answer only with the correct option.',
    '',
    `Question: ${question}`,
    ...options.map((o, i) => `${LETTERS[i]}) ${o}`),
  ];
  return lines.join('\n');
}
