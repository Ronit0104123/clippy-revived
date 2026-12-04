import { describe, expect, it, vi } from 'vitest';
import {
  bindingDailyLimiter,
  DailyCounter,
  DEFAULT_LIMITS,
  networkOf,
  readLimits,
  type CounterBinding,
  type CounterState,
} from './daily';
import { createHandler, type Deps } from './handler';
import worker from './index';

const ID = 'a'.repeat(32);
const DAY = 86_400_000;
const hint = { hint: 'Look at the last index.', steps: ['a', 'b'] };
const post = (o: { origin?: string | null; url?: string; body?: unknown; ip?: string } = {}) =>
  new Request(o.url ?? 'https://proxy.example/hint', {
    method: 'POST',
    body: JSON.stringify(o.body ?? { pageType: 'coding', contextText: 'Two Sum', level: 1 }),
    headers: {
      'content-type': 'application/json',
      ...(o.origin === null ? {} : { origin: o.origin ?? `chrome-extension://${ID}` }),
      ...(o.ip ? { 'cf-connecting-ip': o.ip } : {}),
    },
  });
const setup = (over: Partial<Deps> = {}) => {
  const llm = vi.fn(async () => hint);
  const h = createHandler({
    provider: { hint: llm, chat: async () => ({ reply: 'ok' }) },
    now: () => 0,
    limiter: () => true,
    daily: () => true,
    allowedExtensionIds: [ID],
    local: false,
    ...over,
  });
  return { h, llm };
};

/** A Durable Object's state: storage in memory, and one caller at a time. */
function fakeState() {
  const data = new Map<string, unknown>();
  let queue: Promise<unknown> = Promise.resolve();
  const alarms: number[] = [];
  const state: CounterState = {
    blockConcurrencyWhile(fn) {
      const run = queue.then(fn);
      queue = run.catch(() => undefined);
      return run;
    },
    storage: {
      get: async <T>(k: string) => data.get(k) as T | undefined,
      put: async (k, v) => void data.set(k, v),
      deleteAll: async () => data.clear(),
      setAlarm: async (t) => void alarms.push(t),
    },
  };
  return { state, data, alarms };
}
function counter(limits = { total: 5, perIp: 3 }) {
  const f = fakeState();
  const clock = { now: 10 * DAY + 1000 };
  const obj = new DailyCounter(f.state, undefined, () => clock.now);
  const names: string[] = [];
  const binding: CounterBinding = {
    idFromName: (n) => (names.push(n), n),
    get: () => ({ fetch: (u, i) => obj.fetch(new Request(u, i)) }),
  };
  return { ...f, clock, obj, names, take: bindingDailyLimiter(binding, limits) };
}

describe('deployed proxy: who may call', () => {
  it.each([
    ['another extension', `chrome-extension://${'b'.repeat(32)}`],
    ['an ID that only starts the same', `chrome-extension://${ID}x`],
    ['a website', 'https://evil.example'],
    ['a website that mentions the ID', `https://${ID}.evil.example`],
    ['a "null" origin', 'null'],
    ['no origin', null],
  ])('refuses %s before any paid call', async (_l, origin) => {
    const daily = vi.fn(() => true);
    const { h, llm } = setup({ daily });
    const res = await h(post({ origin }));
    expect(res.status).toBe(403);
    expect(res.headers.get('access-control-allow-origin')).toBe('null');
    expect(llm).not.toHaveBeenCalled();
    expect(daily).not.toHaveBeenCalled();
  });

  it('answers the real extension', async () => {
    const { h } = setup();
    expect((await h(post())).status).toBe(200);
  });

  it('refuses everyone while the ID list is empty', async () => {
    const { h, llm } = setup({ allowedExtensionIds: [] });
    expect((await h(post())).status).toBe(403);
    expect(llm).not.toHaveBeenCalled();
  });

  it('makes no paid call without a daily counter', async () => {
    const { h, llm } = setup({ daily: undefined });
    expect((await h(post())).status).toBe(503);
    expect(llm).not.toHaveBeenCalled();
  });

  it.each([
    ['no ID list', { allowedExtensionIds: [] }, false],
    ['no counter', { daily: undefined }, false],
    ['everything set', {}, true],
  ])('health reports configured correctly: %s', async (_l, over, configured) => {
    const res = await setup(over).h(new Request('https://proxy.example/health'));
    expect(await res.json()).toEqual({ ok: true, configured });
  });
});

