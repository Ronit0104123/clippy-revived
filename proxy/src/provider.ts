import { HintResponseSchema, type HintResponse, type ProxyRequest } from './schema';
import { buildMessages } from './prompt';

// The one place that knows about the LLM vendor. Swap provider = new class here.

export interface LLMProvider {
  hint(req: ProxyRequest): Promise<HintResponse>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
/** Below the extension's 20 s timeout, so the user gets our error, not a hang. */
export const UPSTREAM_TIMEOUT_MS = 15_000;

const JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['hint', 'steps'],
  properties: {
    hint: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
  },
};

/** Trim the model's output into our shape before strict validation. */
export function normalise(raw: unknown): HintResponse {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const clean = (v: unknown, max: number) =>
    (Array.isArray(v) ? v : [])
      .filter((x): x is string => typeof x === 'string')
      .map((x) => x.trim().slice(0, 500))
      .filter(Boolean)
      .slice(0, max);
  const parsed = HintResponseSchema.safeParse({
    hint: typeof obj.hint === 'string' ? obj.hint.trim().slice(0, 600) : '',
    steps: clean(obj.steps, 4),
  });
  if (!parsed.success) throw new ProviderError('model returned an unusable shape', 502);
  return parsed.data;
}

export class OpenAIProvider implements LLMProvider {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    // Wrapped: calling a detached `fetch` as a method throws "Illegal invocation" in Workers.
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async hint(req: ProxyRequest): Promise<HintResponse> {
    let res: Response;
    try {
      res = await this.fetchFn(OPENAI_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages: buildMessages(req),
          temperature: 0.4,
          max_tokens: 500,
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'hint', strict: true, schema: JSON_SCHEMA },
          },
        }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (e) {
      const timedOut = (e as Error)?.name === 'TimeoutError';
      console.error(`upstream ${timedOut ? 'timeout' : 'network error'}`);
      throw new ProviderError(
        timedOut ? 'upstream timeout' : 'upstream unreachable',
        timedOut ? 504 : 502,
      );
    }
    if (res.status === 429) throw new ProviderError('upstream rate limited', 429);
    if (!res.ok) {
      // Status + OpenAI's error code only; never request or response content.
      const code = await res
        .json()
        .then((j) => {
          const e = (j as { error?: { code?: string; type?: string } }).error;
          return e?.code ?? e?.type;
        })
        .catch(() => undefined);
      console.error(`upstream ${res.status}${code ? ` (${code})` : ''}`);
      throw new ProviderError(`upstream error ${res.status}`, 502);
    }
    const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = body.choices?.[0]?.message?.content;
    if (!content) throw new ProviderError('empty model response', 502);
    try {
      return normalise(JSON.parse(content));
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new ProviderError('model returned invalid JSON', 502);
    }
  }
}
