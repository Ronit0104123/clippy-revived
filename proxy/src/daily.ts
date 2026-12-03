// A hard daily cap on paid calls. An extension's ID can be copied by anyone willing to write a
// script, so the cap is what protects the bill: no caller, real or fake, can go past it.

export type DailyLimits = { total: number; perIp: number };
/** true = this call may go ahead, and has been counted. */
export type DailyLimiter = (ip: string) => Promise<boolean> | boolean;

const DAY_MS = 86_400_000;
export const DEFAULT_LIMITS: DailyLimits = { total: 1000, perIp: 200 };

const positive = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v?.trim() && Number.isInteger(n) && n >= 0 ? n : fallback;
};
export const readLimits = (total?: string, perIp?: string): DailyLimits => ({
  total: positive(total, DEFAULT_LIMITS.total),
  perIp: positive(perIp, DEFAULT_LIMITS.perIp),
});

/** One home connection owns a whole IPv6 /64, so its addresses must share one count. */
export function networkOf(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head = '', tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(gap).fill('0'), ...right]
    .slice(0, 4)
    .map((p) => p.replace(/^0+(?=.)/, ''))
    .join(':');
}

/** The parts of a Durable Object's state used here. */
export type CounterState = {
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    deleteAll(): Promise<void>;
    setAlarm(at: number): Promise<void>;
  };
};

async function hash(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Durable Object: one instance counts for the whole service. Everything is wiped each UTC day. */
export class DailyCounter {
  constructor(
    private state: CounterState,
    _env?: unknown,
    private now: () => number = Date.now,
  ) {}

  async fetch(req: Request): Promise<Response> {
    const { ip, limits } = (await req.json()) as { ip: string; limits: DailyLimits };
    const allowed = await this.state.blockConcurrencyWhile(() => this.take(ip, limits));
    return Response.json({ allowed });
  }

  async alarm(): Promise<void> {
    await this.state.storage.deleteAll();
  }

  private async take(ip: string, limits: DailyLimits): Promise<boolean> {
    const { storage } = this.state;
    const day = Math.floor(this.now() / DAY_MS);
    let salt = await storage.get<string>('salt');
    if (!salt || (await storage.get<number>('day')) !== day) {
      await storage.deleteAll();
      salt = crypto.randomUUID();
      await storage.put('day', day);
      await storage.put('salt', salt);
      await storage.setAlarm((day + 1) * DAY_MS);
    }
    // The address itself is never stored.
    const key = `ip:${await hash(salt + networkOf(ip))}`;
    const total = (await storage.get<number>('total')) ?? 0;
    const mine = (await storage.get<number>(key)) ?? 0;
    if (total >= limits.total || mine >= limits.perIp) return false;
    await storage.put('total', total + 1);
    await storage.put(key, mine + 1);
    return true;
  }
}

/** The shape of Cloudflare's Durable Object binding. */
export type CounterBinding = {
  idFromName(name: string): unknown;
  get(id: never): { fetch(url: string, init: RequestInit): Promise<Response> };
};

/** Fails closed: if the count can't be checked, no paid call is made. */
export function bindingDailyLimiter(binding: CounterBinding, limits: DailyLimits): DailyLimiter {
  return async (ip) => {
    try {
      const stub = binding.get(binding.idFromName('global') as never);
      const res = await stub.fetch('https://counter/', {
        method: 'POST',
        body: JSON.stringify({ ip, limits }),
      });
      return ((await res.json()) as { allowed?: unknown }).allowed === true;
    } catch {
      return false;
    }
  };
}
