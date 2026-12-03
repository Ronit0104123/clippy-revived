// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS, statusFor } from '../core/prefs';
import type { LastSent, Message, Result, TabState } from '../shared/messages';
import { mountPopup, type PopupApi } from './app';

const NOW = new Date('2026-12-01T18:00:00').getTime();
const tabState: TabState = {
  pageType: 'coding',
  watching: true,
  reason: null,
  score: 2,
  threshold: 4,
  kinds: 1,
  minKinds: 2,
  evidence: ['2 failed runs in the last 15 min'],
  problem: {
    slug: 'two-sum',
    difficulty: 'easy',
    activeMs: 12 * 60_000,
    budgetMs: 20 * 60_000,
    failedRuns: 2,
    solved: false,
  },
  video: null,
};
const lastSent: LastSent = {
  at: NOW,
  host: 'leetcode.com',
  pageType: 'coding',
  level: 1,
  body: JSON.stringify({
    pageType: 'coding',
    contextText: 'Title: Two Sum\n<img src=x onerror=alert(1)>',
    level: 1,
  }),
};

function fake(overrides: Partial<PopupApi> = {}) {
  let prefs = { ...DEFAULT_PREFS };
  let sent: LastSent | null = lastSent;
  const calls: Message[] = [];
  const api: PopupApi = {
    send: vi.fn(async (m: Message): Promise<Result> => {
      calls.push(m);
      switch (m.type) {
        case 'setEnabled':
          prefs = { ...prefs, enabled: m.enabled };
          break;
        case 'setAllowCode':
          prefs = { ...prefs, allowCode: m.allowed };
          break;
        case 'getLastSent':
          return { ok: true, lastSent: sent };
        case 'clearData':
          sent = null;
          return { ok: true, lastSent: null };
      }
      return { ok: true, status: statusFor(prefs, 'leetcode.com', NOW) };
    }),
    activeTab: async () => ({ id: 1, url: 'https://leetcode.com/problems/two-sum/' }),
    tabState: async () => tabState,
    reloadTab: async () => {},
    askNow: async () => ({ ok: true }),
    openChat: async () => ({ ok: true }),
    now: () => NOW,
    version: '0.1.0',
    ...overrides,
  };
  return { api, calls };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
let root: HTMLElement;
beforeEach(() => {
  document.body.replaceChildren();
  root = document.createElement('div');
  document.body.append(root);
});
const q = <T extends Element = HTMLElement>(sel: string) =>
  root.querySelector<T & HTMLElement>(sel);

describe('popup: ask Clippy now', () => {
  const askButton = () =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Ask Clippy'),
    );

  it('asks the open tab and confirms', async () => {
    const askNow = vi.fn(async () => ({ ok: true as const }));
    const { api } = fake({ askNow });
    await mountPopup(root, api).init();
    askButton()!.click();
    await flush();
    expect(askNow).toHaveBeenCalledWith(1);
    expect(root.textContent).toContain("Asked. Look at the page for Clippy's card.");
  });

  it('says why nothing happened when the page is busy', async () => {
    const askNow = vi.fn(async () => ({ ok: false as const, reason: 'busy' as const }));
    const { api } = fake({ askNow });
    await mountPopup(root, api).init();
    askButton()!.click();
    await flush();
    expect(root.textContent).toContain('already showing a hint');
  });
});

