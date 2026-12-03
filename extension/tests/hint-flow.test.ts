// @vitest-environment jsdom
//
// Whole-flow integration test, no browser: the real helper card, the real background
// router, the real proxy handler and both sides' schemas, wired together in-process.
// Only the LLM is faked. This is what catches the extension and proxy drifting apart.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandler } from '../../proxy/src/handler';
import type { LLMProvider } from '../../proxy/src/provider';
import type { ProxyRequest } from '../../proxy/src/schema';
import { handleMessage, type HintOutcome, type RouterDeps } from '../src/background/router';
import { createWidget } from '../src/content/widget';
import { extractContext } from '../src/core/extract';
import { DEFAULT_PREFS, type Prefs } from '../src/core/prefs';
import { HintResponseSchema, type LastSent, type Message } from '../src/shared/messages';

const EXT_ORIGIN = 'chrome-extension://abcdefghijklmnop';
const TAB = {
  fromThisExtension: true,
  context: 'content' as const,
  incognito: false,
  tabHost: 'leetcode.com',
};
const POPUP = { fromThisExtension: true, context: 'popup' as const, incognito: false };

const PAGE = `
  <h1>1. Two Sum</h1>
  <p>Return the indices of the two numbers that add up to target.</p>
  <div data-clippy-editor><textarea>function twoSum(nums, target) {
  // mail alice@example.com, token sk-abcdefghijklmnopqrstuvwxyz123456
  for (let i = 0; i < nums.length; i++) {}
}</textarea></div>
  <input type="password" value="hunter2">
  <section>
    <p>Wrong Answer</p>
    <div><span>Input</span><pre>nums = [3,3], target = 6</pre></div>
    <div><span>Output</span><pre>[]</pre></div>
    <div><span>Expected</span><pre>[0,1]</pre></div>
  </section>`;

