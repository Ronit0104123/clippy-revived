import { bindingDailyLimiter, readLimits, type CounterBinding } from './daily';
import { createHandler, type LogEntry } from './handler';
import { selectProvider } from './provider';
import { bindingLimiter, createRateLimiter, type RateLimitBinding } from './ratelimit';

export interface Env {
  /** Google AI Studio key. Worker secret in production, proxy/.dev.vars locally. */
  GEMINI_API_KEY?: string;
  /** Optional model id, e.g. a pinned version from ai.google.dev/gemini-api/docs/models. */
  GEMINI_MODEL?: string;
  /** OpenAI key, used only when GEMINI_API_KEY is not set. */
  OPENAI_API_KEY?: string;
  /** OpenAI model id. */
  OPENAI_MODEL?: string;
  /** Older name for OPENAI_MODEL, still read so existing .dev.vars files keep working. */
  MODEL?: string;
  /** Comma-separated Chrome extension IDs allowed to call /hint and /chat. */
  ALLOWED_EXTENSION_IDS?: string;
  /** Durable Object that counts paid calls per day (wrangler.toml). */
  DAILY_COUNTER?: CounterBinding;
  /** Most paid calls per UTC day, in total and for one network. */
  DAILY_LIMIT?: string;
  DAILY_LIMIT_PER_IP?: string;
  /** Workers Rate Limiting binding (wrangler.toml). Absent in local dev. */
  RATE_LIMITER?: RateLimitBinding;
  /** Separate, higher bucket for /chat. Absent in local dev. */
  CHAT_RATE_LIMITER?: RateLimitBinding;
}

const fallbackLimiter = createRateLimiter(10, 60_000);
const fallbackChatLimiter = createRateLimiter(30, 60_000);
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const log = (e: LogEntry) => console.log(JSON.stringify(e));

export { DailyCounter } from './daily';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    // Router: Gemini if its key is set, else OpenAI if its key is set, else not configured.
    const selected = selectProvider(env);
    return createHandler({
      provider: selected?.provider ?? null,
      providerName: selected?.name,
      now: Date.now,
      limiter: env.RATE_LIMITER ? bindingLimiter(env.RATE_LIMITER) : fallbackLimiter,
      chatLimiter: env.CHAT_RATE_LIMITER
        ? bindingLimiter(env.CHAT_RATE_LIMITER)
        : fallbackChatLimiter,
      daily: env.DAILY_COUNTER
        ? bindingDailyLimiter(
            env.DAILY_COUNTER,
            readLimits(env.DAILY_LIMIT, env.DAILY_LIMIT_PER_IP),
          )
        : undefined,
      // Cloudflare routes by hostname, so a deployed worker never sees these names.
      local: LOCAL.has(new URL(req.url).hostname),
      allowedExtensionIds: (env.ALLOWED_EXTENSION_IDS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      log,
    })(req);
  },
};
