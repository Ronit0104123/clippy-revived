import { createHandler, type LogEntry } from './handler';
import { OpenAIProvider } from './provider';
import { bindingLimiter, createRateLimiter, type RateLimitBinding } from './ratelimit';

export interface Env {
  OPENAI_API_KEY?: string;
  MODEL?: string;
  /** Comma-separated Chrome extension IDs allowed to call /hint. */
  ALLOWED_EXTENSION_IDS?: string;
  /** Workers Rate Limiting binding (wrangler.toml). Absent in local dev. */
  RATE_LIMITER?: RateLimitBinding;
}

const fallbackLimiter = createRateLimiter(10, 60_000);
const log = (e: LogEntry) => console.log(JSON.stringify(e));

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const provider = env.OPENAI_API_KEY
      ? new OpenAIProvider(env.OPENAI_API_KEY, env.MODEL || 'gpt-4o-mini')
      : null;
    return createHandler({
      provider,
      now: Date.now,
      limiter: env.RATE_LIMITER ? bindingLimiter(env.RATE_LIMITER) : fallbackLimiter,
      allowedExtensionIds: (env.ALLOWED_EXTENSION_IDS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      log,
    })(req);
  },
};
