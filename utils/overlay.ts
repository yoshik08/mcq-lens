import type { Anchor } from './extract';
import { LETTERS } from './text';

export interface OverlayItem {
  key: string;
  question: string;
  options: string[];
  optionEls: Anchor[];
  state: 'pending' | 'done' | 'error';
  indices?: number[];
  error?: string;
}

export interface OverlayStyle {
  color: string;
  opacity: number;
}

const MAX_Z = '2147483647';

/**
 * A fixed, click-through layer in a closed Shadow DOM. Page CSS can't reach it,
 * and it never takes pointer events, so the page behaves exactly as before.
 * It sits in the browser's top layer (popover) when possible, above dialogs too.
 */
export class Overlay {
  private host: HTMLElement;
  private root: ShadowRoot;
  private boxes: HTMLElement;
  private panel: HTMLElement;
  private items: OverlayItem[] = [];
  private status = '';
  private raf = 0;
  private alive = true;
  private guard: MutationObserver;

  constructor(private style: OverlayStyle) {
    this.host = document.createElement('mcq-lens-overlay');
    this.host.setAttribute('data-mcq-lens-ignore', '');
    this.host.setAttribute('aria-hidden', 'true');
    this.host.style.cssText = [
      'all:initial',
      'position:fixed',
      'inset:0',
      'width:100vw',
      'height:100vh',
      'max-width:none',
      'max-height:none',
      'margin:0',
      'padding:0',
      'border:0',
      'background:transparent',
      'overflow:visible',
      'pointer-events:none',
      'display:block',
      `z-index:${MAX_Z}`,
      'contain:layout style',
    ]
      // !important inline beats any page rule aimed at this element
      .map((d) => `${d} !important`)
      .join(';');
    this.root = this.host.attachShadow({ mode: 'closed' });
    this.root.innerHTML = `
      <style>
        :host { all: initial; }
        * { box-sizing: border-box; }
        .boxes, .panel { pointer-events: none; }
        .box {
          position: fixed; border-radius: 8px;
          border: 2px solid var(--c);
          background: color-mix(in srgb, var(--c) 16%, transparent);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--c) 25%, transparent);
        }
        .tag {
          /* beside the box, so it never sits on a neighbouring option's text */
          position: absolute; top: 50%; right: -28px; transform: translateY(-50%);
          min-width: 20px; height: 20px; padding: 0 5px; border-radius: 10px;
          background: var(--c); color: #000;
          font: 700 12px/20px system-ui, -apple-system, "Segoe UI", sans-serif; text-align: center;
        }
        .tag.in { right: 6px; } /* no room beside it: tuck it inside the box */
        .panel {
          position: fixed; right: 12px; bottom: 12px; max-width: min(340px, 45vw);
          transition: opacity .15s;
          max-height: 40vh; overflow: hidden;
          background: rgba(0,0,0,.86); color: #f5f5f5;
          border: 1px solid rgba(255,255,255,.12); border-radius: 12px;
          padding: 8px 10px;
          font: 12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
          box-shadow: 0 6px 24px rgba(0,0,0,.35);
        }
        .panel:empty { display: none; }
        .head { display: flex; gap: 6px; align-items: center; font-weight: 600; margin-bottom: 4px; }
        .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--c); }
        .row { display: flex; gap: 6px; padding: 2px 0; white-space: nowrap; }
        .q { flex: 1; overflow: hidden; text-overflow: ellipsis; color: #a3a3a3; }
        .a { font-weight: 700; color: var(--c); max-width: 55%; overflow: hidden; text-overflow: ellipsis; }
        .a.err { color: #f87171; font-weight: 500; }
        .a.wait { color: #a3a3a3; font-weight: 500; }
        .status { color: #fbbf24; margin-top: 4px; white-space: normal; }
      </style>
      <div class="boxes"></div>
      <div class="panel"></div>`;
    this.boxes = this.root.querySelector('.boxes')!;
    this.panel = this.root.querySelector('.panel')!;
    this.applyStyle();

    const supportsPopover = typeof (this.host as HTMLElement & { showPopover?: unknown }).showPopover === 'function';
    if (supportsPopover) this.host.setAttribute('popover', 'manual');
    document.documentElement.appendChild(this.host);
    this.raise();

    // some pages remove anything foreign attached to <html>; put it straight back
    this.guard = new MutationObserver(() => {
      if (!this.host.isConnected) this.raise();
    });
    this.guard.observe(document.documentElement, { childList: true });

    addEventListener('scroll', this.schedule, { capture: true, passive: true });
    addEventListener('resize', this.schedule, { passive: true });
    document.addEventListener('fullscreenchange', this.raise);
  }

  setStyle(style: OverlayStyle) {
    this.style = style;
    this.applyStyle();
  }

  private applyStyle() {
    this.host.style.setProperty('opacity', String(this.style.opacity), 'important');
    this.host.style.setProperty('--c', this.style.color);
  }

  /** Re-enter the top layer so newly opened dialogs/fullscreen don't cover us. */
  raise = () => {
    if (!this.alive) return;
    if (!this.host.isConnected) document.documentElement.appendChild(this.host);
    const h = this.host as HTMLElement & { showPopover?: () => void; hidePopover?: () => void };
    if (!h.showPopover) return;
    try {
      if (h.matches(':popover-open')) h.hidePopover!();
      h.showPopover();
    } catch {
      /* not in the document or popover unsupported; z-index still applies */
    }
  };

