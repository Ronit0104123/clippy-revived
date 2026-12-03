import { type ZodType } from 'zod';
import { ChatResponseSchema, HintResponseSchema, type HintError } from '../shared/messages';
import type { ChatOutcome, HintOutcome } from './router';

// Talks to the Cloudflare Worker. The only network code in the extension.

declare const __PROXY_URL__: string;
export const PROXY_URL: string = typeof __PROXY_URL__ === 'string' ? __PROXY_URL__ : '';

const TIMEOUT_MS = 20_000;

/** POST `body` to one proxy route and validate the reply with `schema`. */
async function post<T>(
  path: '/hint' | '/chat',
  body: string,
  schema: ZodType<T>,
  fetchFn: typeof fetch,
): Promise<{ ok: true; data: T } | { ok: false; error: HintError }> {
  if (!PROXY_URL) return { ok: false, error: 'not_configured' };
  let res: Response;
  try {
    res = await fetchFn(new URL(path, PROXY_URL), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, error: 'network' };
  }
  // 403: this build's extension ID is not on the proxy allowlist.
  if (res.status === 503 || res.status === 403) return { ok: false, error: 'not_configured' };
  if (!res.ok) {
    const code = await res
      .json()
      .then((j: unknown) => (j as { error?: unknown }).error)
      .catch(() => undefined);
    if (res.status === 429)
      return { ok: false, error: code === 'daily_limit' ? 'daily_limit' : 'rate_limited' };
    return { ok: false, error: code === 'timeout' ? 'timeout' : 'bad_response' };
  }
  const parsed = schema.safeParse(await res.json().catch(() => null));
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, error: 'bad_response' };
}

export async function sendToProxy(
  body: string,
  fetchFn: typeof fetch = fetch,
): Promise<HintOutcome> {
  const r = await post('/hint', body, HintResponseSchema, fetchFn);
  return r.ok ? { ok: true, hint: r.data } : r;
}

export async function sendChatToProxy(
  body: string,
  fetchFn: typeof fetch = fetch,
): Promise<ChatOutcome> {
  const r = await post('/chat', body, ChatResponseSchema, fetchFn);
  return r.ok ? { ok: true, chat: r.data } : r;
}

export async function checkProxy(fetchFn: typeof fetch = fetch) {
  if (!PROXY_URL) return { url: '', reachable: false, configured: false };
  try {
    const res = await fetchFn(new URL('/health', PROXY_URL), { signal: AbortSignal.timeout(5000) });
    const j = (await res.json()) as { configured?: unknown };
    return { url: PROXY_URL, reachable: res.ok, configured: j.configured === true };
  } catch {
    return { url: PROXY_URL, reachable: false, configured: false };
  }
}
