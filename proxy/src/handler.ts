import { ProviderError, type LLMProvider, type ProviderName } from './provider';
import {
  ChatRequestSchema,
  ProxyRequestSchema,
  withoutDisallowedChatCode,
  withoutDisallowedCode,
} from './schema';
import type { Limiter } from './ratelimit';

// Page text 4k + code 6k + run result 1.5k + hints, with JSON escaping and non-ASCII headroom.
export const MAX_BODY_BYTES = 32_000;
// Chat adds up to 10 turns of 1k each on top of that context.
export const MAX_CHAT_BODY_BYTES = 64_000;

/** The two POST routes. Each has its own body limit and its own rate-limit bucket. */
const ROUTES = {
  '/hint': { name: 'hint', maxBytes: MAX_BODY_BYTES },
  '/chat': { name: 'chat', maxBytes: MAX_CHAT_BODY_BYTES },
} as const;

export type Deps = {
  provider: LLMProvider | null;
  /** Which vendor the router picked. /health shows the name only, never the key. */
  providerName?: ProviderName;
  now: () => number;
  /** Per-IP limiter for /hint (the Workers binding in production). */
  limiter: Limiter;
  /** Per-IP limiter for /chat: a conversation sends more often than hints do. Defaults to `limiter`. */
  chatLimiter?: Limiter;
  /**
   * Extension IDs allowed to call /hint. Empty = any chrome-extension:// origin
   * (local dev). Set ALLOWED_EXTENSION_IDS in production.
   */
  allowedExtensionIds: string[];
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
  /** Set for /chat only. */
  route?: 'chat';
};

function originAllowed(origin: string | null, ids: string[]): boolean {
  if (!origin?.startsWith('chrome-extension://')) return false;
  if (ids.length === 0) return true;
  return ids.includes(origin.slice('chrome-extension://'.length));
}

function corsHeaders(origin: string | null, ids: string[]): Record<string, string> {
  return {
    'access-control-allow-origin': originAllowed(origin, ids) ? (origin as string) : 'null',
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
    const meta: Partial<LogEntry> = {};
    const json = (status: number, body: unknown) => {
      if (status !== 204 && new URL(req.url).pathname in ROUTES) {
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
          ...corsHeaders(origin, deps.allowedExtensionIds),
        },
      });
    };

    const url = new URL(req.url);
    if (req.method === 'OPTIONS')
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin, deps.allowedExtensionIds),
      });
    if (req.method === 'GET' && url.pathname === '/health')
      return json(200, {
        ok: true,
        configured: deps.provider !== null,
        ...(deps.providerName ? { provider: deps.providerName } : {}),
      });
    const route = req.method === 'POST' ? ROUTES[url.pathname as keyof typeof ROUTES] : undefined;
    if (!route) return json(404, { error: 'not_found' });

    // Not a security boundary on its own (origins can be forged outside a browser),
    // but it stops other sites and extensions from using the service from a browser.
    if (deps.allowedExtensionIds.length && !originAllowed(origin, deps.allowedExtensionIds))
      return json(403, { error: 'forbidden' });

    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    const limiter = route.name === 'chat' ? (deps.chatLimiter ?? deps.limiter) : deps.limiter;
    if (!(await limiter(ip, deps.now()))) return json(429, { error: 'rate_limited' });
    const provider = deps.provider;
    if (!provider) return json(503, { error: 'not_configured' });

    if (!(req.headers.get('content-type') ?? '').includes('application/json'))
      return json(415, { error: 'unsupported_media_type' });
    const declared = Number(req.headers.get('content-length') ?? 0);
    if (declared > route.maxBytes) return json(413, { error: 'too_large' });
    const raw = await req.text();
    if (raw.length > route.maxBytes) return json(413, { error: 'too_large' });
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(400, { error: 'bad_request' });
    }

    // Validate, then ask the model. Upstream detail and page text are never echoed back.
    const answer = async (call: () => Promise<unknown>) => {
      try {
        return json(200, await call());
      } catch (e) {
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

    if (route.name === 'chat') {
      const parsed = ChatRequestSchema.safeParse(body);
      if (!parsed.success) return json(400, { error: 'bad_request' });
      meta.pageType = 'coding';
      meta.route = 'chat';
      // Belt and braces: the provider already drops `code` unless the user turned on code mode.
      return answer(async () =>
        withoutDisallowedChatCode(parsed.data, await provider.chat(parsed.data)),
      );
    }

    const parsed = ProxyRequestSchema.safeParse(body);
    if (!parsed.success) return json(400, { error: 'bad_request' });
    meta.pageType = parsed.data.pageType;
    meta.level = parsed.data.level;
    // Belt and braces: the provider already drops `code` unless code mode is on.
    return answer(async () => withoutDisallowedCode(parsed.data, await provider.hint(parsed.data)));
  };
}
