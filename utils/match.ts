import { LETTERS, collapse } from './text';

export interface MatchResult {
  /** Indices into the options array; empty when nothing could be matched. */
  indices: number[];
  /** How the match was made, for the overlay and for debugging. */
  via: 'letter' | 'text' | 'none';
}

function norm(s: string): string {
  return collapse(
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[“”"'‘’`*_]/g, '')
      .replace(/[^\p{L}\p{N}%.+\-−=/<>^ ]+/gu, ' '),
  );
}

function lines(response: string): string[] {
  return response
    .replace(/\*\*?|__/g, '') // markdown bold/italics
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Letters a single line names, e.g. "B) Paris", "Answer: (C)", "A, C and D". */
function lettersInLine(line: string, push: (ch: string) => void): boolean {
  const trimmed = line.replace(/^\W*(the\s+)?(correct\s+)?(answers?|options?|choices?)\s*(is|are)?\s*[:\-]?\s*/i, '');
  const before = new Set<string>();
  const add = (ch: string) => (before.add(ch), push(ch));

  // "B" or "(B)" alone
  let m = /^\(?([A-P])\)?[.!]?$/.exec(trimmed);
  if (m) return add(m[1]), true;

  // "B) Paris", "(B) Paris", "B. Paris", "B: Paris", "B - Paris", "b) Paris"
  m = /^(?:\(([A-Pa-p])\)|([A-P])\s*[.:\-–]\s|([A-Pa-p])\s*\))/.exec(trimmed);
  if (m) {
    add(m[1] ?? m[2] ?? m[3]);
    // "A) x, C) y": more labelled letters in the same line
    for (const more of trimmed.slice(m[0].length).matchAll(/(?:^|[,;&]|\band\b)\s*\(?([A-P])\s*[).:]/g)) add(more[1]);
    return true;
  }

  // "A, C and D" / "B & D"
  m = /^([A-P])((?:\s*(?:,|&|and)\s*\(?[A-P]\)?)+)\.?$/.exec(trimmed);
  if (m) {
    add(m[1]);
    for (const more of m[2].matchAll(/([A-P])/g)) add(more[1]);
    return true;
  }

  // "Options A and C are correct"
  m = /\b[Oo]ptions\s+\(?([A-P])\)?((?:\s*(?:,|&|and)\s*\(?[A-P]\)?(?![a-z]))+)/.exec(line);
  if (m) {
    add(m[1]);
    for (const more of m[2].matchAll(/([A-P])/g)) add(more[1]);
    return true;
  }

  // "Option B", "answer is (C)", "Answer: D", "Paris (option B)"
  for (const mm of line.matchAll(/\b(?:option|answer|choice)\s*(?:is\s*)?[:\-]?\s*\(?([A-P])\)?(?![a-z])/gi)) add(mm[1]);
  return before.size > 0;
}

function findLetters(all: string[], count: number, multi: boolean): number[] {
  const valid = LETTERS.slice(0, count);
  const found: number[] = [];
  const push = (ch: string) => {
    const i = valid.indexOf(ch.toUpperCase());
    if (i >= 0 && !found.includes(i)) found.push(i);
  };
  if (!all.length) return found;
  lettersInLine(all[0], push);
  // multi-select answers are sometimes one per line: "A) 2\nC) 7"
  if (multi && found.length) {
    for (const line of all.slice(1, 8)) {
      if (!/^\(?[A-P]\s*[).:]/.test(line)) break;
      lettersInLine(line, push);
    }
  }
  return found;
}

function findByText(text: string, options: string[]): number[] {
  const t = ' ' + norm(text) + ' ';
  let best = -1;
  let bestPos = Infinity;
  let bestLen = 0;
  options.forEach((opt, i) => {
    const o = norm(opt);
    if (!o) return;
    // whole-word occurrence
    const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}\\p{N}])`, 'u');
    const m = re.exec(t);
    if (!m) return;
    const pos = m.index;
    // earliest wins; on the same spot the longer option wins ("Paris" vs "Paris, Texas")
    if (pos < bestPos || (pos === bestPos && o.length > bestLen)) {
      best = i;
      bestPos = pos;
      bestLen = o.length;
    }
  });
  return best >= 0 ? [best] : [];
}

export function matchAnswer(response: string, options: string[], multi = false): MatchResult {
  const all = lines(response);
  const head = all[0] ?? '';
  if (!head) return { indices: [], via: 'none' };

  const letters = findLetters(all, options.length, multi);
  if (letters.length) return { indices: multi ? letters : letters.slice(0, 1), via: 'letter' };

  const byHead = findByText(head, options);
  if (byHead.length) return { indices: byHead, via: 'text' };

  const byBody = findByText(all.join('\n').slice(0, 600), options);
  if (byBody.length) return { indices: byBody, via: 'text' };

  return { indices: [], via: 'none' };
}
