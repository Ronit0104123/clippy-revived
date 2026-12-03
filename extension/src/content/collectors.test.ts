// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDetector } from '../core/detector';
import type { Signal } from '../core/signals';
import { startCollectors, type Collectors } from './collectors';

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
let c: Collectors | null = null;
let seen: Signal[] = [];

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  seen = [];
  document.body.innerHTML = `
    <div class="monaco-editor" data-mode-id="python"><div class="view-lines"></div></div>
    <button data-e2e-locator="console-run-button">Run</button><button>Submit</button>
    <div id="out"></div>`;
  c = startCollectors('coding', (s) => seen.push(s));
});
afterEach(() => {
  c?.stop();
  vi.useRealTimers();
});

const setCode = (...code: string[]) => {
  const view = document.querySelector('.view-lines')!;
  view.replaceChildren(
    ...code.map((text, i) => {
      const d = document.createElement('div');
      d.className = 'view-line';
      d.style.top = `${i * 20}px`;
      d.textContent = text;
      return d;
    }),
  );
};
const result = async (text: string) => {
  vi.advanceTimersByTime(2000);
  const d = document.createElement('div');
  d.textContent = text;
  document.getElementById('out')!.append(d);
  await flush();
};
const press = (i: number) => document.querySelectorAll('button')[i]!.click();

describe('collectors: coding', () => {
  it('random typing in the LeetCode editor leads to a prompt within 15 s', () => {
    const d = createDetector('coding');
    setCode(
      'class Solution:',
      '    def maxProduct(self, nums: list[int]) -> int:',
      '        xzxazxXXxXcvevvdvvwv',
    );
    let at: number | null = null;
    for (let s = 1; s <= 15 && at === null; s++) {
      vi.advanceTimersByTime(1000);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
      c!.tick(Date.now());
      for (const sig of seen.splice(0)) d.push(sig, Date.now());
      d.push({ kind: 'timeOnTask', ms: s * 1000, budgetMs: 35 * 60_000 }, Date.now());
      if (d.shouldPrompt(Date.now())) at = s;
    }
    expect(at).not.toBeNull();
  });

  it('Accepted after Run is progress, after Submit it is solved', async () => {
    press(0);
    await result('Accepted');
    expect(seen.at(-1)).toEqual({ kind: 'progress', submitted: false });
    press(1);
    await result('Accepted');
    expect(seen.at(-1)).toEqual({ kind: 'progress', submitted: true });
  });

  it('knows the submit shortcut', async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
    await result('Accepted');
    expect(seen.at(-1)).toEqual({ kind: 'progress', submitted: true });
  });
});
