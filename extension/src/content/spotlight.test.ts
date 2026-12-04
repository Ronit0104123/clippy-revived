// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSpotlight, findQuote } from './spotlight';

const rect = (x: number, y: number, w: number, h: number) =>
  ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y }) as DOMRect;
let root: HTMLElement;
let s: ReturnType<typeof createSpotlight>;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <p>Pick a <b>contiguous</b>
       subarray   with at least one number.</p>
    <div class="monaco-editor"><div class="view-lines"></div></div>`;
  const editor = document.querySelector<HTMLElement>('.monaco-editor')!;
  editor.getBoundingClientRect = () => rect(400, 100, 500, 200);
  document.querySelector('.view-lines')!.append(
    ...['def f(n):', '    contiguous subarray here', '    return n'].map((text, i) => {
      const d = document.createElement('div');
      d.className = 'view-line';
      d.style.top = `${i * 20}px`;
      d.textContent = text;
      d.getBoundingClientRect = () => rect(440, 100 + i * 20, 900, 20);
      return d;
    }),
  );
  Range.prototype.getClientRects = () => [rect(10, 60, 120, 18)] as unknown as DOMRectList;
  root = document.createElement('div');
  root.setAttribute('data-clippy', '');
  document.body.append(root);
  s = createSpotlight(root);
});
afterEach(() => {
  s.hide();
  vi.useRealTimers();
});
const boxes = (cls: string) => [...root.querySelectorAll<HTMLElement>(`.spot.${cls}`)];
const lines = () => document.querySelectorAll<HTMLElement>('.view-line');

describe('finding the sentence', () => {
  it('matches across tags and line breaks, whatever the case or spacing', () => {
    expect(findQuote(document, 'CONTIGUOUS subarray with')?.toString().replace(/\s+/g, ' ')).toBe(
      'contiguous subarray with',
    );
  });

  it('only looks in the problem statement when the page has one', () => {
    const own = document.createElement('div');
    own.setAttribute('data-track-load', 'description_content');
    own.textContent = 'Return the number of subarrays.';
    document.body.prepend(own);
    expect(findQuote(document, 'contiguous subarray with')).toBeNull();
    expect(findQuote(document, 'number of subarrays')?.toString()).toBe('number of subarrays');
    own.remove();
  });

  it('never matches inside the editor, and refuses tiny or missing text', () => {
    expect(findQuote(document, 'contiguous subarray here')).toBeNull();
    expect(findQuote(document, 'a')).toBeNull();
    expect(findQuote(document, 'words that are not on the page')).toBeNull();
  });
});

describe('spotlight', () => {
  it('covers the right line, kept inside the editor', () => {
    s.show({ line: 2 });
    const [b] = boxes('line');
    expect([b?.style.top, b?.style.left, b?.style.width]).toEqual(['120px', '440px', '446px']);
    expect(root.textContent).toBe('Look here');
  });

  it('keeps the same box while nothing moves, so it does not flicker', () => {
    s.show({ line: 2 });
    const [first] = boxes('line');
    vi.advanceTimersByTime(3000);
    expect(boxes('line')[0]).toBe(first);
    lines()[1]!.getBoundingClientRect = () => rect(440, 160, 900, 20);
    vi.advanceTimersByTime(300);
    expect(boxes('line')[0]?.style.top).toBe('160px');
  });

  it('covers the sentence', () => {
    s.show({ quote: 'contiguous subarray' });
    expect(boxes('quote')).toHaveLength(1);
    expect(root.textContent).toBe('Read this again');
  });

  it('stops pointing once they edit that line, and not for other lines', () => {
    s.show({ line: 2 });
    lines()[2]!.textContent = '    return n + 1';
    vi.advanceTimersByTime(300);
    expect(boxes('line')).toHaveLength(1);
    lines()[1]!.textContent = '    fixed';
    vi.advanceTimersByTime(300);
    expect(boxes('line')).toHaveLength(0);
  });

  it('is hidden while the line is scrolled out of the editor, and comes back', () => {
    s.show({ line: 2 });
    const home = lines()[1]!.getBoundingClientRect;
    lines()[1]!.getBoundingClientRect = () => rect(440, 20, 900, 20);
    vi.advanceTimersByTime(300);
    expect(boxes('line')).toHaveLength(0);
    lines()[1]!.getBoundingClientRect = home;
    vi.advanceTimersByTime(300);
    expect(boxes('line')).toHaveLength(1);
  });

  it('draws nothing for a line or sentence that is not there, and cleans up', () => {
    s.show({ line: 99, quote: 'not on this page at all' });
    expect(root.querySelector('.spot')).toBeNull();
    s.show({ line: 1 });
    s.show(null);
    expect(root.querySelector('.spot')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('marks a page element with its label, and drops it once the element is gone', () => {
    const ok = document.createElement('span');
    ok.textContent = 'Accepted';
    ok.getBoundingClientRect = () => rect(500, 320, 70, 20);
    document.body.append(ok);
    s.show({ mark: { el: ok, label: 'All tests passed' } });
    expect(boxes('mark')).toHaveLength(1);
    expect(boxes('mark')[0]!.style.left).toBe('494px');
    expect(root.querySelector('.spot-label')?.textContent).toBe('All tests passed');
    ok.remove();
    vi.advanceTimersByTime(300);
    expect(boxes('mark')).toHaveLength(0);
  });

  it('leaves the page itself alone', () => {
    const before = document.querySelector('p')!.outerHTML;
    s.show({ line: 1, quote: 'contiguous subarray' });
    expect(document.querySelector('p')!.outerHTML).toBe(before);
  });
});
