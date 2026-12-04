// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HintResponse } from '../shared/messages';
import { passedTip } from '../core/tips';
import { createWidget, type HintCall, type WidgetHandlers } from './widget';

const HINT: HintResponse = {
  hint: 'Your inner loop rescans the array for every i; you only need to know if target - x was seen.',
  steps: ['Write the brute force first', '<img src=x onerror=alert(1)>', 'Store each value'],
};

let root: HTMLElement;
beforeEach(() => {
  document.body.replaceChildren();
  root = document.createElement('div');
  document.body.append(root);
});

function setup(results: HintCall[] = [{ ok: true, hint: HINT }]) {
  const onFeedback = vi.fn();
  const request = vi.fn(async () => results.shift() ?? { ok: true as const, hint: HINT });
  const allow = vi.fn(async () => true);
  const h: WidgetHandlers = {
    onFeedback,
    getPreview: () => ({
      text: 'Title: Two Sum',
      code: '1: for (...)',
      truncated: false,
      redactions: 1,
    }),
    request,
    allow,
  };
  const w = createWidget(root, h);
  return { w, onFeedback, request, allow };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const button = (name: string | RegExp) =>
  [...root.querySelectorAll('button')].find((b) =>
    typeof name === 'string' ? b.textContent === name : name.test(b.textContent ?? ''),
  )!;
const title = () => root.querySelector('h2')?.textContent;

const OFFER = { evidence: ['3 failed runs'], host: 'leetcode.com', sends: ['Your code'] };
const CTX = 'Title: Two Sum';
const CODE = '1: for (...)';

describe('first time on a site', () => {
  it('asks once, sends nothing until the user turns hints on', async () => {
    const { w, request, allow } = setup();
    w.offer(OFFER);
    expect(title()).toBe('Stuck? Clippy can jump in');
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Turn on and show hint');
    expect(root.textContent).toContain('Your code');
    const preview = root.querySelector('[data-testid="preview"]')!;
    expect(preview.querySelector('pre.code')?.textContent).toBe(CODE);
    expect(root.textContent).toContain('1 item removed');
    expect(request).not.toHaveBeenCalled();

    button('Turn on and show hint').click();
    await flush();
    expect(allow).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith({ level: 1, contextText: CTX, code: CODE });
    expect(title()).toBe("Here's what to look at");
  });

  it('does not send if the opt-in could not be saved', async () => {
    const { w, request, allow } = setup();
    allow.mockResolvedValueOnce(false);
    w.offer(OFFER);
    button('Turn on and show hint').click();
    await flush();
    expect(request).not.toHaveBeenCalled();
  });

  it('Not now records feedback and closes', () => {
    const { w, onFeedback, request } = setup();
    w.offer(OFFER);
    button('Not now').click();
    expect(onFeedback).toHaveBeenCalledWith('notNow');
    expect(request).not.toHaveBeenCalled();
    expect(w.isOpen()).toBe(false);
  });

  it('Escape dismisses the offer', () => {
    const { w, onFeedback } = setup();
    w.offer(OFFER);
    root
      .querySelector('.card')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onFeedback).toHaveBeenCalledWith('notNow');
    expect(w.isOpen()).toBe(false);
  });
});

