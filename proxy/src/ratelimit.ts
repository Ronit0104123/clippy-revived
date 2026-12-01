// Fixed-window limiter: N requests per IP per window. In-memory per Worker isolate,
// which is best-effort on Cloudflare (isolates can differ). Fine for a hackathon;
// swap for the Workers Rate Limiting binding in production.

export function createRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { start: number; count: number }>();
  return function allow(key: string, now: number): boolean {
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
