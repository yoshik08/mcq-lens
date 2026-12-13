import { collapse, mcqKey, stripOptionMarker } from './text';
import { redact } from './redact';

/** What gets highlighted for an option: an element, or a text range for bare "<input> text<br>" markup. */
export type Anchor = Element | Range;

export interface ExtractedMcq {
  key: string;
  question: string;
  options: string[];
  /** Thing to highlight for each option (same order as `options`). */
  optionEls: Anchor[];
  /** True for checkbox groups / multi-selects, where more than one option can be right. */
  multi: boolean;
}

export interface ExtractOptions {
  maxQuestions?: number;
  isVisible?: (el: Element) => boolean;
}

type Root = Document | ShadowRoot | Element;
type Visible = (el: Element) => boolean;

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'BUTTON']);
const CHOICE = 'input[type=radio], input[type=checkbox]';
const SENSITIVE_INPUTS = 'input[type=password], input[type=email], input[type=tel], input[autocomplete*="cc-"], input[autocomplete*="password"]';
const OPTION_MARKER = /^\s*(?:\(?[A-Ha-h]\)|[A-Ha-h][.:]|\(?[1-8]\))\s+\S/;
const BLOCK = /^(DIV|P|LI|BR|H[1-6]|TR|TD|TH|SECTION|LABEL|LEGEND|FIELDSET|UL|OL|TABLE|FORM|ARTICLE|HEADER|FOOTER)$/;
/** Page furniture that is never a question. */
const CHROME = 'nav, header, footer, [role=navigation], [role=banner], [role=contentinfo]';
const MIN_QUESTION = 8;
const MAX_QUESTION = 700;
const MAX_OPTION = 240;

/** LMS boilerplate that sits where the question would be (often screen-reader only). */
const GENERIC = [
  /\b(select|choose|pick|mark|check)\s+(one or more|all that apply|at least one( answer)?|one|an answer|the (correct|best|right) (answer|option|one))\s*[:.]?/gi,
  /\bgroup of answer choices\b/gi,
  /\banswer choices\b/gi,
  /\bquestion text\b/gi,
  /\brequired question\b/gi,
  /^\s*(options|answers?|choices)\s*:?\s*$/gi,
];

function cleanQuestion(t: string): string {
  let s = t;
  for (const re of GENERIC) s = s.replace(re, ' ');
  return collapse(s).replace(/\s*\*+$/, '').trim();
}

function defaultVisible(el: Element): boolean {
  const anyEl = el as HTMLElement & { checkVisibility?: (o?: object) => boolean };
  if (typeof anyEl.checkVisibility === 'function') {
    if (!anyEl.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  }
  return true; // environments without layout (unit tests)
}

/** Visible text of an element, skipping form controls, hidden nodes and anything in `exclude`. */
function textOf(root: Element, exclude: Set<Element> | Element[] = [], visible: Visible = defaultVisible): string {
  const ex = exclude instanceof Set ? exclude : new Set(exclude);
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push(node.nodeValue ?? '');
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (el !== root && SKIP_TAGS.has(tag)) return;
    if (el.getAttribute('aria-hidden') === 'true' || (el as HTMLElement).hidden) return;
    if ((el as HTMLElement).isContentEditable && el !== root) return;
    if (ex.has(el)) return;
    if (el !== root && !visible(el)) return;
    if (tag === 'IMG') {
      parts.push(' ' + (el.getAttribute('alt') ?? '') + ' ');
      return;
    }
    const block = BLOCK.test(tag);
    if (block) parts.push(' ');
    el.childNodes.forEach(walk);
    if (block) parts.push(' ');
  };
  walk(root);
  return collapse(parts.join(''));
}

function anchorEl(a: Anchor): Element {
  return a instanceof Element ? a : ((a.startContainer.nodeType === 1 ? a.startContainer : a.startContainer.parentElement) as Element);
}

function commonAncestor(els: Element[]): Element | null {
  if (!els.length) return null;
  let anc: Element | null = els[0].parentElement;
  while (anc && !els.every((e) => anc!.contains(e))) anc = anc.parentElement;
  return anc;
}