describe('popup: chat with Clippy', () => {
  const chatButton = () =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Chat with Clippy',
    );
  const askButton = () =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Ask Clippy'),
    );

  it('sits next to "Ask Clippy for a hint" on a coding page', async () => {
    const { api } = fake();
    await mountPopup(root, api).init();
    expect(chatButton()).toBeDefined();
    expect(chatButton()!.parentElement).toBe(askButton()!.parentElement);
  });

  it('sends the tab message to the open tab, and tells you where to look', async () => {
    const openChat = vi.fn(async () => ({ ok: true as const }));
    const askNow = vi.fn(async () => ({ ok: true as const }));
    const { api } = fake({ openChat, askNow });
    await mountPopup(root, api).init();
    chatButton()!.click();
    await flush();
    expect(openChat).toHaveBeenCalledOnce();
    expect(openChat).toHaveBeenCalledWith(1);
    expect(askNow).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Look at the page for the chat');
  });

  it('the hint button still asks for a hint, not a chat', async () => {
    const openChat = vi.fn(async () => ({ ok: true as const }));
    const askNow = vi.fn(async () => ({ ok: true as const }));
    const { api } = fake({ openChat, askNow });
    await mountPopup(root, api).init();
    askButton()!.click();
    await flush();
    expect(askNow).toHaveBeenCalledWith(1);
    expect(openChat).not.toHaveBeenCalled();
  });

  it.each([
    ['off', 'Clippy is paused'],
    ['snoozed', 'Clippy is snoozed'],
    ['suppressed', 'Help is off for this site'],
    ['busy', 'already showing a hint'],
    ['no_page', 'Reload this page'],
  ] as const)('says why nothing happened: %s', async (reason, text) => {
    const { api } = fake({ openChat: async () => ({ ok: false as const, reason }) });
    await mountPopup(root, api).init();
    chatButton()!.click();
    await flush();
    expect(root.textContent).toContain(text);
  });

  it('is disabled together with the hint button while a request is being made', async () => {
    let finish: () => void = () => {};
    const openChat = vi.fn(
      () => new Promise<{ ok: true }>((r) => (finish = () => r({ ok: true as const }))),
    );
    const { api } = fake({ openChat });
    await mountPopup(root, api).init();
    chatButton()!.click();
    await flush();
    expect(chatButton()!.disabled).toBe(true);
    const asking = [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Asking Clippy'),
    );
    expect(asking?.disabled).toBe(true);
    chatButton()!.click(); // a second click while waiting does nothing
    expect(openChat).toHaveBeenCalledOnce();
    finish();
    await flush();
    expect(chatButton()!.disabled).toBe(false);
  });

  it('is not offered off LeetCode: not on YouTube, nor on a page Clippy does not watch', async () => {
    const video: TabState = { ...tabState, pageType: 'video', problem: null };
    const { api } = fake({
      tabState: async () => video,
      activeTab: async () => ({ id: 1, url: 'https://www.youtube.com/watch?v=abc' }),
    });
    await mountPopup(root, api).init();
    expect(chatButton()).toBeUndefined();

    document.body.replaceChildren((root = document.createElement('div')));
    document.body.append(root);
    const other = fake({
      tabState: async () => null,
      activeTab: async () => ({ id: 1, url: 'https://example.com/' }),
    });
    await mountPopup(root, other.api).init();
    expect(chatButton()).toBeUndefined();
  });
});

describe('popup: scroll position', () => {
  it('keeps the scroll position when a poll re-renders the home view', async () => {
    let state = tabState;
    const { api } = fake({ tabState: async () => state });
    const popup = mountPopup(root, api);
    await popup.init();
    const panel = () => root.querySelector<HTMLElement>('.panel')!;
    panel().scrollTop = 120;
    const before = panel();

    state = { ...tabState, score: 3 };
    await popup.poll();

    expect(panel()).not.toBe(before); // it really was re-rendered
    expect(panel().scrollTop).toBe(120);
  });

  it('starts at the top when switching to another view', async () => {
    const { api } = fake();
    const popup = mountPopup(root, api);
    await popup.init();
    root.querySelector<HTMLElement>('.panel')!.scrollTop = 120;
    [...root.querySelectorAll<HTMLElement>('[role="tab"]')]
      .find((t) => t.textContent?.includes('Settings'))!
      .click();
    await flush();
    expect(root.querySelector<HTMLElement>('.panel')!.scrollTop).toBe(0);
  });
});