function world(opts: { prefs?: Partial<Prefs>; llm?: LLMProvider['hint']; limit?: boolean } = {}) {
  const box = {
    prefs: { ...DEFAULT_PREFS, ...opts.prefs } as Prefs,
    now: 1_000_000,
    lastSent: null as LastSent | null,
    lastHintAt: 0,
    llmCalls: [] as ProxyRequest[],
    wire: [] as Array<{ status: number; body: string }>,
  };
  const llm = vi.fn(
    opts.llm ??
      (async (req: ProxyRequest) => ({
        hint: `Level ${req.level}: your loop never stores what it has seen.`,
        steps: ['Trace nums = [3, 3] by hand', 'Print i on each pass'],
      })),
  );
  const proxy = createHandler({
    provider: {
      hint: async (r) => {
        box.llmCalls.push(r);
        return llm(r);
      },
    },
    now: () => box.now,
    limiter: () => opts.limit !== false,
    allowedExtensionIds: ['abcdefghijklmnop'],
    daily: () => true,
    local: false,
    requestId: () => 'test',
  });

  // Same mapping as background/proxy.ts, but the "network" is the real handler.
  const send = async (body: string): Promise<HintOutcome> => {
    const res = await proxy(
      new Request('https://proxy.test/hint', {
        method: 'POST',
        body,
        headers: { origin: EXT_ORIGIN, 'content-type': 'application/json' },
      }),
    );
    box.wire.push({ status: res.status, body });
    if (res.status === 429) return { ok: false, error: 'rate_limited' };
    if (!res.ok) return { ok: false, error: 'bad_response' };
    const parsed = HintResponseSchema.safeParse(await res.json());
    return parsed.success ? { ok: true, hint: parsed.data } : { ok: false, error: 'bad_response' };
  };

  const deps: RouterDeps = {
    getPrefs: async () => box.prefs,
    savePrefs: async (p) => void (box.prefs = p),
    now: () => box.now,
    session: {
      getLastSent: async () => box.lastSent,
      setLastSent: async (v) => void (box.lastSent = v),
      getLastHintAt: async () => box.lastHintAt,
      setLastHintAt: async (t) => void (box.lastHintAt = t),
    },
    proxy: { send, check: async () => ({ url: '', reachable: true, configured: true }) },
  };
  const bg = (msg: Message, sender: typeof TAB | typeof POPUP = TAB) =>
    handleMessage(msg, sender, deps);

  document.body.innerHTML = PAGE;
  const root = document.createElement('div');
  document.body.append(root);
  const widget = createWidget(root, {
    onFeedback: (action) => void bg({ type: 'feedback', action, pageType: 'coding' }),
    // jsdom has no layout, so treat everything as visible; form fields are still skipped.
    getPreview: () => extractContext(document, 'coding', { isVisible: () => true }),
    allow: async () => (await bg({ type: 'setAutoHints', allowed: true })).ok,
    request: async ({ level, contextText, code, language, runResult, previous }) => {
      box.now += 5_000; // past the background cooldown
      const r = await bg({
        type: 'hintRequest',
        payload: {
          host: 'leetcode.com',
          pageType: 'coding',
          contextText,
          ...(code ? { code } : {}),
          ...(code && language ? { language } : {}),
          ...(runResult ? { runResult } : {}),
          level,
          problem: { difficulty: 'easy', minutes: 24, failedRuns: 4, practiceMode: 'practice' },
          ...(previous?.length ? { previous } : {}),
        },
      });
      if (r.ok && r.hint) return { ok: true, hint: r.hint };
      return { ok: false, error: r.ok ? 'bad_response' : r.error };
    },
  });
  // The content script's decision (content/index.ts `help`).
  const stuck = async (evidence = ['4 failed runs in the last 15 min']) => {
    const s = await bg({ type: 'getStatus' });
    if (s.ok && s.status?.autoHints) await widget.deliver(evidence);
    else widget.offer({ evidence, host: 'leetcode.com', sends: ['Your code'] });
  };
  return { box, bg, root, widget, stuck, llm };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const click = (root: HTMLElement, name: string) => {
  const b = [...root.querySelectorAll('button')].find((x) => x.textContent === name);
  if (!b) throw new Error(`no button "${name}"`);
  b.click();
};
const hintText = (root: HTMLElement) => root.querySelector('[data-testid="hint"]')?.textContent;

beforeEach(() => document.body.replaceChildren());

describe('first time on a site', () => {
  it('nothing reaches the proxy until the user opts in', async () => {
    const w = world();
    await w.stuck();
    expect(w.root.textContent).toContain('Stuck? Clippy can jump in');
    click(w.root, 'Not now');
    await flush();
    expect(w.box.wire).toHaveLength(0);
    expect(w.box.prefs.autoHosts).toEqual([]);
    expect(w.box.prefs.scale.coding).toBeGreaterThan(1); // "not now" makes it wait longer
  });

  it('opting in stores consent and shows a direct hint', async () => {
    const w = world();
    await w.stuck();
    click(w.root, 'Turn on and show hint');
    await vi.waitFor(() => expect(hintText(w.root)).toContain('Level 1'));
    expect(w.box.prefs.autoHosts).toEqual(['leetcode.com']);
    expect(w.box.llmCalls).toHaveLength(1);
  });
});

describe('what leaves the browser', () => {
  it('sends only redacted context and problem stats: no URL, host, or form fields', async () => {
    const w = world({ prefs: { autoHosts: ['leetcode.com'] } });
    await w.stuck();
    const wire = JSON.parse(w.box.wire[0]!.body) as Record<string, unknown>;
    expect(Object.keys(wire).sort()).toEqual([
      'allowCode',
      'code',
      'contextText',
      'level',
      'pageType',
      'problem',
      'runResult',
    ]);
    const text = String(wire.contextText);
    const code = String(wire.code);
    const runResult = String(wire.runResult);
    // Three separate pieces: problem text, numbered code, and the failing run.
    expect(text).toContain('Return the indices');
    expect(text).not.toContain('function twoSum');
    expect(text).not.toContain('Wrong Answer');
    expect(code).toBe(
      [
        '1: function twoSum(nums, target) {',
        '2:   // mail [email], token [secret]',
        '3:   for (let i = 0; i < nums.length; i++) {}',
        '4: }',
      ].join('\n'),
    );
    expect(runResult).toContain('Wrong Answer');
    expect(runResult).toContain('Expected\n[0,1]');
    for (const leaked of ['alice@example.com', 'sk-abcdefghij', 'hunter2', 'leetcode.com'])
      for (const part of [text, code, runResult]) expect(part).not.toContain(leaked);
    // The popup's "What was sent" holds the exact same bytes.
    expect(w.box.lastSent?.body).toBe(w.box.wire[0]!.body);
  });
});

describe('code mode, end to end', () => {
  const SOLUTION = 'function twoSum(nums, target) {\n  const seen = new Map();\n  return [];\n}';
  // A model that offers code at every level, whatever it was asked.
  const eager = async (req: ProxyRequest) => ({
    hint: `Level ${req.level}: store what you have seen.`,
    steps: ['Trace nums = [3, 3]', 'Print i on each pass'],
    code: SOLUTION,
  });
  const climb = async (w: ReturnType<typeof world>) => {
    await w.stuck();
    click(w.root, 'Show the approach');
    await vi.waitFor(() => expect(hintText(w.root)).toContain('Level 2'));
    click(w.root, 'Walk me through it');
    await vi.waitFor(() => expect(hintText(w.root)).toContain('Level 3'));
  };
  const codeBlock = (w: ReturnType<typeof world>) =>
    w.root.querySelector('[data-testid="code"] pre > code')?.textContent;

  it('off (the default): the proxy sends allowCode false and a model that returns code is ignored', async () => {
    const w = world({ prefs: { autoHosts: ['leetcode.com'] }, llm: eager });
    await climb(w);
    expect(w.box.llmCalls.map((c) => c.allowCode)).toEqual([false, false, false]);
    expect(codeBlock(w)).toBeUndefined();
    expect(w.root.textContent).not.toContain('seen = new Map');
  });

  it('on: levels 1 and 2 stay hints, and level 3 shows a code block', async () => {
    const w = world({ prefs: { autoHosts: ['leetcode.com'], allowCode: true }, llm: eager });
    await w.stuck();
    expect(codeBlock(w)).toBeUndefined(); // level 1
    click(w.root, 'Show the approach');
    await vi.waitFor(() => expect(hintText(w.root)).toContain('Level 2'));
    expect(codeBlock(w)).toBeUndefined(); // level 2
    click(w.root, 'Walk me through it');
    await vi.waitFor(() => expect(hintText(w.root)).toContain('Level 3'));
    expect(codeBlock(w)).toBe(SOLUTION);
    expect(w.box.llmCalls.map((c) => c.allowCode)).toEqual([true, true, true]);
    expect(JSON.parse(w.box.lastSent?.body ?? '').allowCode).toBe(true);
  });

  it('a page script cannot turn it on for itself', async () => {
    const w = world({ prefs: { autoHosts: ['leetcode.com'] }, llm: eager });
    const forged = await w.bg({
      type: 'hintRequest',
      payload: {
        host: 'leetcode.com',
        pageType: 'coding',
        contextText: 'x',
        level: 3,
        allowCode: true,
      },
    } as unknown as Message);
    expect(forged).toEqual({ ok: false, error: 'invalid message' });
    expect(w.box.llmCalls).toHaveLength(0);
    const spoofed = await w.bg({ type: 'setAllowCode', allowed: true }, TAB);
    expect(spoofed).toEqual({ ok: false, error: 'sender not allowed' });
    expect(w.box.prefs.allowCode).toBe(false);
  });
});

describe('opted-in site', () => {
  it('hint appears on its own and climbs the ladder without repeating itself', async () => {
    const w = world({ prefs: { autoHosts: ['leetcode.com'] } });
    await w.stuck();
    expect(w.root.textContent).not.toContain('Turn on');
    expect(hintText(w.root)).toContain('Level 1');

    click(w.root, 'Show the approach');
    await vi.waitFor(() => expect(hintText(w.root)).toContain('Level 2'));
    expect(w.box.llmCalls[1]).toMatchObject({
      level: 2,
      previous: ['Level 1: your loop never stores what it has seen.'],
    });

    click(w.root, 'Walk me through it');
    await vi.waitFor(() => expect(hintText(w.root)).toContain('Level 3'));
    expect(w.box.llmCalls[2]?.previous).toHaveLength(2);
    expect(w.root.textContent).not.toContain('Walk me through it');
  });

  it('revoking in the popup stops requests immediately', async () => {
    const w = world({ prefs: { autoHosts: ['leetcode.com'] } });
    await w.bg({ type: 'setAutoHints', host: 'leetcode.com', allowed: false }, POPUP);
    await w.stuck();
    expect(w.root.textContent).toContain('Stuck? Clippy can jump in');
    expect(w.box.wire).toHaveLength(0);
  });
});

describe('trust boundaries', () => {
  it('a hint request without stored consent is refused before the network', async () => {
    const w = world();
    const r = await w.bg({
      type: 'hintRequest',
      payload: { host: 'leetcode.com', pageType: 'coding', contextText: 'x', level: 1 },
    });
    expect(r).toEqual({ ok: false, error: 'no_consent' });
    expect(w.box.wire).toHaveLength(0);
  });

  it('a content script cannot opt in a different site', async () => {
    const w = world();
    await w.bg({ type: 'setAutoHints', host: 'evil.example', allowed: true });
    expect(w.box.prefs.autoHosts).toEqual(['leetcode.com']);
  });

  it('model output is rendered as text, never as HTML', async () => {
    const w = world({
      prefs: { autoHosts: ['leetcode.com'] },
      llm: async () => ({
        hint: '<img src=x onerror="window.pwned=1">',
        steps: ['<script>window.pwned=1</script>', 'ok'],
      }),
    });
    await w.stuck();
    expect(w.root.querySelector('img, script')).toBeNull();
    expect(hintText(w.root)).toBe('<img src=x onerror="window.pwned=1">');
    expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
  });

  it('malformed model output is rejected by the proxy, not shown', async () => {
    const w = world({
      prefs: { autoHosts: ['leetcode.com'] },
      llm: async () => ({ hint: '', steps: [] }) as never,
    });
    await w.stuck();
    expect(w.root.textContent).toContain('That answer was unusable');
  });

  it('rate limiting surfaces as a retryable state', async () => {
    const w = world({ prefs: { autoHosts: ['leetcode.com'] }, limit: false });
    await w.stuck();
    expect(w.root.textContent).toContain('Too many requests');
    expect(w.box.llmCalls).toHaveLength(0);
  });

  it('"Don\'t ask on this site" blocks hint requests there', async () => {
    const w = world();
    await w.stuck();
    click(w.root, "Don't ask on this site");
    await flush();
    const r = await w.bg({
      type: 'hintRequest',
      payload: { host: 'leetcode.com', pageType: 'coding', contextText: 'x', level: 1 },
    });
    expect(r).toEqual({ ok: false, error: 'not allowed' });
  });
});