function rootOf(n: Node): Document | ShadowRoot {
  const r = n.getRootNode();
  return r instanceof ShadowRoot ? r : (n.ownerDocument ?? (r as Document));
}

// ---------------------------------------------------------------- options

/** The label/row/text that belongs to one radio or checkbox. */
function anchorForInput(input: HTMLInputElement, visible: Visible): Anchor {
  const root = rootOf(input);
  if (input.id) {
    const lab = root.querySelector(`label[for="${CSS.escape(input.id)}"]`);
    if (lab) return lab;
  }
  const wrapping = input.closest('label');
  if (wrapping) return wrapping;
  const labelled = input.getAttribute('aria-labelledby');
  if (labelled) {
    const el = (root as Document).getElementById?.(labelled.split(/\s+/)[0]) ?? root.querySelector(`#${CSS.escape(labelled.split(/\s+/)[0])}`);
    if (el) return el;
  }
  // climb while the wrapper holds only this choice: <div><input><span>x</span></div>, <tr><td><input></td><td>x</td></tr>
  let el: Element | null = input.parentElement;
  for (let up = 0; el && up < 3; up++, el = el.parentElement) {
    if (el.querySelectorAll(CHOICE).length !== 1) break;
    if (textOf(el, [], visible)) return el;
  }
  // bare markup: <input> text<br>: a range over the text up to the next input / <br> / block
  const doc = input.ownerDocument;
  const range = doc.createRange();
  range.setStartAfter(input);
  let end: Node = input;
  for (let n = input.nextSibling; n; n = n.nextSibling) {
    if (n.nodeType === 1) {
      const t = (n as Element).tagName.toUpperCase();
      if (t === 'BR' || t === 'INPUT' || BLOCK.test(t)) break;
    }
    end = n;
  }
  if (end === input) return input;
  range.setEndAfter(end);
  return range;
}

function anchorText(a: Anchor, visible: Visible): string {
  if (a instanceof Range) return stripOptionMarker(collapse(a.toString())).slice(0, MAX_OPTION);
  if (a instanceof HTMLInputElement) return collapse(a.getAttribute('aria-label') ?? '');
  return stripOptionMarker(textOf(a, [], visible)).slice(0, MAX_OPTION);
}

// ---------------------------------------------------------------- questions

/** Nearest text block above `el` in reading order that isn't page chrome or another question's options. */
function precedingText(el: Element, visible: Visible): string {
  let cur: Element | null = el;
  for (let up = 0; cur && up < 4; up++, cur = cur.parentElement) {
    let prev = cur.previousElementSibling;
    for (let hops = 0; prev && hops < 4; hops++, prev = prev.previousElementSibling) {
      if (prev.matches(CHROME) || prev.closest(CHROME)) return '';
      if (prev.matches(CHOICE) || prev.tagName === 'BR') continue;
      if (prev.querySelector(CHOICE)) return '';
      const t = cleanQuestion(textOf(prev, [], visible));
      if (t.length >= MIN_QUESTION) return t;
    }
  }
  return '';
}