describe('popup: main toggle', () => {
  it('shows a labelled switch and status', async () => {
    const { api } = fake();
    await mountPopup(root, api).init();
    const sw = q<HTMLInputElement>('#main-toggle')!;
    expect(sw.getAttribute('role')).toBe('switch');
    expect(sw.getAttribute('aria-label')).toBe('Clippy on or off');
    expect(sw.checked).toBe(true);
    expect(q('[data-testid="global-status"]')?.textContent).toBe('On');
    expect(q('[data-testid="tab-status"]')?.textContent).toBe('Watching this tab');
  });

  it('turning it off sends setEnabled and shows Paused, keeping focus on the switch', async () => {
    const { api, calls } = fake();
    await mountPopup(root, api).init();
    const sw = q<HTMLInputElement>('#main-toggle')!;
    sw.focus();
    sw.click();
    await flush();
    expect(calls).toContainEqual({ type: 'setEnabled', enabled: false });
    expect(q('[data-testid="global-status"]')?.textContent).toBe('Paused everywhere');
    expect(q('[data-testid="tab-status"]')?.textContent).toBe('Paused');
    expect(document.activeElement?.id).toBe('main-toggle');
  });

  it('shows an error banner when the background is unreachable', async () => {
    const { api } = fake({ send: async () => ({ ok: false, error: 'background unreachable' }) });
    await mountPopup(root, api).init();
    expect(q('[role="alert"]')?.textContent).toMatch(/isn't responding/);
  });

  it('offers a reload when a supported page has no content script yet', async () => {
    const reloadTab = vi.fn(async () => {});
    const { api } = fake({ tabState: async () => null, reloadTab });
    await mountPopup(root, api).init();
    expect(q('[data-testid="tab-status"]')?.textContent).toBe('Reload to start');
    vi.spyOn(window, 'close').mockImplementation(() => {});
    q<HTMLButtonElement>('[data-focus="reload"]')!.click();
    expect(reloadTab).toHaveBeenCalledWith(1);
  });

  it('tabs are keyboard navigable with arrow keys', async () => {
    const { api } = fake();
    await mountPopup(root, api).init();
    q('#tab-home')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    await flush();
    expect(q('#tab-sent')?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement?.id).toBe('tab-sent');
  });
});

describe('popup: what was sent', () => {
  it('shows the exact text as plain text, never as HTML', async () => {
    const { api } = fake();
    await mountPopup(root, api).init();
    q<HTMLButtonElement>('#tab-sent')!.click();
    await flush();
    const pre = q('[data-testid="sent-text"]')!;
    expect(pre.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('leetcode.com');
  });

  it('shows the code and run result that were sent as their own sections', async () => {
    const withCode: LastSent = {
      ...lastSent,
      body: JSON.stringify({
        pageType: 'coding',
        contextText: 'Title: Two Sum',
        code: '1: for (;;) {}\n2: <img src=x onerror=alert(1)>',
        language: 'javascript',
        runResult: 'Wrong Answer\nExpected: [0,1]',
        level: 1,
      }),
    };
    const { api } = fake({
      send: async (m) =>
        m.type === 'getLastSent'
          ? { ok: true, lastSent: withCode }
          : { ok: true, status: statusFor({ ...DEFAULT_PREFS }, 'leetcode.com', NOW) },
    });
    await mountPopup(root, api).init();
    q<HTMLButtonElement>('#tab-sent')!.click();
    await flush();
    const view = q('[data-testid="sent-text"]')!;
    expect(view.querySelector('pre.code')?.textContent).toContain('1: for (;;) {}');
    expect(view.textContent).toContain('Your code (javascript)');
    expect(view.textContent).toContain('Latest run result');
    expect(view.textContent).toContain('Expected: [0,1]');
    expect(root.querySelector('img')).toBeNull();
  });

  it('shows a chat request as a conversation, with the code and run result, as text only', async () => {
    const PAYLOAD = '<img src=x onerror=alert(1)>';
    const chat: LastSent = {
      at: NOW,
      host: 'leetcode.com',
      pageType: 'coding',
      kind: 'chat',
      body: JSON.stringify({
        contextText: 'Title: Two Sum',
        code: '1: for (;;) {}',
        language: 'javascript',
        runResult: 'Wrong Answer',
        messages: [
          { role: 'user', text: `what is wrong? ${PAYLOAD}` },
          { role: 'assistant', text: 'Look at line 1.' },
          { role: 'user', text: 'and now?' },
        ],
        allowCode: true,
      }),
    };
    const { api } = fake({
      send: async (m) =>
        m.type === 'getLastSent'
          ? { ok: true, lastSent: chat }
          : { ok: true, status: statusFor({ ...DEFAULT_PREFS }, 'leetcode.com', NOW) },
    });
    await mountPopup(root, api).init();
    q<HTMLButtonElement>('#tab-sent')!.click();
    await flush();
    const view = q('[data-testid="sent-text"]')!;
    expect(root.textContent).toContain('Chat');
    expect(view.textContent).toContain('Your chat messages');
    expect(view.textContent).toContain('3 messages');
    expect(view.textContent).toContain(`You: what is wrong? ${PAYLOAD}`);
    expect(view.textContent).toContain('Clippy: Look at line 1.');
    expect(view.textContent).toContain('Your code (javascript)');
    expect(view.textContent).toContain('Latest run result');
    expect(view.textContent).toContain('Code mode was on: a reply can include full code.');
    expect(root.querySelector('img')).toBeNull();
    // The exact bytes are there too, so nothing is hidden.
    expect(root.querySelector('pre.raw')?.textContent).toBe(chat.body);
  });

  it('a hint request is still labelled with its level, not as a chat', async () => {
    const { api } = fake();
    await mountPopup(root, api).init();
    q<HTMLButtonElement>('#tab-sent')!.click();
    await flush();
    expect(root.querySelector('.chip-label')?.textContent).not.toBe('Chat');
    expect(root.textContent).not.toContain('Your chat messages');
  });

  it('clear data empties it', async () => {
    const { api, calls } = fake();
    await mountPopup(root, api).init();
    q<HTMLButtonElement>('#tab-sent')!.click();
    await flush();
    q<HTMLButtonElement>('[data-focus="clear"]')!.click();
    await flush();
    expect(calls).toContainEqual({ type: 'clearData' });
    expect(q('[data-testid="sent-empty"]')).not.toBeNull();
  });

  it('has an empty state', async () => {
    const { api } = fake({
      send: async (m) =>
        m.type === 'getLastSent'
          ? { ok: true, lastSent: null }
          : { ok: true, status: statusFor(DEFAULT_PREFS, undefined, NOW) },
    });
    await mountPopup(root, api).init();
    q<HTMLButtonElement>('#tab-sent')!.click();
    await flush();
    expect(q('[data-testid="sent-empty"]')?.textContent).toMatch(/Nothing has been sent/);
  });
});

describe('popup: LeetCode problem', () => {
  it('shows difficulty, time against budget and failed runs', async () => {
    const { api } = fake();
    await mountPopup(root, api).init();
    const card = q('[data-testid="problem"]')!;
    expect(card.textContent).toContain('Two sum');
    expect(card.textContent).toContain('Easy');
    expect(card.textContent).toContain('12 / 20 min');
    expect(card.textContent).toContain('2 failed runs');
  });

  it('switching to interview pace sends setPracticeMode', async () => {
    const { api, calls } = fake();
    await mountPopup(root, api).init();
    q<HTMLButtonElement>('#tab-settings')!.click();
    q<HTMLInputElement>('#practice-interview')!.click();
    await flush();
    expect(calls).toContainEqual({ type: 'setPracticeMode', mode: 'interview' });
  });
});

describe('popup: code mode', () => {
  const open = async (api: PopupApi) => {
    await mountPopup(root, api).init();
    q<HTMLButtonElement>('#tab-settings')!.click();
  };
  const sw = () => q<HTMLInputElement>('#allow-code')!;

  it('is an accessible switch, off by default, with a plain explanation', async () => {
    const { api } = fake();
    await open(api);
    expect(sw().getAttribute('role')).toBe('switch');
    expect(sw().getAttribute('aria-label')).toBe('Let Clippy write the solution');
    expect(sw().checked).toBe(false);
    expect(root.querySelector('label[for="allow-code"]')?.textContent).toBe(
      'Let Clippy write the solution',
    );
    expect(root.textContent).toContain('Skips the learning step');
    expect(root.textContent).toContain('never include the solution');
  });

  it('turning it on sends setAllowCode and keeps keyboard focus on the switch', async () => {
    const { api, calls } = fake();
    await open(api);
    sw().focus();
    sw().click();
    await flush();
    expect(calls).toContainEqual({ type: 'setAllowCode', allowed: true });
    expect(sw().checked).toBe(true);
    expect(document.activeElement?.id).toBe('allow-code');
    expect(root.textContent).toContain('levels 1 and 2 stay hints');
  });

  it('turning it off again sends allowed: false', async () => {
    const { api, calls } = fake();
    await open(api);
    sw().click();
    await flush();
    sw().click();
    await flush();
    expect(calls.filter((c) => c.type === 'setAllowCode')).toEqual([
      { type: 'setAllowCode', allowed: true },
      { type: 'setAllowCode', allowed: false },
    ]);
    expect(sw().checked).toBe(false);
  });

  it('"What was sent" says when code mode was on', async () => {
    const body = (allowCode: boolean) =>
      JSON.stringify({ pageType: 'coding', contextText: 'Title: Two Sum', allowCode, level: 3 });
    for (const [on, expected] of [
      [true, true],
      [false, false],
    ] as const) {
      root.replaceChildren();
      const { api } = fake({
        send: async (m) =>
          m.type === 'getLastSent'
            ? { ok: true, lastSent: { ...lastSent, body: body(on) } }
            : { ok: true, status: statusFor({ ...DEFAULT_PREFS }, 'leetcode.com', NOW) },
      });
      await mountPopup(root, api).init();
      q<HTMLButtonElement>('#tab-sent')!.click();
      await flush();
      expect(q('[data-testid="code-mode-note"]') !== null).toBe(expected);
    }
  });
});

describe('popup: YouTube', () => {
  it('shows the re-watched part and rewind count', async () => {
    const { api } = fake({
      activeTab: async () => ({ id: 1, url: 'https://www.youtube.com/watch?v=abc' }),
      tabState: async () => ({
        ...tabState,
        pageType: 'video',
        problem: null,
        video: {
          title: 'Dynamic programming in 10 min',
          rewinds: 3,
          segment: { start: 125, end: 150 },
        },
      }),
    });
    await mountPopup(root, api).init();
    const card = q('[data-testid="video"]')!;
    expect(card.textContent).toContain('Dynamic programming in 10 min');
    expect(card.textContent).toContain('Rewound to 2:05–2:30 3×');
  });
});
