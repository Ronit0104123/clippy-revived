// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HintResponse } from '../shared/messages';
import { passedTip } from '../core/tips';
import {
  type ChatCall,
  type ChatReq,
  createWidget,
  type HintCall,
  type WidgetHandlers,
} from './widget';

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
  const chat = vi.fn<(req: ChatReq) => Promise<ChatCall>>(async () => ({
    ok: true,
    reply: 'Look at line 3.',
  }));
  const page: ReturnType<WidgetHandlers['getPreview']> = {
    text: 'Title: Two Sum',
    code: '1: for (...)',
    truncated: false,
    redactions: 1,
  };
  const h: WidgetHandlers = {
    onFeedback,
    getPreview: () => ({ ...page }),
    request,
    chat,
    allow,
  };
  const w = createWidget(root, h);
  return { w, onFeedback, request, allow, chat, page };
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

describe('chat', () => {
  const PAYLOAD = '<img src=x onerror=alert(1)>';
  const box = () => root.querySelector<HTMLTextAreaElement>('textarea')!;
  const msgs = () => [...root.querySelectorAll('.msgs .msg')];
  const bubbles = () => msgs().map((m) => m.querySelector('.bubble')?.textContent);
  const type = (text: string) => {
    box().value = text;
    box().dispatchEvent(new Event('input', { bubbles: true }));
  };
  const key = (k: string, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
    box().dispatchEvent(e);
    return e;
  };
  const send = async (text: string) => {
    type(text);
    button('Send').click();
    await flush();
  };
  const sendButton = () => button('Send') as HTMLButtonElement;

  it('shows a block of pseudocode as a code block, and the rest as prose', async () => {
    const { w, chat } = setup();
    chat.mockResolvedValueOnce({
      ok: true,
      reply: 'Here is the idea.\n```\nfor each element:\n  remember it\n```\nTry that.',
    });
    w.openChat();
    await send('I do not get it');
    const block = root.querySelector('.msg.assistant [data-testid="code"]')!;
    expect(block.querySelector('.label')?.textContent).toBe('Pseudocode');
    expect(block.querySelector('pre')?.textContent).toBe('for each element:\n  remember it');
    expect([...root.querySelectorAll('.msg.assistant .bubble')].map((b) => b.textContent)).toEqual([
      'Here is the idea.',
      'Try that.',
    ]);
    expect(root.textContent).not.toContain('```');
  });

  it('opens from the hint card with the box focused, and a hint to start', async () => {
    const { w } = setup();
    await w.deliver([]);
    button('Chat with Clippy').click();
    expect(title()).toBe('Chat with Clippy');
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(root.querySelector('.msgs')?.getAttribute('role')).toBe('log');
    expect(root.querySelector('.chat-empty')?.textContent).toContain('Ask me anything');
    expect(document.activeElement === box() || root.contains(box())).toBe(true);
    expect(box().getAttribute('maxlength')).toBe('1000');
    expect(w.isOpen()).toBe(true);
  });

  it('opens on its own too (from the popup), with no hint to go back to', () => {
    const { w } = setup();
    w.openChat();
    expect(title()).toBe('Chat with Clippy');
    expect(root.textContent).not.toContain('Back to hint');
  });

  it('sends the typed message with the latest page, then shows the reply', async () => {
    const { w, chat } = setup();
    w.openChat();
    await send('what is wrong with my loop?');
    expect(chat).toHaveBeenCalledOnce();
    expect(chat).toHaveBeenCalledWith({
      messages: [{ role: 'user', text: 'what is wrong with my loop?' }],
      contextText: CTX,
      code: CODE,
    });
    expect(bubbles()).toEqual(['what is wrong with my loop?', 'Look at line 3.']);
    expect(msgs().map((m) => m.className)).toEqual(['msg user', 'msg assistant']);
    expect(box().value).toBe('');
  });

  it('reads the page again for every message, so it always sees the latest code', async () => {
    const { w, chat, page } = setup();
    w.openChat();
    await send('first');
    page.code = '1: for (let i = 0; i <= n; i++)';
    page.language = 'javascript';
    page.runResult = 'Wrong Answer';
    await send('second');
    const [first, second] = chat.mock.calls.map((c) => c[0]);
    expect(first?.code).toBe(CODE);
    expect(second).toEqual({
      messages: [
        { role: 'user', text: 'first' },
        { role: 'assistant', text: 'Look at line 3.' },
        { role: 'user', text: 'second' },
      ],
      contextText: CTX,
      code: '1: for (let i = 0; i <= n; i++)',
      language: 'javascript',
      runResult: 'Wrong Answer',
    });
  });

  it('leaves out code and language when the editor is empty', async () => {
    const { w, chat, page } = setup();
    delete page.code;
    w.openChat();
    await send('where do I start?');
    expect(chat).toHaveBeenCalledWith({
      messages: [{ role: 'user', text: 'where do I start?' }],
      contextText: CTX,
    });
  });

  describe('rendering', () => {
    it('shows your own message and the reply as text, never as HTML', async () => {
      const { w, chat } = setup();
      chat.mockResolvedValueOnce({
        ok: true,
        reply: `${PAYLOAD} <b>bold</b> \n<script>x()</script>`,
      });
      w.openChat();
      await send(`${PAYLOAD} <u>mine</u>`);
      expect(root.querySelector('img, b, u, script')).toBeNull();
      const [mine, theirs] = msgs();
      expect(mine?.querySelector('.bubble')?.textContent).toBe(`${PAYLOAD} <u>mine</u>`);
      expect(theirs?.querySelector('.bubble')?.textContent).toBe(
        `${PAYLOAD} <b>bold</b> \n<script>x()</script>`,
      );
      expect(theirs?.querySelector('.bubble')?.children).toHaveLength(0);
    });

    it('renders replayed history as text too (reopen after going back to the hint)', async () => {
      const { w, chat } = setup();
      await w.deliver([]);
      chat.mockResolvedValueOnce({ ok: true, reply: PAYLOAD });
      button('Chat with Clippy').click();
      await send(PAYLOAD);
      button('Back to hint').click();
      button('Chat with Clippy').click();
      expect(bubbles()).toEqual([PAYLOAD, PAYLOAD]);
      expect(root.querySelector('img')).toBeNull();
    });

    it('puts code from a reply in pre > code, as text, with a Copy button', async () => {
      const code = `${PAYLOAD}\nfor (const x of xs) { if (x < 2) {} }`;
      const writeText = vi.fn(async () => {});
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      const { w, chat } = setup();
      chat.mockResolvedValueOnce({ ok: true, reply: 'Try this.', code });
      w.openChat();
      await send('show me the fix');
      const block = root.querySelector('[data-testid="code"]')!;
      expect(block.querySelector('pre > code')?.textContent).toBe(code);
      expect(block.querySelector('code')?.children).toHaveLength(0);
      expect(root.querySelector('img')).toBeNull();
      button('Copy').click();
      await flush();
      expect(writeText).toHaveBeenCalledWith(code);
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    });

    it('shows no code block for a plain reply', async () => {
      const { w } = setup();
      w.openChat();
      await send('hi');
      expect(root.querySelector('pre')).toBeNull();
    });

    it('keeps a reply’s code when the chat is reopened', async () => {
      const { w, chat } = setup();
      await w.deliver([]);
      chat.mockResolvedValueOnce({ ok: true, reply: 'Try this.', code: 'return 1;' });
      button('Chat with Clippy').click();
      await send('fix it');
      button('Back to hint').click();
      button('Chat with Clippy').click();
      expect(root.querySelector('pre > code')?.textContent).toBe('return 1;');
    });
  });

  describe('sending', () => {
    it('Enter sends, Shift+Enter does not', async () => {
      const { w, chat } = setup();
      w.openChat();
      type('line one');
      const shifted = key('Enter', { shiftKey: true });
      expect(shifted.defaultPrevented).toBe(false);
      expect(chat).not.toHaveBeenCalled();
      const plain = key('Enter');
      expect(plain.defaultPrevented).toBe(true);
      await flush();
      expect(chat).toHaveBeenCalledOnce();
    });

    it('does not send while an IME is composing', async () => {
      const { w, chat } = setup();
      w.openChat();
      type('にほん');
      key('Enter', { isComposing: true });
      await flush();
      expect(chat).not.toHaveBeenCalled();
    });

    it('ignores an empty or whitespace-only message', async () => {
      const { w, chat } = setup();
      w.openChat();
      await send('   \n  ');
      expect(chat).not.toHaveBeenCalled();
      expect(msgs()).toHaveLength(0);
      expect(root.querySelector('.chat-empty')).not.toBeNull();
    });

    it('trims the message', async () => {
      const { w, chat } = setup();
      w.openChat();
      await send('  hello  ');
      expect(chat.mock.calls[0]?.[0].messages).toEqual([{ role: 'user', text: 'hello' }]);
    });

    it('shows a loading state, and takes no second message while one is in flight', async () => {
      const { w, chat } = setup();
      let answer: (c: ChatCall) => void = () => {};
      chat.mockReturnValueOnce(new Promise<ChatCall>((r) => (answer = r)));
      w.openChat();
      await send('first');
      expect(sendButton().disabled).toBe(true);
      const wait = root.querySelector('.thinking');
      expect(wait?.textContent).toContain('Looking at your code');
      expect(wait?.getAttribute('aria-busy')).toBe('true');
      await send('second');
      key('Enter');
      expect(chat).toHaveBeenCalledOnce();

      answer({ ok: true, reply: 'Done.' });
      await flush();
      expect(root.querySelector('.thinking')).toBeNull();
      expect(sendButton().disabled).toBe(false);
      expect(bubbles()).toEqual(['first', 'Done.']);
    });

    it('sends only the last 10 turns, and each at most 1,000 characters', async () => {
      const { w, chat } = setup();
      w.openChat();
      for (let i = 0; i < 7; i++) await send(`q${i}`); // 14 turns of history once the next goes
      await send('last');
      const sent = chat.mock.calls.at(-1)![0].messages;
      // 15 turns so far: the last 10 would start with a reply, which a conversation cannot, so 9.
      expect(sent.length).toBeLessThanOrEqual(10);
      expect(sent).toHaveLength(9);
      expect(sent[0]?.role).toBe('user');
      expect(sent.at(-1)).toEqual({ role: 'user', text: 'last' });

      const long = setup();
      long.chat.mockResolvedValueOnce({ ok: true, reply: 'r'.repeat(1800) });
      document.body.replaceChildren((root = document.createElement('div')));
      document.body.append(root);
      const w2 = createWidget(root, {
        onFeedback: vi.fn(),
        getPreview: () => ({ text: CTX, truncated: false, redactions: 0 }),
        request: vi.fn(),
        allow: vi.fn(),
        chat: long.chat,
      });
      w2.openChat();
      await send('a');
      await send('b');
      const second = long.chat.mock.calls[1]![0].messages;
      expect(second[1]?.text).toHaveLength(1000);
    });
  });

  describe('errors', () => {
    it.each([
      ['network', "Couldn't reach the helper"],
      ['rate_limited', 'Too many requests'],
      ['not_configured', 'Helper is not connected'],
      ['no_consent', 'Hints are off for this site'],
    ])('%s is shown as a friendly message in the chat', async (error, heading) => {
      const { w, chat } = setup();
      chat.mockResolvedValueOnce({ ok: false, error });
      w.openChat();
      await send('hello?');
      const alert = root.querySelector('.chat-error')!;
      expect(alert.getAttribute('role')).toBe('alert');
      expect(alert.querySelector('p')?.textContent).toBe(heading);
      expect(title()).toBe('Chat with Clippy'); // still the chat, not an error card
      expect(root.querySelector('.thinking')).toBeNull();
      expect(sendButton().disabled).toBe(false);
    });

    it('takes the failed message back so it can be sent again, and keeps it out of the history', async () => {
      const { w, chat } = setup();
      chat.mockResolvedValueOnce({ ok: false, error: 'network' });
      w.openChat();
      await send('what is wrong?');
      expect(bubbles()).toEqual([]);
      expect(box().value).toBe('what is wrong?');
      button('Send').click();
      await flush();
      expect(chat).toHaveBeenCalledTimes(2);
      // The retry carries one user turn, not the failed one plus the retry.
      expect(chat.mock.calls[1]?.[0].messages).toEqual([{ role: 'user', text: 'what is wrong?' }]);
      expect(bubbles()).toEqual(['what is wrong?', 'Look at line 3.']);
      expect(root.querySelector('.chat-error')).toBeNull();
    });

    it('falls back to a generic message for an unknown error code', async () => {
      const { w, chat } = setup();
      chat.mockResolvedValueOnce({ ok: false, error: 'something_new' });
      w.openChat();
      await send('hi');
      expect(root.querySelector('.chat-error')?.textContent?.length).toBeGreaterThan(10);
    });
  });

  describe('history', () => {
    it('is kept while the card is only swapped or minimised', async () => {
      const { w, chat } = setup();
      await w.deliver([]);
      button('Chat with Clippy').click();
      await send('one');
      root.querySelector<HTMLButtonElement>('[aria-label="Minimize"]')!.click();
      root.querySelector<HTMLButtonElement>('.mini')!.click();
      expect(bubbles()).toEqual(['one', 'Look at line 3.']);
      button('Back to hint').click();
      expect(title()).toBe("Here's what to look at");
      button('Chat with Clippy').click();
      await send('two');
      expect(chat.mock.calls[1]?.[0].messages.map((m) => m.text)).toEqual([
        'one',
        'Look at line 3.',
        'two',
      ]);
    });

    it('is cleared when the card closes, and the next chat starts empty', async () => {
      const { w, chat } = setup();
      w.openChat();
      await send('secret question');
      root.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click();
      expect(w.isOpen()).toBe(false);
      expect(root.textContent).not.toContain('secret question');

      w.openChat();
      expect(msgs()).toHaveLength(0);
      expect(root.querySelector('.chat-empty')).not.toBeNull();
      await send('new question');
      expect(chat.mock.calls[1]?.[0].messages).toEqual([{ role: 'user', text: 'new question' }]);
    });

    it('is cleared by Escape, and by closing from a hint card too', async () => {
      const { w, chat } = setup();
      w.openChat();
      await send('one');
      key('Escape');
      expect(w.isOpen()).toBe(false);

      await w.deliver([]);
      button('Chat with Clippy').click();
      expect(msgs()).toHaveLength(0);
      await send('two');
      expect(chat.mock.calls[1]?.[0].messages).toEqual([{ role: 'user', text: 'two' }]);
    });

    it('is cleared when "Got it" closes the hint', async () => {
      const { w, chat } = setup();
      await w.deliver([]);
      button('Chat with Clippy').click();
      await send('one');
      button('Back to hint').click();
      button('Got it').click();
      w.openChat();
      expect(msgs()).toHaveLength(0);
      await send('two');
      expect(chat.mock.calls[1]?.[0].messages).toHaveLength(1);
    });

    it('drops an answer that arrives after the card was closed', async () => {
      const { w, chat } = setup();
      let answer: (c: ChatCall) => void = () => {};
      chat.mockReturnValueOnce(new Promise<ChatCall>((r) => (answer = r)));
      w.openChat();
      await send('slow one');
      root.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click();
      w.openChat();
      answer({ ok: true, reply: 'LATE ANSWER' });
      await flush();
      expect(root.textContent).not.toContain('LATE ANSWER');
      expect(msgs()).toHaveLength(0);
      await send('fresh');
      expect(chat.mock.calls[1]?.[0].messages).toEqual([{ role: 'user', text: 'fresh' }]);
    });

    it('waits for the answer on its way before going back to the hint', async () => {
      const { w, chat } = setup();
      await w.deliver([]);
      chat.mockReturnValueOnce(new Promise<ChatCall>(() => {}));
      button('Chat with Clippy').click();
      await send('slow');
      expect((button('Back to hint') as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('keeps what is typed from reaching the page’s own shortcuts', () => {
    const { w } = setup();
    w.openChat();
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    document.addEventListener('keyup', seen);
    document.addEventListener('keypress', seen);
    for (const t of ['keydown', 'keyup', 'keypress'])
      box().dispatchEvent(new KeyboardEvent(t, { key: 'a', bubbles: true, composed: true }));
    document.removeEventListener('keydown', seen);
    document.removeEventListener('keyup', seen);
    document.removeEventListener('keypress', seen);
    expect(seen).not.toHaveBeenCalled();
  });

  it('never uses innerHTML for any of this', () => {
    // The widget source is the single place that renders chat; keep it free of HTML sinks.
    const src = readFileSync(join(__dirname, 'widget.ts'), 'utf8');
    expect(src).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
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
      chat: vi.fn(),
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
      chat: vi.fn(),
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

describe('asking again too soon', () => {
  it('waits out the gap once instead of showing an error', async () => {
    vi.useFakeTimers();
    try {
      const { w, request } = setup([
        { ok: false, error: 'cooldown' },
        { ok: true, hint: HINT },
      ]);
      const done = w.deliver([], true);
      await vi.advanceTimersByTimeAsync(0);
      expect(request).toHaveBeenCalledTimes(1);
      expect(root.textContent).not.toContain('One moment');
      await vi.advanceTimersByTimeAsync(4_200);
      await done;
      expect(request).toHaveBeenCalledTimes(2);
      expect(root.querySelector('[data-testid="hint"]')?.textContent).toBe(HINT.hint);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the message if the second try is refused too', async () => {
    vi.useFakeTimers();
    try {
      const { w } = setup([
        { ok: false, error: 'cooldown' },
        { ok: false, error: 'cooldown' },
      ]);
      const done = w.deliver([], true);
      await vi.advanceTimersByTimeAsync(4_200);
      await done;
      expect(title()).toBe('One moment');
    } finally {
      vi.useRealTimers();
    }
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
      chat: vi.fn(),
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
      chat: vi.fn(),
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

describe('dragging the card', () => {
  const card = () => root.querySelector<HTMLElement>('.card')!;
  const head = () => root.querySelector<HTMLElement>('.head')!;
  // jsdom has no layout, so give the card a size and a place.
  const rect = (el: HTMLElement, left = 600, top = 300) =>
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      left,
      top,
      width: 344,
      height: 200,
      right: left + 344,
      bottom: top + 200,
      x: left,
      y: top,
      toJSON: () => ({}),
    });
  const fire = (el: Element, type: string, x: number, y: number, init: object = {}) =>
    el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...init }));

  beforeEach(() => {
    window.innerWidth = 1000;
    window.innerHeight = 800;
  });

  it('moves with the header and stays where it was dropped', () => {
    const { w } = setup();
    w.offer(OFFER);
    rect(card());
    fire(head(), 'pointerdown', 650, 320);
    fire(head(), 'pointermove', 550, 220);
    expect(card().style.left).toBe('500px');
    expect(card().style.top).toBe('200px');
    expect(card().style.right).toBe('auto');
    expect(card().style.bottom).toBe('auto');
    fire(head(), 'pointerup', 550, 220);
    fire(head(), 'pointermove', 100, 100); // no longer dragging
    expect(card().style.left).toBe('500px');
  });

  it('cannot be dragged off the screen', () => {
    const { w } = setup();
    w.offer(OFFER);
    rect(card());
    fire(head(), 'pointerdown', 650, 320);
    fire(head(), 'pointermove', -500, -500);
    expect([card().style.left, card().style.top]).toEqual(['0px', '0px']);
    fire(head(), 'pointermove', 5000, 5000);
    expect([card().style.left, card().style.top]).toEqual(['656px', '600px']);
  });

  it('the buttons in the header still click instead of dragging', () => {
    const { w } = setup();
    w.offer(OFFER);
    rect(card());
    const close = root.querySelector<HTMLElement>('button[aria-label="Close"]')!;
    fire(close, 'pointerdown', 650, 320);
    fire(head(), 'pointermove', 550, 220);
    expect(card().style.left).toBe('');
  });

  it('the next card opens where the last one was left', () => {
    const { w } = setup();
    w.offer(OFFER);
    rect(card());
    fire(head(), 'pointerdown', 650, 320);
    fire(head(), 'pointermove', 550, 220);
    fire(head(), 'pointerup', 550, 220);
    w.close();
    w.offer(OFFER);
    expect(card().style.left).toBe('500px');
    expect(card().style.top).toBe('200px');
  });
});