/** aria-labelledby / aria-label / legend / text around the options / the block above them. */
function questionFor(anchors: Anchor[], inputs: Element[], groupEl: Element | null, visible: Visible): string {
  const els = anchors.map(anchorEl);
  const root = rootOf(els[0]);
  const labelledBy = groupEl?.getAttribute('aria-labelledby');
  if (labelledBy) {
    const t = cleanQuestion(
      labelledBy
        .split(/\s+/)
        .map((id) => root.querySelector(`#${CSS.escape(id)}`))
        .filter((e): e is Element => !!e)
        .map((e) => textOf(e, [], visible))
        .join(' '),
    );
    if (t.length >= MIN_QUESTION) return t;
  }
  const ariaLabel = cleanQuestion(groupEl?.getAttribute('aria-label') ?? '');
  if (ariaLabel.length >= MIN_QUESTION) return ariaLabel;

  const fieldset = els[0].closest('fieldset');
  if (fieldset && els.every((o) => fieldset.contains(o))) {
    const legend = fieldset.querySelector(':scope > legend');
    if (legend) {
      const t = cleanQuestion(textOf(legend, [], visible));
      if (t.length >= MIN_QUESTION) return t;
    }
  }

  // Text inside the smallest container of all options, minus the options.
  const mine = new Set<Element>([...els, ...inputs]);
  const exclude = new Set<Element>(els);
  let container = commonAncestor([...els, ...inputs]);
  for (let depth = 0; container && depth < 4; depth++) {
    if (container.matches(CHROME) || container === root.ownerDocument?.body || container.tagName === 'BODY') break;
    // another question's choices in here? then the container text isn't ours
    const foreign = [...container.querySelectorAll(CHOICE + ', [role=radio], [role=checkbox]')].some((c) => !mine.has(c) && ![...mine].some((m) => m.contains(c)));
    if (foreign) break;
    const own = cleanQuestion(textOf(container, exclude, visible));
    if (own.length >= MIN_QUESTION) return own;
    const before = precedingText(container, visible);
    if (before) return before;
    container = container.parentElement;
  }
  // Reading order: the block right before the first option.
  return precedingText(inputs[0] ?? els[0], visible);
}

function finish(question: string, options: string[], optionEls: Anchor[], multi: boolean): ExtractedMcq | null {
  const q = redact(cleanQuestion(question)).slice(0, MAX_QUESTION);
  const opts = options.map((o) => redact(o));
  if (q.length < MIN_QUESTION || opts.length < 2 || opts.some((o) => !o)) return null;
  if (new Set(opts.map((o) => o.toLowerCase())).size < opts.length) return null;
  return { key: mcqKey(q, opts), question: q, options: opts, optionEls, multi };
}

// ---------------------------------------------------------------- sources

/** Container that groups checkboxes / unnamed radios: closest ancestor holding ≥2 of them, within the form. */
function groupContainer(input: HTMLInputElement): Element | null {
  let el: Element | null = input.parentElement;
  for (let up = 0; el && up < 5; up++, el = el.parentElement) {
    if (el.querySelectorAll(`input[type=${input.type}]`).length >= 2) return el;
    if (el.matches('form, fieldset, [role=group], [role=radiogroup]')) return el;
  }
  return null;
}

