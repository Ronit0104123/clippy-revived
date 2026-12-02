// Rate limiting. In production the Workers Rate Limiting binding is used: it is
// shared across isolates in a location. The in-memory limiter is the fallback for
// local dev and tests (per isolate, best-effort).

export type Limiter = (key: string, now: number) => Promise<boolean> | boolean;

/** Fixed-window limiter: `limit` requests per key per window, in this isolate only. */
export function createRateLimiter(limit: number, windowMs: number): Limiter {
  const hits = new Map<string, { start: number; count: number }>();
  return function allow(key, now) {
    if (hits.size > 10_000) hits.clear(); // memory guard
    const h = hits.get(key);
    if (!h || now - h.start >= windowMs) {
      hits.set(key, { start: now, count: 1 });
      return true;
    }
    h.count++;
    return h.count <= limit;
  };
}

/** The shape of Cloudflare's `ratelimits` binding. */
export type RateLimitBinding = { limit(o: { key: string }): Promise<{ success: boolean }> };

export function bindingLimiter(binding: RateLimitBinding): Limiter {
  return async (key) => {
    try {
      return (await binding.limit({ key })).success;
    } catch {
      return true; // fail open: the limiter must not take the service down
    }
  };
}
