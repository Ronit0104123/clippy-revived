import { describe, expect, it, vi } from 'vitest';
import { checkProxy, PROXY_URL, sendChatToProxy, sendToProxy } from './proxy';

const HINT = { hint: 'Check the loop bound.', steps: ['a', 'b'] };
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('sendToProxy', () => {
  it('posts the exact body as JSON with a timeout', async () => {
    const f = reply(200, HINT);
    expect(await sendToProxy('{"x":1}', f)).toEqual({ ok: true, hint: HINT });
    const [url, init] = (f as unknown as { mock: { calls: [URL, RequestInit][] } }).mock.calls[0]!;
    expect(String(url)).toBe(new URL('/hint', PROXY_URL).href);
    expect(init.body).toBe('{"x":1}');
    expect(init.method).toBe('POST');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    [429, { error: 'rate_limited' }, 'rate_limited'],
    [429, { error: 'daily_limit' }, 'daily_limit'],
    [429, 'not json', 'rate_limited'],
    [503, { error: 'not_configured' }, 'not_configured'],
    [403, { error: 'forbidden' }, 'not_configured'],
    [502, { error: 'timeout' }, 'timeout'],
    [502, { error: 'bad_response' }, 'bad_response'],
    [500, 'not json', 'bad_response'],
  ])('maps HTTP %i %j to %s', async (status, body, error) => {
    expect(await sendToProxy('{}', reply(status, body))).toEqual({ ok: false, error });
  });

  it('rejects a 200 whose body is not a valid hint', async () => {
    const bad = { hint: '<img onerror>', steps: [], extra: 1 };
    expect(await sendToProxy('{}', reply(200, bad))).toEqual({ ok: false, error: 'bad_response' });
  });

  it('network failure is reported as network', async () => {
    const f = vi.fn(async () =>
      Promise.reject(new TypeError('offline')),
    ) as unknown as typeof fetch;
    expect(await sendToProxy('{}', f)).toEqual({ ok: false, error: 'network' });
  });
});

describe('sendChatToProxy', () => {
  const CHAT = { reply: 'Line 3 stops one element early.' };

  it('posts the exact body to /chat, not /hint, with a timeout', async () => {
    const f = reply(200, CHAT);
    expect(await sendChatToProxy('{"x":1}', f)).toEqual({ ok: true, chat: CHAT });
    const [url, init] = (f as unknown as { mock: { calls: [URL, RequestInit][] } }).mock.calls[0]!;
    expect(String(url)).toBe(new URL('/chat', PROXY_URL).href);
    expect(init.body).toBe('{"x":1}');
    expect(init.method).toBe('POST');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('accepts code in a reply (the router decides whether it may be shown)', async () => {
    const withCode = { ...CHAT, code: 'return [0, 1]' };
    expect(await sendChatToProxy('{}', reply(200, withCode))).toEqual({ ok: true, chat: withCode });
  });

  it.each([
    [429, { error: 'rate_limited' }, 'rate_limited'],
    [503, { error: 'not_configured' }, 'not_configured'],
    [403, { error: 'forbidden' }, 'not_configured'],
    [502, { error: 'timeout' }, 'timeout'],
    [502, { error: 'bad_response' }, 'bad_response'],
    [500, 'not json', 'bad_response'],
  ])('maps HTTP %i %j to %s, like hints', async (status, body, error) => {
    expect(await sendChatToProxy('{}', reply(status, body))).toEqual({ ok: false, error });
  });

  it.each([
    ['a hint-shaped body', { hint: 'x', steps: ['a', 'b'] }],
    ['extra keys', { reply: 'x', script: '<img onerror>' }],
    ['an empty reply', { reply: '' }],
    ['a reply over the cap', { reply: 'a'.repeat(2001) }],
  ])('rejects a 200 with %s', async (_l, body) => {
    expect(await sendChatToProxy('{}', reply(200, body))).toEqual({
      ok: false,
      error: 'bad_response',
    });
  });

  it('network failure (including the extension giving up waiting) is reported as network', async () => {
    const offline = vi.fn(async () =>
      Promise.reject(new TypeError('offline')),
    ) as unknown as typeof fetch;
    expect(await sendChatToProxy('{}', offline)).toEqual({ ok: false, error: 'network' });
  });
});

describe('checkProxy', () => {
  it('reports reachable and configured', async () => {
    expect(await checkProxy(reply(200, { ok: true, configured: true }))).toEqual({
      url: PROXY_URL,
      reachable: true,
      configured: true,
    });
  });

  it('reports unreachable on failure', async () => {
    const f = vi.fn(async () => Promise.reject(new Error('down'))) as unknown as typeof fetch;
    expect((await checkProxy(f)).reachable).toBe(false);
  });
});