function fromInputs(root: Root, claimed: Set<Element>, visible: Visible): ExtractedMcq[] {
  const out: ExtractedMcq[] = [];
  const inputs = [...root.querySelectorAll<HTMLInputElement>(CHOICE)].filter((i) => !i.closest('[data-mcq-lens-ignore]') && !claimed.has(i));
  const groups = new Map<unknown, HTMLInputElement[]>();
  const containerIds = new Map<Element | null, number>();
  for (const input of inputs) {
    let key: unknown;
    const sameName = input.name ? inputs.filter((i) => i.name === input.name && i.form === input.form && i.type === input.type).length : 0;
    if (input.type === 'radio' && input.name) key = `r|${input.name}|${input.form ? 'f' + [...input.ownerDocument.forms].indexOf(input.form) : rootOf(input) === input.ownerDocument ? 'd' : 's'}`;
    else if (sameName >= 2) key = `c|${input.name}`;
    else {
      const c = groupContainer(input);
      if (!containerIds.has(c)) containerIds.set(c, containerIds.size);
      key = `x|${input.type}|${containerIds.get(c)}`;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(input);
  }
  for (const run of groups.values()) {
    if (run.length < 2 || run.length > 12) continue;
    if (run[0].form?.querySelector(SENSITIVE_INPUTS)) continue;
    if (run[0].closest(CHROME) || run[0].closest('aside')) continue;
    const anchors = run.map((i) => anchorForInput(i, visible));
    if (!run.some(visible) && !anchors.some((a) => a instanceof Element && visible(a))) continue;
    const groupEl = run[0].closest('[role=radiogroup], [role=group], fieldset');
    const mcq = finish(
      questionFor(anchors, run, groupEl, visible),
      anchors.map((a) => anchorText(a, visible)),
      anchors,
      run[0].type === 'checkbox',
    );
    if (mcq) {
      run.forEach((e) => claimed.add(e));
      anchors.forEach((a) => a instanceof Element && claimed.add(a));
      out.push(mcq);
    }
  }
  return out;
}

function fromAria(root: Root, claimed: Set<Element>, visible: Visible): ExtractedMcq[] {
  const out: ExtractedMcq[] = [];
  for (const group of root.querySelectorAll('[role=radiogroup], [role=listbox], [role=group]')) {
    const items = [...group.querySelectorAll('[role=radio], [role=option], [role=checkbox], [role=menuitemradio]')].filter((e) => !(e instanceof HTMLInputElement));
    if (items.length < 2 || items.length > 12 || items.some((e) => claimed.has(e))) continue;
    if (group.closest(CHROME)) continue;
    // highlight the whole clickable label when the radio itself is just the circle
    const anchors: Element[] = items.map((e) => {
      const lab = e.closest('label');
      return lab && group.contains(lab) ? lab : e;
    });
    if (!anchors.some(visible)) continue;
    const mcq = finish(
      questionFor(anchors, items, group, visible),
      items.map((e, i) => collapse(e.getAttribute('aria-label') ?? '') || anchorText(anchors[i], visible)),
      anchors,
      group.getAttribute('aria-multiselectable') === 'true' || items[0].getAttribute('role') === 'checkbox',
    );
    if (mcq) {
      [...items, ...anchors].forEach((e) => claimed.add(e));
      out.push(mcq);
    }
  }
  return out;
}

/** "Choose...", "-- Select --", "Please pick one": whole-label prompts, not answers like "Selective breeding". */
const PLACEHOLDER = /^\s*(?:-{2,}.*|(?:-+\s*)?(?:choose|select|pick|please)\b(?:\s+(?:one|an?|the|your)\b.*)?\s*(?:\.{2,}|…|:)?\s*-*\s*)$/i;
const isPlaceholder = (o: HTMLOptionElement) =>
  o.value === '' || o.disabled || (o.index === 0 && PLACEHOLDER.test(o.text));

function fromSelects(root: Root, claimed: Set<Element>, visible: Visible): ExtractedMcq[] {
  const out: ExtractedMcq[] = [];
  for (const sel of root.querySelectorAll('select')) {
    if (claimed.has(sel) || !visible(sel) || sel.closest(CHROME) || sel.form?.querySelector(SENSITIVE_INPUTS)) continue;
    // drop "Choose..." / "-- select --" style placeholders and blanks
    const texts = [...sel.options]
      .filter((o) => !isPlaceholder(o))
      .map((o) => collapse(o.text))
      .filter(Boolean);
    if (texts.length < 2 || texts.length > 12) continue;
    const r = rootOf(sel);
    let question = '';
    if (sel.id) {
      const lab = r.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
      if (lab) question = cleanQuestion(textOf(lab, [], visible));
    }
    if (!question) question = cleanQuestion(sel.getAttribute('aria-label') ?? '');
    if (!question) {
      const lab = sel.closest('label');
      if (lab) question = cleanQuestion(textOf(lab, [], visible));
    }
    if (question.length < MIN_QUESTION) question = questionFor([sel], [sel], sel.closest('[role=group], fieldset'), visible);
    const mcq = finish(question, texts, texts.map(() => sel), sel.multiple);
    if (mcq) {
      claimed.add(sel);
      out.push(mcq);
    }
  }
  return out;
}

/**
 * Plain-text quizzes: sibling elements whose text starts with A) / B. / (c) …,
 * or a short list/button group right after a line that ends with "?" or ":".
 */
function fromTextLists(root: Root, claimed: Set<Element>, visible: Visible): ExtractedMcq[] {
  const out: ExtractedMcq[] = [];
  const seenParents = new Set<Element>();
  const candidates = root.querySelectorAll('li, p, div, span, label, button, a, [role=button], [role=option], td');
  for (const el of candidates) {
    const parent = el.parentElement;
    if (!parent || seenParents.has(parent)) continue;
    seenParents.add(parent);

    if (parent.childElementCount > 30 || parent.closest(CHROME)) continue;
    const kids = [...parent.children].filter((k) => !SKIP_TAGS.has(k.tagName.toUpperCase()) || k.tagName === 'BUTTON');
    // cheap length check first so huge containers never get walked
    const texts = kids.map((k) => ((k.textContent?.length ?? 0) > 1000 ? '' : textOf(k, [], visible)));
    const marked = kids.filter((_, i) => OPTION_MARKER.test(texts[i]) && texts[i].length <= MAX_OPTION + 6);

    let optionEls: Element[] = [];
    if (marked.length >= 2 && marked.length <= 10) {
      optionEls = marked;
    } else {
      // unmarked list of short answers right after a question line
      const isList = /^(UL|OL)$/.test(parent.tagName) || kids.every((k) => k.tagName === 'BUTTON' || k.getAttribute('role') === 'button' || k.getAttribute('role') === 'option');
      if (!isList || kids.length < 2 || kids.length > 8) continue;
      if (texts.some((t) => !t || t.length > 120)) continue;
      const prevText = precedingText(parent, visible);
      if (!/[?:]\s*$/.test(prevText)) continue;
      optionEls = kids;
    }
    if (optionEls.some((e) => claimed.has(e) || e.querySelector('input'))) continue;
    if (!optionEls.some(visible)) continue;

    // question: text in the parent that isn't an option, else the preceding block
    let question = cleanQuestion(textOf(parent, optionEls, visible));
    if (question.length < MIN_QUESTION) question = precedingText(parent, visible);
    const mcq = finish(question, optionEls.map((e) => anchorText(e, visible)), optionEls, false);
    if (mcq) {
      optionEls.forEach((e) => claimed.add(e));
      out.push(mcq);
    }
  }
  return out;
}

// ---------------------------------------------------------------- entry

/** The document plus every open shadow root in it (web-component quizzes). */
function allRoots(root: Document | Element): Root[] {
  const roots: Root[] = [root];
  const doc = root instanceof Document ? root : root.ownerDocument;
  const visit = (start: Node) => {
    const walker = doc.createTreeWalker(start, NodeFilter.SHOW_ELEMENT);
    for (let n = walker.nextNode() as Element | null; n; n = walker.nextNode() as Element | null) {
      if (n.shadowRoot) {
        roots.push(n.shadowRoot);
        visit(n.shadowRoot);
      }
    }
  };
  visit(root);
  return roots;
}

function anchorRect(a: Anchor): DOMRect | null {
  try {
    return typeof a.getBoundingClientRect === 'function' ? a.getBoundingClientRect() : null;
  } catch {
    return null;
  }
}

function distanceFromViewport(mcq: ExtractedMcq): number {
  const r = anchorRect(mcq.optionEls[0]);
  if (!r) return 0;
  const vh = anchorEl(mcq.optionEls[0]).ownerDocument.defaultView?.innerHeight ?? 800;
  if (r.bottom >= 0 && r.top <= vh) return 0;
  return r.top < 0 ? -r.bottom : r.top - vh;
}

export function extractMcqs(root: Document | Element, opts: ExtractOptions = {}): ExtractedMcq[] {
  const visible = opts.isVisible ?? defaultVisible;
  const claimed = new Set<Element>();
  const all: ExtractedMcq[] = [];
  for (const r of allRoots(root)) {
    all.push(...fromInputs(r, claimed, visible), ...fromAria(r, claimed, visible), ...fromSelects(r, claimed, visible), ...fromTextLists(r, claimed, visible));
  }
  // one entry per key, closest to the viewport first
  const unique = [...new Map(all.map((m) => [m.key, m])).values()];
  unique.sort((a, b) => distanceFromViewport(a) - distanceFromViewport(b));
  return unique.slice(0, opts.maxQuestions ?? 12);
}
