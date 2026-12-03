import { describe, expect, it, vi } from 'vitest';
import { checkProxy, PROXY_URL, sendToProxy } from './proxy';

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
