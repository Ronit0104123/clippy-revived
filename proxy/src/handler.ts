import { ProviderError, type LLMProvider, type ProviderName } from './provider';
import { ProxyRequestSchema, withoutDisallowedCode } from './schema';
import type { DailyLimiter } from './daily';
import type { Limiter } from './ratelimit';

// Page text 4k + code 6k + run result 1.5k + hints, with JSON escaping and non-ASCII headroom.
export const MAX_BODY_BYTES = 32_000;

export type Deps = {
  provider: LLMProvider | null;
  /** Which vendor the router picked. /health shows the name only, never the key. */
  providerName?: ProviderName;
  now: () => number;
  /** Per-IP limiter (the Workers binding in production). */
  limiter: Limiter;
  /** Daily cap on paid calls. Required once deployed. */
  daily?: DailyLimiter;
  /** Extension IDs allowed to call /hint. Empty = refuse everyone, except in local dev. */
  allowedExtensionIds: string[];
  /** `wrangler dev` on this machine: any extension may call, and the daily cap is optional. */
  local: boolean;
  /** One structured line per request. Never receives page text or model output. */
  log?: (entry: LogEntry) => void;
  requestId?: () => string;
};

export type LogEntry = {
  id: string;
  status: number;
  ms: number;
  error?: string;
  pageType?: string;
  level?: number;
};

function originAllowed(origin: string | null, ids: string[], local: boolean): boolean {
  if (!origin?.startsWith('chrome-extension://')) return false;
  if (ids.length === 0) return local;
  return ids.includes(origin.slice('chrome-extension://'.length));
}

function corsHeaders(origin: string | null, allowed: boolean): Record<string, string> {
  return {
    'access-control-allow-origin': allowed ? (origin as string) : 'null',
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'origin',
  };
}

export function createHandler(deps: Deps) {
  const makeId = deps.requestId ?? (() => crypto.randomUUID());
  return async function handle(req: Request): Promise<Response> {
    const started = deps.now();
    const id = makeId();
    const origin = req.headers.get('origin');
    const allowed = originAllowed(origin, deps.allowedExtensionIds, deps.local);
    // Deployed without a list of callers or a spending cap: stay shut instead of open to all.
    const ready =
      deps.provider !== null &&
      (deps.local || (deps.allowedExtensionIds.length > 0 && deps.daily !== undefined));
    const meta: Partial<LogEntry> = {};
    const json = (status: number, body: unknown) => {
      if (status !== 204 && new URL(req.url).pathname === '/hint') {
        deps.log?.({
          id,
          status,
          ms: deps.now() - started,
          ...meta,
          ...(status >= 400 ? { error: (body as { error?: string }).error } : {}),
        });
      }
      return new Response(JSON.stringify(body), {
        status,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'x-request-id': id,
          ...corsHeaders(origin, allowed),
        },
      });
    };

    const url = new URL(req.url);
    if (req.method === 'OPTIONS')
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin, allowed),
      });
    if (req.method === 'GET' && url.pathname === '/health')
      return json(200, {
        ok: true,
        configured: ready,
        ...(deps.providerName ? { provider: deps.providerName } : {}),
      });
    if (req.method !== 'POST' || url.pathname !== '/hint') return json(404, { error: 'not_found' });

    // Stops other sites and extensions. A script outside a browser can still forge an origin,
    // which is why the per-minute limit and the daily cap below apply to every caller.
    if (!allowed) return json(403, { error: 'forbidden' });

    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    if (!(await deps.limiter(ip, deps.now()))) return json(429, { error: 'rate_limited' });
    if (!deps.provider || !ready) return json(503, { error: 'not_configured' });

    if (!(req.headers.get('content-type') ?? '').includes('application/json'))
      return json(415, { error: 'unsupported_media_type' });
    const declared = Number(req.headers.get('content-length') ?? 0);
    if (declared > MAX_BODY_BYTES) return json(413, { error: 'too_large' });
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
    meta.pageType = parsed.data.pageType;
    meta.level = parsed.data.level;

    // Counted only for valid requests, and before the paid call.
    if (deps.daily && !(await deps.daily(ip))) return json(429, { error: 'daily_limit' });

    try {
      // Belt and braces: the provider already drops `code` unless code mode is on.
      return json(200, withoutDisallowedCode(parsed.data, await deps.provider.hint(parsed.data)));
    } catch (e) {
      // Never echo upstream details or page text back.
      const status = e instanceof ProviderError && e.status === 429 ? 429 : 502;
      const code =
        status === 429
          ? 'rate_limited'
          : e instanceof ProviderError && e.status === 504
            ? 'timeout'
            : 'bad_response';
      return json(status, { error: code });
    }
  };
}