  /** Raise again only when something else is in the top layer. */
  ensureOnTop() {
    if (!this.host.isConnected) return this.raise();
    try {
      const other = document.querySelector(':modal, :popover-open:not(mcq-lens-overlay)') || document.fullscreenElement;
      if (other) this.raise();
    } catch {
      /* :modal unsupported */
    }
  }

  update(items: OverlayItem[], status = '') {
    this.items = items;
    this.status = status;
    this.ensureOnTop();
    this.renderPanel();
    this.renderBoxes();
  }

  private schedule = () => {
    if (this.raf || !this.items.some((i) => i.state === 'done')) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.renderBoxes();
    });
  };

  private renderBoxes() {
    const frag = document.createDocumentFragment();
    const vw = innerWidth;
    const vh = innerHeight;
    for (const item of this.items) {
      if (item.state !== 'done' || !item.indices) continue;
      for (const i of item.indices) {
        const a = item.optionEls[i];
        if (!a) continue;
        const node = a instanceof Range ? a.startContainer : a;
        if (!node.isConnected || (a instanceof Range && a.collapsed)) continue;
        const r = a.getBoundingClientRect();
        if (r.width === 0 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
        const box = document.createElement('div');
        box.className = 'box';
        box.style.cssText = `left:${r.left - 4}px;top:${r.top - 3}px;width:${r.width + 8}px;height:${r.height + 6}px`;
        const tag = document.createElement('span');
        tag.className = r.right + 34 > vw ? 'tag in' : 'tag';
        tag.textContent = LETTERS[i] ?? '✓';
        box.appendChild(tag);
        frag.appendChild(box);
      }
    }
    this.boxes.replaceChildren(frag);
    this.placePanel();
  }

  /** Put the panel in the first screen corner where it covers no option at all. */
  private placePanel() {
    const pr = this.panel.getBoundingClientRect();
    if (!pr.width) return;
    const vw = innerWidth;
    const vh = innerHeight;
    const M = 12;
    const rects: DOMRect[] = [];
    for (const item of this.items)
      for (const a of item.optionEls) {
        const node = a instanceof Range ? a.startContainer : a;
        if (!node.isConnected) continue;
        const r = a.getBoundingClientRect();
        if (r.width && r.bottom > 0 && r.top < vh) rects.push(r);
      }
    const corners = [
      { x: vw - M - pr.width, y: vh - M - pr.height, css: { right: `${M}px`, bottom: `${M}px`, left: 'auto', top: 'auto' } },
      { x: vw - M - pr.width, y: M, css: { right: `${M}px`, top: `${M}px`, left: 'auto', bottom: 'auto' } },
      { x: M, y: vh - M - pr.height, css: { left: `${M}px`, bottom: `${M}px`, right: 'auto', top: 'auto' } },
      { x: M, y: M, css: { left: `${M}px`, top: `${M}px`, right: 'auto', bottom: 'auto' } },
    ];
    const overlap = (c: (typeof corners)[number]) =>
      rects.reduce((sum, r) => {
        const w = Math.min(c.x + pr.width, r.right) - Math.max(c.x, r.left);
        const h = Math.min(c.y + pr.height, r.bottom) - Math.max(c.y, r.top);
        return sum + (w > 0 && h > 0 ? w * h : 0);
      }, 0);
    let best = corners[0];
    let bestArea = Infinity;
    for (const c of corners) {
      const a = overlap(c);
      if (a < bestArea) [best, bestArea] = [c, a];
      if (a === 0) break;
    }
    Object.assign(this.panel.style, best.css);
    // nowhere free: fade it so the options underneath stay readable
    // (a sliver of overlap with an option's padding doesn't count)
    this.panel.style.opacity = bestArea > 0.08 * pr.width * pr.height ? '0.35' : '1';
  }

  private renderPanel() {
    if (!this.items.length && !this.status) {
      this.panel.replaceChildren();
      return;
    }
    const frag = document.createDocumentFragment();
    const head = document.createElement('div');
    head.className = 'head';
    head.innerHTML = '<span class="dot"></span><span>MCQ Lens</span>';
    frag.appendChild(head);
    this.items.slice(0, 8).forEach((item, n) => {
      const row = document.createElement('div');
      row.className = 'row';
      const q = document.createElement('span');
      q.className = 'q';
      // keep the page's own numbering ("3.", "Q2", "Question 1:") instead of adding ours
      q.textContent = /^\s*(q(uestion)?\s*)?\d+\s*[.):]?/i.test(item.question)
        ? item.question.replace(/^(\s*(?:q(?:uestion)?\s*)?\d+[.):])(?=\S)/i, '$1 ') // "1.Which" -> "1. Which"
        : `${n + 1}. ${item.question}`;
      const a = document.createElement('span');
      a.className = 'a';
      if (item.state === 'pending') {
        a.classList.add('wait');
        a.textContent = '…';
      } else if (item.state === 'error' || !item.indices?.length) {
        a.classList.add('err');
        a.textContent = item.error ?? 'no match';
      } else {
        a.textContent = item.indices.map((i) => `${LETTERS[i]}) ${item.options[i]}`).join(', ');
      }
      row.append(q, a);
      frag.appendChild(row);
    });
    if (this.status) {
      const s = document.createElement('div');
      s.className = 'status';
      s.textContent = this.status;
      frag.appendChild(s);
    }
    this.panel.replaceChildren(frag);
  }

  destroy() {
    this.alive = false;
    this.guard.disconnect();
    cancelAnimationFrame(this.raf);
    removeEventListener('scroll', this.schedule, { capture: true });
    removeEventListener('resize', this.schedule);
    document.removeEventListener('fullscreenchange', this.raise);
    this.host.remove();
  }
}
