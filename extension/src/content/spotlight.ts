import { EDITOR_SELECTOR, findLineElement, STATEMENT_SELECTOR } from '../core/extract';
import { el } from '../ui/dom';

// Lights up, on the page itself, what a hint is about: one line in the editor, one sentence in
// the problem, or one thing LeetCode shows (like its "Accepted" line). It only draws boxes in Clippy's own layer. It never changes the page, and clicks
// go straight through it.

export type Spot = { line?: number; quote?: string; mark?: { el: Element; label: string } };

export const SPOTLIGHT_CSS = `
.spot {
  position: fixed; z-index: 2147483645; pointer-events: none; border-radius: 4px;
  background: color-mix(in srgb, var(--accent) 22%, transparent);
  animation: spot-in 240ms ease;
}
.spot.line { box-shadow: inset 3px 0 0 var(--accent), 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); }
.spot.mark { box-shadow: 0 0 0 2px var(--accent); }
.spot.quote { border-bottom: 2px solid var(--accent); border-radius: 3px 3px 0 0; }
.spot-label {
  position: fixed; z-index: 2147483645; pointer-events: none; padding: 4px 9px; border-radius: 99px;
  background: var(--accent); color: var(--on-accent); font: 600 11.5px/1.3 var(--font); white-space: nowrap;
  animation: spot-in 240ms ease;
}
@keyframes spot-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .spot, .spot-label { animation: none; } }
`;

const REDRAW_MS = 250;
const MAX_TEXT = 60_000;
const MIN_QUOTE = 8;
const SKIP = `${EDITOR_SELECTOR}, [data-clippy], script, style, noscript, textarea, input, [contenteditable]`;

/**
 * Where this exact sentence is in the problem (spacing aside). On LeetCode only the statement
 * counts, so a quote never lands on the user's own code in another tab.
 */
export function findQuote(doc: Document, quote: string): Range | null {
  const want = quote.replace(/\s+/g, ' ').trim().toLowerCase();
  if (want.length < MIN_QUOTE) return null;
  const scope =
    doc.querySelector(STATEMENT_SELECTOR) ??
    (/(^|\.)leetcode\.com$/.test(location.hostname) ? null : doc.body);
  if (!scope) return null;
  const walker = doc.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  // One flat string, with the place each character came from.
  let flat = '';
  const from: Array<[Text, number]> = [];
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.parentElement?.closest(SKIP)) continue;
    for (let i = 0; i < n.data.length; i++) {
      const raw = n.data[i] ?? '';
      const c = /\s/.test(raw) ? ' ' : raw.toLowerCase();
      if (c === ' ' && flat.endsWith(' ')) continue;
      if (c.length !== 1) continue;
      flat += c;
      from.push([n, i]);
    }
    if (flat.length > MAX_TEXT) break;
  }
  const at = flat.indexOf(want);
  const first = from[at];
  const last = from[at + want.length - 1];
  if (at < 0 || !first || !last) return null;
  const range = doc.createRange();
  range.setStart(first[0], first[1]);
  range.setEnd(last[0], last[1] + 1);
  return range;
}

export function createSpotlight(root: ShadowRoot | HTMLElement) {
  const layer = el('div', { attrs: { 'aria-hidden': 'true', 'data-testid': 'spotlight' } });
  root.append(layer);
  let spot: Spot | null = null;
  let quote: Range | null = null;
  let lineText: string | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const box = (cls: string, r: { left: number; top: number; width: number; height: number }) => {
    const b = el('div', { class: cls });
    b.style.left = `${r.left}px`;
    b.style.top = `${r.top}px`;
    b.style.width = `${r.width}px`;
    b.style.height = `${r.height}px`;
    return b;
  };
  const label = (text: string, left: number, top: number) => {
    const l = el('span', { class: 'spot-label', text });
    l.style.left = `${left}px`;
    l.style.top = `${top}px`;
    return l;
  };

  function lineBoxes(): HTMLElement[] {
    const at = spot?.line ? findLineElement(document, spot.line) : null;
    const editor = at?.closest(EDITOR_SELECTOR)?.getBoundingClientRect();
    if (!at || !editor) return [];
    // They are working on it: stop pointing.
    lineText ??= at.textContent;
    if (at.textContent !== lineText) {
      spot = { ...spot, line: undefined };
      return [];
    }
    const r = at.getBoundingClientRect();
    if (!r.height || r.top < editor.top - 1 || r.bottom > editor.bottom + 1) return [];
    const left = Math.max(r.left, editor.left);
    const width = editor.right - left - 14;
    return [
      box('spot line', { left, top: r.top, width, height: r.height }),
      label('Look here', left + width - 78, r.top + r.height / 2 - 11),
    ];
  }

  function quoteBoxes(): HTMLElement[] {
    if (!quote) return [];
    const rects = [...quote.getClientRects()].filter(
      (r) => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < window.innerHeight,
    );
    const first = rects[0];
    if (!first) return [];
    return [
      ...rects.slice(0, 12).map((r) => box('spot quote', r)),
      label('Read this again', first.left, Math.max(4, first.top - 26)),
    ];
  }

  function markBoxes(): HTMLElement[] {
    const mark = spot?.mark;
    if (!mark?.el.isConnected) return [];
    const r = mark.el.getBoundingClientRect();
    if (!r.height || r.bottom < 0 || r.top > window.innerHeight) return [];
    const pad = { x: 6, y: 3 };
    return [
      box('spot mark', {
        left: r.left - pad.x,
        top: r.top - pad.y,
        width: r.width + pad.x * 2,
        height: r.height + pad.y * 2,
      }),
      label(mark.label, r.right + pad.x + 8, r.top + r.height / 2 - 11),
    ];
  }

  // Rebuilding restarts the fade-in, so only do it when something really moved.
  let drawn = '';
  function draw() {
    const next = spot ? [...lineBoxes(), ...quoteBoxes(), ...markBoxes()] : [];
    const sig = next.map((n) => n.className + n.style.cssText).join('|');
    if (sig === drawn) return;
    drawn = sig;
    layer.replaceChildren(...next);
  }

  function hide() {
    spot = null;
    quote = null;
    lineText = null;
    clearInterval(timer);
    timer = undefined;
    window.removeEventListener('scroll', draw, true);
    window.removeEventListener('resize', draw);
    drawn = '';
    layer.replaceChildren();
  }

  function show(next: Spot | null) {
    hide();
    if (!next || (!next.line && !next.quote && !next.mark)) return;
    spot = next;
    quote = next.quote ? findQuote(document, next.quote) : null;
    // Bring the sentence into view, but never move the editor under someone's hands.
    const near = quote?.startContainer.parentElement;
    near?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    draw();
    timer = setInterval(draw, REDRAW_MS);
    window.addEventListener('scroll', draw, { capture: true, passive: true });
    window.addEventListener('resize', draw);
  }

  return { show, hide };
}
