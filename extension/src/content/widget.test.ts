// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HintResponse } from '../shared/messages';
import { createWidget, type HintCall, type WidgetHandlers } from './widget';

const HINT: HintResponse = {
  questions: ['What does your loop compare?', 'Can a map help?'],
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
  const h: WidgetHandlers = {
    onFeedback,
    getPreview: () => ({
      text: 'Title: Two Sum\nCode:\nfor (...)',
      truncated: false,
      redactions: 1,
    }),
    request,
  };
  const w = createWidget(root, h);
  return { w, onFeedback, request };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const button = (name: string | RegExp) =>
  [...root.querySelectorAll('button')].find((b) =>
    typeof name === 'string' ? b.textContent === name : name.test(b.textContent ?? ''),
  )!;
const title = () => root.querySelector('h2')?.textContent;

describe('consent flow', () => {
  it('asks first, sends nothing until Yes + Send', async () => {
    const { w, request } = setup();
    w.showPrompt(['3 failed runs']);
    expect(title()).toBe('Looks tricky. Want help?');
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Yes, help me'); // not the close button
    expect(request).not.toHaveBeenCalled();

    button('Yes, help me').click();
    expect(title()).toBe('Review what will be sent');
    const preview = root.querySelector('[data-testid="preview"]')!;
    expect(preview.textContent).toContain('Two Sum');
    expect(preview.querySelector('pre.code')?.textContent).toBe('for (...)');
    expect(root.textContent).toContain('1 item removed');
    expect(request).not.toHaveBeenCalled();

    button('Send').click();
    await flush();
    expect(request).toHaveBeenCalledWith({
      mode: 'first',
      contextText: 'Title: Two Sum\nCode:\nfor (...)',
    });
    expect(title()).toBe("Here's a nudge");
  });

  it('renders model text as text only', async () => {
    const { w } = setup();
    w.showPrompt([]);
    button('Yes, help me').click();
    button('Send').click();
    await flush();
    expect(root.querySelector('img')).toBeNull();
    const steps = [...root.querySelectorAll('ol.steps li')].map((li) => li.textContent);
    // steps can be ticked off
    const box = root.querySelector<HTMLInputElement>('ol.steps input')!;
    box.click();
    expect(box.closest('li')?.classList.contains('done')).toBe(true);
    expect(steps).toEqual(HINT.steps);
    const chips = [...root.querySelectorAll('.chip')].map((c) => c.textContent);
    expect(chips).toEqual(HINT.questions);
  });

  it('No thanks records feedback and closes', () => {
    const { w, onFeedback } = setup();
    w.showPrompt([]);
    button('No thanks').click();
    expect(onFeedback).toHaveBeenCalledWith('no');
    expect(w.isOpen()).toBe(false);
  });

  it('Escape dismisses the prompt', () => {
    const { w, onFeedback } = setup();
    w.showPrompt([]);
    root
      .querySelector('.card')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onFeedback).toHaveBeenCalledWith('no');
    expect(w.isOpen()).toBe(false);
  });

  it('Cancel on the preview sends nothing', () => {
    const { w, request } = setup();
    w.showPrompt([]);
    button('Yes, help me').click();
    button('Cancel').click();
    expect(request).not.toHaveBeenCalled();
    expect(w.isOpen()).toBe(false);
  });

  it('answering a question sends a reply with the chosen question', async () => {
    const { w, request } = setup();
    w.showPrompt([]);
    button('Yes, help me').click();
    button('Send').click();
    await flush();
    button('Can a map help?').click();
    const ta = root.querySelector('textarea')!;
    ta.value = 'Yes, value to index';
    ta.dispatchEvent(new Event('input'));
    button('Send answer').click();
    await flush();
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mode: 'reply',
        reply: 'Q: Can a map help?\nA: Yes, value to index',
        previous: HINT,
      }),
    );
  });

  it('bigger hint includes the previous hint', async () => {
    const { w, request } = setup();
    w.showPrompt([]);
    button('Yes, help me').click();
    button('Send').click();
    await flush();
    button('Bigger hint').click();
    await flush();
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'bigger', previous: HINT }),
    );
  });

  it.each([
    ['rate_limited', 'Too many requests', true],
    ['network', "Couldn't reach the helper", true],
    ['not_configured', 'Helper is not connected', false],
  ])('error %s has its own state', async (code, heading, canRetry) => {
    const { w, request } = setup([{ ok: false, error: code }]);
    w.showPrompt([]);
    button('Yes, help me').click();
    button('Send').click();
    await flush();
    expect(title()).toBe(heading);
    expect(root.querySelector('[role="alertdialog"]')).not.toBeNull();
    const retry = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Try again');
    expect(Boolean(retry)).toBe(canRetry);
    if (retry) {
      retry.click();
      await flush();
      expect(request).toHaveBeenCalledTimes(2);
      expect(title()).toBe("Here's a nudge");
    }
  });
});

describe('minimize', () => {
  it('collapses to a pill and restores', () => {
    const { w } = setup();
    w.showPrompt([]);
    root.querySelector<HTMLButtonElement>('[aria-label="Minimize"]')!.click();
    expect(root.querySelector<HTMLElement>('.card')!.hidden).toBe(true);
    const pill = root.querySelector<HTMLButtonElement>('.mini')!;
    expect(pill.hidden).toBe(false);
    pill.click();
    expect(root.querySelector<HTMLElement>('.card')!.hidden).toBe(false);
    expect(w.isOpen()).toBe(true);
  });
});