describe('opted-in site', () => {
  it('fetches first, then shows the hint directly', async () => {
    const { w, request } = setup();
    const done = w.deliver(['22 min on an Easy']);
    expect(w.isOpen()).toBe(true); // in flight: don't trigger again
    expect(root.querySelector('.card')).toBeNull(); // no empty card while loading
    await done;
    expect(request).toHaveBeenCalledWith({ level: 1, contextText: CTX, code: CODE });
    expect(root.querySelector('[data-testid="hint"]')?.textContent).toBe(HINT.hint);
    expect(root.textContent).toContain('22 min on an Easy');
  });

  it('renders model text as text only', async () => {
    const { w } = setup();
    await w.deliver([]);
    expect(root.querySelector('img')).toBeNull();
    const steps = [...root.querySelectorAll('ol.steps li')].map((li) => li.textContent);
    expect(steps).toEqual(HINT.steps.slice(0, 2)); // a nudge stays short
    expect(root.querySelector('[data-testid="source"]')?.textContent).toBe('AI hint');
  });

  describe('code in a reply (code mode)', () => {
    const PAYLOAD = '<img src=x onerror=alert(1)>\nfor (const x of xs) { if (x < 2) {} }';
    const codeHint = { ...HINT, code: PAYLOAD };
    const copyButton = () => button('Copy');
    const note = () => root.querySelector('.copy-note')?.textContent;

    afterEach(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    });

    it('shows nothing extra when the reply has no code', async () => {
      const { w } = setup();
      await w.deliver([]);
      expect(root.querySelector('[data-testid="code"]')).toBeNull();
      expect(root.querySelector('pre')).toBeNull();
    });

    it('renders code as text in pre > code, never as HTML', async () => {
      const { w } = setup([{ ok: true, hint: codeHint }]);
      await w.deliver([]);
      const block = root.querySelector('[data-testid="code"]')!;
      const code = block.querySelector('pre > code')!;
      expect(code.textContent).toBe(PAYLOAD);
      expect(code.children).toHaveLength(0);
      expect(root.querySelector('img')).toBeNull();
      expect(block.querySelector('pre')?.getAttribute('aria-label')).toBe('Suggested code');
    });

    it('Copy puts exactly the code on the clipboard', async () => {
      const writeText = vi.fn(async () => {});
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      const { w } = setup([{ ok: true, hint: codeHint }]);
      await w.deliver([]);
      copyButton().click();
      await flush();
      expect(writeText).toHaveBeenCalledWith(PAYLOAD);
      expect(note()).toBe('Copied');
    });

    it('falls back to a hint to copy by hand when the clipboard is unavailable or refuses', async () => {
      const { w } = setup([{ ok: true, hint: codeHint }]);
      await w.deliver([]);
      copyButton().click(); // jsdom has no navigator.clipboard
      await flush();
      expect(note()).toContain('Ctrl+C');

      const writeText = vi.fn(async () => {
        throw new Error('NotAllowedError');
      });
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      copyButton().click();
      await flush();
      expect(writeText).toHaveBeenCalled();
      expect(note()).toContain('Ctrl+C');
      expect(title()).toBe("Here's what to look at"); // the card is still fine
    });
  });

  it('climbs the ladder and passes earlier hints along', async () => {
    const { w, request, onFeedback } = setup();
    await w.deliver([]);
    button('Show the approach').click();
    await flush();
    expect(onFeedback).toHaveBeenCalledWith('biggerHint');
    expect(request).toHaveBeenLastCalledWith({
      level: 2,
      contextText: CTX,
      code: CODE,
      previous: [HINT.hint],
    });
    expect(title()).toBe('Approach');
    button('Walk me through it').click();
    await flush();
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ level: 3 }));
    expect(title()).toBe('Walkthrough');
    expect(
      [...root.querySelectorAll('button')].some((b) => /Walk me/.test(b.textContent ?? '')),
    ).toBe(false);
  });

  it.each([
    ['Got it', 'helpful'],
    ['Not helpful', 'notHelpful'],
  ])('%s records %s and closes', async (label, action) => {
    const { w, onFeedback } = setup();
    await w.deliver([]);
    button(label).click();
    expect(onFeedback).toHaveBeenCalledWith(action);
    expect(w.isOpen()).toBe(false);
  });

  it.each([
    ['rate_limited', 'Too many requests', true],
    ['daily_limit', 'Out of hints for today', false],
    ['network', "Couldn't reach the helper", true],
    ['not_configured', 'Helper is not connected', false],
    ['no_consent', 'Hints are off for this site', false],
  ])('error %s has its own state', async (code, heading, canRetry) => {
    const { w, request } = setup([{ ok: false, error: code }]);
    await w.deliver([]);
    expect(title()).toBe(heading);
    expect(root.querySelector('[role="alertdialog"]')).not.toBeNull();
    const retry = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Try again');
    expect(Boolean(retry)).toBe(canRetry);
    if (retry) {
      retry.click();
      await flush();
      expect(request).toHaveBeenCalledTimes(2);
      expect(title()).toBe("Here's what to look at");
    }
  });
});

describe('minimize', () => {
  it('collapses to a pill and restores', async () => {
    const { w } = setup();
    await w.deliver([]);
    root.querySelector<HTMLButtonElement>('[aria-label="Minimize"]')!.click();
    expect(root.querySelector<HTMLElement>('.card')!.hidden).toBe(true);
    const pill = root.querySelector<HTMLButtonElement>('.mini')!;
    expect(pill.hidden).toBe(false);
    pill.click();
    expect(root.querySelector<HTMLElement>('.card')!.hidden).toBe(false);
    expect(w.isOpen()).toBe(true);
  });
});

