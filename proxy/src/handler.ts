import { ProviderError, type LLMProvider } from './provider';
import { ProxyRequestSchema } from './schema';
import { createRateLimiter } from './ratelimit';

const MAX_BODY_BYTES = 16_000;

export type Deps = { provider: LLMProvider | null; now: () => number };

const limiter = createRateLimiter(10, 60_000);

function cors(origin: string | null): Record<string, string> {
  // Only browser extensions may call this from a browser context.
  const allowed = origin?.startsWith('chrome-extension://') ? origin : 'null';
  return {
    'access-control-allow-origin': allowed,
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'origin',
  };
}

export function createHandler(deps: Deps, allow = limiter) {
  return async function handle(req: Request): Promise<Response> {
    const origin = req.headers.get('origin');
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...cors(origin) },
      });

    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (req.method === 'GET' && url.pathname === '/health')
      return json(200, { ok: true, configured: deps.provider !== null });
    if (req.method !== 'POST' || url.pathname !== '/hint') return json(404, { error: 'not_found' });

    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    if (!allow(ip, deps.now())) return json(429, { error: 'rate_limited' });
    if (!deps.provider) return json(503, { error: 'not_configured' });

    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return json(413, { error: 'too_large' });
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: 'bad_request' });
    }
    const parsed = ProxyRequestSchema.safeParse(body);
    if (!parsed.success) return json(400, { error: 'bad_request' });

    try {
      return json(200, await deps.provider.hint(parsed.data));
    } catch (e) {
      // Never echo upstream details or page text back; no content logging.
      if (!(e instanceof ProviderError))
        console.error(`provider failure: ${(e as Error)?.name ?? 'unknown'}`);
      const status = e instanceof ProviderError && e.status === 429 ? 429 : 502;
      return json(status, { error: status === 429 ? 'rate_limited' : 'bad_response' });
    }
  };
}