describe('local development', () => {
  it('needs no setup, but websites are still refused', async () => {
    const { h } = setup({ local: true, allowedExtensionIds: [], daily: undefined });
    expect((await h(post())).status).toBe(200);
    expect((await h(post({ origin: 'https://evil.example' }))).status).toBe(403);
  });

  it('only counts as local on this machine', async () => {
    const env = { OPENAI_API_KEY: 'test' };
    const status = async (url: string) => (await worker.fetch(post({ url, body: {} }), env)).status;
    // An empty body is refused with 400, which proves the caller check let it through.
    expect(await status('http://localhost:8787/hint')).toBe(400);
    expect(await status('http://127.0.0.1:8787/hint')).toBe(400);
    expect(await status('https://clippy-proxy.example.workers.dev/hint')).toBe(403);
    expect(await status('https://localhost.evil.example/hint')).toBe(403);
  });
});

describe('daily cap', () => {
  it('turns a valid request away with its own error, before the paid call', async () => {
    const { h, llm } = setup({ daily: () => false });
    const res = await h(post());
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'daily_limit' });
    expect(llm).not.toHaveBeenCalled();
  });

  it('bad requests and per-minute refusals use up nothing', async () => {
    const daily = vi.fn(() => true);
    await setup({ daily }).h(post({ body: { nope: 1 } }));
    await setup({ daily, limiter: () => false }).h(post());
    expect(daily).not.toHaveBeenCalled();
  });

  it('a forged origin cannot get past it, whatever address it uses', async () => {
    const c = counter({ total: 5, perIp: 3 });
    const { h, llm } = setup({ daily: c.take });
    for (let i = 0; i < 50; i++) await h(post({ ip: `10.0.0.${i}` }));
    expect(llm).toHaveBeenCalledTimes(5);
  });

  it('one network cannot use the whole allowance', async () => {
    const c = counter();
    const got = [];
    for (let i = 0; i < 5; i++) got.push(await c.take('1.2.3.4'));
    expect(got).toEqual([true, true, true, false, false]);
    expect(await c.take('5.6.7.8')).toBe(true);
    expect(c.data.get('total')).toBe(4); // refusals are not counted
  });

  it('calls at the same moment are counted one by one', async () => {
    const c = counter({ total: 5, perIp: 100 });
    const got = await Promise.all(Array.from({ length: 40 }, () => c.take('1.2.3.4')));
    expect(got.filter(Boolean)).toHaveLength(5);
  });

  it('starts again the next day with a new salt, and wipes the old counts', async () => {
    const c = counter({ total: 1, perIp: 1 });
    expect(await c.take('1.2.3.4')).toBe(true);
    const salt = c.data.get('salt');
    expect(c.alarms).toEqual([11 * DAY]);
    c.clock.now = 11 * DAY - 1;
    expect(await c.take('1.2.3.4')).toBe(false);
    c.clock.now = 11 * DAY;
    expect(await c.take('1.2.3.4')).toBe(true);
    expect(c.data.get('salt')).not.toBe(salt);
    await c.obj.alarm();
    expect(c.data.size).toBe(0);
  });

  it('uses one counter for everyone and never stores an address', async () => {
    const c = counter();
    await c.take('203.0.113.9');
    await c.take('2001:db8::1');
    expect(new Set(c.names)).toEqual(new Set(['global']));
    expect(JSON.stringify([...c.data])).not.toMatch(/203\.0\.113|2001:/);
  });

  it('makes no paid call when the counter is broken', async () => {
    const broken = (fetch: () => Promise<Response>): CounterBinding => ({
      idFromName: (n) => n,
      get: () => ({ fetch }),
    });
    const limits = DEFAULT_LIMITS;
    const down = bindingDailyLimiter(
      broken(() => Promise.reject(new Error('down'))),
      limits,
    );
    const odd = bindingDailyLimiter(
      broken(async () => new Response('oops')),
      limits,
    );
    expect(await down('1.2.3.4')).toBe(false);
    expect(await odd('1.2.3.4')).toBe(false);
  });

  it.each([
    ['1.2.3.4', '1.2.3.4'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
    ['2001:0db8:0001:0002::9', '2001:db8:1:2'],
    ['2001:db8::1', '2001:db8:0:0'],
    ['::1', '0:0:0:0'],
  ])('groups %s as %s', (ip, network) => {
    expect(networkOf(ip)).toBe(network);
  });

  it('reads limits, and falls back when they are missing or wrong', () => {
    expect(readLimits('50', '5')).toEqual({ total: 50, perIp: 5 });
    expect(readLimits('0', '0')).toEqual({ total: 0, perIp: 0 }); // an off switch
    for (const bad of [undefined, '', ' ', 'lots', '-1', '1.5', 'Infinity'])
      expect(readLimits(bad, bad)).toEqual(DEFAULT_LIMITS);
  });
});