describe('side button', () => {
  const launcher = () => root.querySelector<HTMLButtonElement>('.launcher')!;

  it('is hidden until switched on, has a label, and asks for help when clicked', () => {
    const onAsk = vi.fn();
    const w = createWidget(root, {
      onAsk,
      onFeedback: vi.fn(),
      getPreview: () => ({ text: '', truncated: false, redactions: 0 }),
      request: vi.fn(),
      allow: vi.fn(),
    });
    expect(launcher().hidden).toBe(true);
    w.setLauncher(true);
    expect(launcher().hidden).toBe(false);
    expect(launcher().getAttribute('aria-label')).toBe('Ask Clippy');
    launcher().click();
    expect(onAsk).toHaveBeenCalledOnce();
    w.setLauncher(false);
    expect(launcher().hidden).toBe(true);
  });

  it('steps aside while a card is open and comes back after', () => {
    const { w } = setup();
    w.setLauncher(true);
    w.offer(OFFER);
    expect(launcher().hidden).toBe(true);
    w.close();
    expect(launcher().hidden).toBe(false);
  });

  it('shows a loading card when the user asked, and stays quiet when it was automatic', async () => {
    const { w } = setup();
    const asked = w.deliver(['You asked'], true);
    expect(title()).toMatch(/Getting the nudge/);
    await asked;
    w.close();
    const auto = w.deliver(['stuck']);
    expect(root.querySelector('.card')).toBeNull();
    await auto;
  });
});

describe('asking first', () => {
  it('shows only the question, sends nothing, and takes no focus from the editor', () => {
    const { w, request, onFeedback } = setup();
    const editor = document.createElement('textarea');
    document.body.append(editor);
    editor.focus();
    const yes = vi.fn();
    w.ask(['a line in the code has a syntax error'], yes);
    expect(title()).toBe('Stuck? Want a hint?');
    expect(root.textContent).toContain('a line in the code has a syntax error');
    expect(root.querySelector('[data-testid="hint"]')).toBeNull();
    expect(document.activeElement).toBe(editor);
    expect([w.isOpen(), w.isAsking()]).toEqual([true, true]);
    expect(yes).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(onFeedback).not.toHaveBeenCalled();
    editor.remove();
  });

  it('goes on only after a yes', () => {
    const { w } = setup();
    const yes = vi.fn();
    w.ask([], yes);
    button('Yes, a small hint').click();
    expect(yes).toHaveBeenCalledOnce();
  });

  it.each([
    ['Not now', 'notNow'],
    ['Snooze', 'snooze'],
  ])('%s closes it without a hint', (label, action) => {
    const { w, onFeedback, request } = setup();
    const yes = vi.fn();
    w.ask([], yes);
    button(label).click();
    expect(onFeedback).toHaveBeenCalledWith(action);
    expect([w.isOpen(), w.isAsking()]).toEqual([false, false]);
    expect(yes).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('is no longer asking once a hint is up', async () => {
    const { w } = setup();
    w.ask([], () => undefined);
    await w.deliver([], true);
    expect(w.isAsking()).toBe(false);
  });
});

describe('lighting up the page', () => {
  const make = (hint: object) => {
    const spot = vi.fn();
    const w = createWidget(root, {
      spot,
      onFeedback: vi.fn(),
      getPreview: () => ({ text: CTX, code: CODE, truncated: false, redactions: 0 }),
      request: async () => ({ ok: true as const, hint: { ...HINT, ...hint } }),
      allow: async () => true,
    });
    return { w, spot };
  };

  it('happens only after a hint is shown, and clears when it closes', async () => {
    const { w, spot } = make({ line: 4, quote: 'each element once' });
    w.ask(['3 failed runs'], () => undefined);
    expect(spot.mock.calls.flat().filter(Boolean)).toEqual([]);
    await w.deliver([], true);
    expect(spot).toHaveBeenLastCalledWith({ line: 4, quote: 'each element once' });
    button('Got it').click();
    expect(spot).toHaveBeenLastCalledWith(null);
  });

  it('falls back to the line the hint names', async () => {
    const { w, spot } = make({ hint: 'Line 7: this never changes.' });
    await w.deliver([], true);
    expect(spot).toHaveBeenLastCalledWith({ line: 7 });
  });
});

describe('side button timer', () => {
  it('shows minutes, fills toward the ask time, and explains itself on hover', () => {
    const { w } = setup();
    w.setLauncher(true);
    w.setTimer({ spentMs: 5 * 60_000 + 30_000, askAtMs: 15 * 60_000, exact: true });
    const b = root.querySelector<HTMLButtonElement>('.launcher')!;
    expect(b.classList.contains('timed')).toBe(true);
    expect(b.querySelector('.time')!.textContent).toBe('5m');
    expect(b.querySelector<HTMLElement>('.fill')!.style.getPropertyValue('--p')).toBe('0.367');
    expect(b.title).toBe('Ask Clippy. 5 of 15 min on this problem. Clippy asks at 15 min.');
    w.setTimer({ spentMs: 40 * 60_000, askAtMs: 22.5 * 60_000, exact: false });
    expect(b.querySelector<HTMLElement>('.fill')!.style.getPropertyValue('--p')).toBe('1.000');
    expect(b.title).toMatch(/asks by 23 min/);
    w.setTimer(null);
    expect(b.classList.contains('timed')).toBe(false);
    expect(b.getAttribute('aria-label')).toBe('Ask Clippy');
  });
});

describe('ready-made tip', () => {
  const TIP = {
    hint: "Line 3 doesn't look like code yet.",
    steps: ['Work the example by hand.', 'Write it as a sentence.'],
    fix: 'Line 3 needs a ":" at the end.',
    next: { level: 1 as const, label: 'Get a hint' },
  };
  const make = (consent: WidgetHandlers['consent']) => {
    const request = vi.fn(async () => ({ ok: true as const, hint: HINT }));
    const allow = vi.fn(async () => true);
    const w = createWidget(root, {
      onFeedback: vi.fn(),
      consent,
      getPreview: () => ({ text: CTX, code: CODE, truncated: false, redactions: 0 }),
      request,
      allow,
    });
    return { w, request, allow };
  };

  it('shows at once and sends nothing', async () => {
    const { w, request } = make(() => null);
    w.tip(TIP, ["the code doesn't look like a solution yet"]);
    await flush();
    expect(root.textContent).toContain(TIP.hint);
    expect(root.textContent).not.toContain(TIP.fix);
    expect(root.textContent).toContain('Nothing was sent');
    expect(request).not.toHaveBeenCalled();
  });

  it('passed code: its own title, marks the result, and asks the AI only on click', async () => {
    const spot = vi.fn();
    const request = vi.fn(async () => ({ ok: true as const, hint: HINT }));
    const w = createWidget(root, {
      spot,
      onFeedback: vi.fn(),
      consent: () => null,
      getPreview: () => ({ text: CTX, code: CODE, truncated: false, redactions: 0 }),
      request,
      allow: async () => true,
    });
    const ok = document.createElement('span');
    w.tip(passedTip({ passed: 93, total: 93 }), [], {
      mark: { el: ok, label: 'All tests passed' },
    });
    await flush();
    expect(title()).toBe('Your code passed');
    expect(root.textContent).toContain('Nothing was sent');
    expect(spot).toHaveBeenLastCalledWith({ mark: { el: ok, label: 'All tests passed' } });
    expect(request).not.toHaveBeenCalled();
    button('Ask the AI anyway').click();
    await flush();
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ level: 1 }));
  });

  it('shows the fix only on click, then offers a real hint', async () => {
    const { w, request } = make(() => null);
    w.tip(TIP, []);
    button('Show the fix').click();
    expect(root.querySelector('[data-testid="hint"]')?.textContent).toBe(TIP.fix);
    expect(button('Show the fix')).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
    button('Get a hint').click();
    await flush();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ level: 1, previous: [TIP.hint, TIP.fix] }),
    );
  });

  it('asks for a real hint only on click, at the tip level, without repeating the tip', async () => {
    const { w, request } = make(() => null);
    w.tip(TIP, []);
    button('Get a hint').click();
    await flush();
    expect(request).toHaveBeenCalledWith({
      level: 1,
      contextText: CTX,
      code: CODE,
      previous: [TIP.hint],
    });
  });

  it('on a new site, "more" asks for consent first and then goes to the same level', async () => {
    const { w, request, allow } = make(() => ({ host: 'leetcode.com', sends: ['Your code'] }));
    w.tip(TIP, []);
    button('Get a hint').click();
    await flush();
    expect(title()).toBe('Stuck? Clippy can jump in');
    expect(request).not.toHaveBeenCalled();
    button('Turn on and show hint').click();
    await flush();
    expect(allow).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ level: 1, previous: [TIP.hint] }),
    );
  });
});
