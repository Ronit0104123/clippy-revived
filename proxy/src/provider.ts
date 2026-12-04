import {
  ChatResponseSchema,
  codeAllowedInReply,
  HintResponseSchema,
  MAX_CHAT_REPLY_CHARS,
  MAX_RESPONSE_CODE_CHARS,
  type ChatRequest,
  type ChatResponse,
  type HintResponse,
  type ProxyRequest,
} from './schema';
import { buildChatMessages, buildMessages, pseudocodeAllowed } from './prompt';

// The one place that knows about the LLM vendor. Swap provider = new class here.

export interface LLMProvider {
  /** Which service answers: after one times out, the chain skips the rest of that kind. */
  readonly kind?: ProviderName;
  /** timeoutMs: how long to wait for the upstream reply (default UPSTREAM_TIMEOUT_MS). */
  hint(req: ProxyRequest, timeoutMs?: number): Promise<HintResponse>;
  /** A conversation turn about the current problem (see buildChatMessages). */
  chat(req: ChatRequest, timeoutMs?: number): Promise<ChatResponse>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
/** Stable alias that follows the newest Flash model. Pin a version with GEMINI_MODEL. */
export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
/**
 * Asked when the first Gemini model fails. Gemini counts its limits per model, so a second model
 * still has its own allowance when the first has used up its day. Set GEMINI_FALLBACK_MODEL to
 * change it, or to "none" to skip straight to OpenAI.
 */
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-flash-lite-latest';
/** Below the extension's 20 s timeout, so the user gets our error, not a hang. */
export const UPSTREAM_TIMEOUT_MS = 15_000;

/** Gemini's responseSchema: the OpenAPI subset, with upper-case type names. */
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['hint', 'steps'],
  properties: {
    hint: { type: 'STRING' },
    line: { type: 'INTEGER', nullable: true },
    quote: { type: 'STRING', nullable: true },
    steps: { type: 'ARRAY', items: { type: 'STRING' } },
  },
};

/** The `code` field is only offered to the model when code mode is on. */
export function geminiSchema(codeMode: boolean) {
  return codeMode
    ? {
        ...RESPONSE_SCHEMA,
        properties: { ...RESPONSE_SCHEMA.properties, code: { type: 'STRING' } },
      }
    : RESPONSE_SCHEMA;
}

const CHAT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['reply'],
  properties: { reply: { type: 'STRING' } },
};

export function geminiChatSchema(codeMode: boolean) {
  return codeMode
    ? {
        ...CHAT_RESPONSE_SCHEMA,
        properties: { ...CHAT_RESPONSE_SCHEMA.properties, code: { type: 'STRING' } },
      }
    : CHAT_RESPONSE_SCHEMA;
}

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
};

/** Models often wrap code in a markdown fence even when told not to. */
function cleanCode(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const code = v
    .replace(/^\s*```[\w+#-]*[ \t]*\n/, '')
    .replace(/\n```\s*$/, '')
    .replace(/^\s*\n/, '')
    .trimEnd();
  // A cut-off block is worse than none: drop it rather than slice it.
  return code && code.length <= MAX_RESPONSE_CODE_CHARS ? code : undefined;
}

/**
 * Trim the model's output into our shape before strict validation. `code` is kept only when
 * code mode is on for this request: the model is not trusted to leave it out.
 */
export function normalise(raw: unknown, allowCode = false): HintResponse {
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
    ...(Number.isInteger(obj.line) && (obj.line as number) >= 1 && (obj.line as number) <= 9999
      ? { line: obj.line }
      : {}),
    ...(typeof obj.quote === 'string' && obj.quote.trim() && obj.quote.trim().length <= 200
      ? { quote: obj.quote.trim() }
      : {}),
    ...(allowCode && cleanCode(obj.code) ? { code: cleanCode(obj.code) } : {}),
  });
  if (!parsed.success) throw new ProviderError('model returned an unusable shape', 502);
  return parsed.data;
}

/** The longest pseudocode block a chat reply may carry. */
export const MAX_PSEUDOCODE_CHARS = 1000;

/**
 * Without code mode, a reply is prose. The one fenced block that may stay is the pseudocode block,
 * and only once `pseudocode` is allowed; every other fence (or a cut-off one) is removed, whatever
 * the model was told. Code mode is left alone: its code travels in `code`.
 */
export function limitFences(reply: string, pseudocode: boolean): string {
  let kept = 0;
  const out = reply.replace(/```[^\n]*\n?([\s\S]*?)```/g, (whole, body: string) => {
    if (!pseudocode || kept >= 1 || body.length > MAX_PSEUDOCODE_CHARS) return '';
    kept++;
    return whole;
  });
  // Whatever fences are left come in pairs, unless one was cut off: that last opening is dropped.
  const odd = (out.match(/```/g) ?? []).length % 2 === 1;
  return (odd ? out.slice(0, out.lastIndexOf('```')) : out).replace(/\n{3,}/g, '\n\n').trim();
}

/** Same for a chat reply: trim, keep `code` only when allowed, then validate strictly. */
export function normaliseChat(raw: unknown, allowCode = false, pseudocode = false): ChatResponse {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const code = allowCode ? cleanCode(obj.code) : undefined;
  const text = typeof obj.reply === 'string' ? obj.reply : '';
  const parsed = ChatResponseSchema.safeParse({
    // Cut first, so a fence the cut leaves open is removed rather than shown.
    reply: (allowCode
      ? text.slice(0, MAX_CHAT_REPLY_CHARS)
      : limitFences(text.slice(0, MAX_CHAT_REPLY_CHARS), pseudocode)
    ).trim(),
    ...(code ? { code } : {}),
  });
  if (!parsed.success) throw new ProviderError('model returned an unusable shape', 502);
  return parsed.data;
}

/** The error a failed upstream call becomes. Never carries request or response content. */
function upstreamFailure(e: unknown): ProviderError {
  const timedOut = (e as Error)?.name === 'TimeoutError';
  console.error(`upstream ${timedOut ? 'timeout' : 'network error'}`);
  return new ProviderError(
    timedOut ? 'upstream timeout' : 'upstream unreachable',
    timedOut ? 504 : 502,
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('model returned invalid JSON', 502);
  }
}

export class GeminiProvider implements LLMProvider {
  readonly kind = 'gemini';
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    // Wrapped: calling a detached `fetch` as a method throws "Illegal invocation" in Workers.
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  /** One generateContent call. Returns the model's JSON text. Shared by hint and chat. */
  private async generate(
    system: string,
    contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
    config: { maxOutputTokens: number; responseSchema: object },
    timeoutMs = UPSTREAM_TIMEOUT_MS,
  ): Promise<string> {
    let res: Response;
    try {
      res = await this.fetchFn(`${GEMINI_BASE}/${encodeURIComponent(this.model)}:generateContent`, {
        method: 'POST',
        // The key travels in a header: URLs and query strings end up in logs.
        headers: { 'x-goog-api-key': this.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          generationConfig: {
            temperature: 0.4,
            // Headroom: a thinking model's reasoning tokens count against this limit too.
            maxOutputTokens: config.maxOutputTokens,
            responseMimeType: 'application/json',
            responseSchema: config.responseSchema,
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw upstreamFailure(e);
    }
    if (res.status === 429) throw new ProviderError('upstream rate limited', 429);
    if (!res.ok) {
      // Status + Google's error status only; never request or response content.
      const code = await res
        .json()
        .then((j) => (j as { error?: { status?: string } }).error?.status)
        .catch(() => undefined);
      console.error(`upstream ${res.status}${code ? ` (${code})` : ''}`);
      throw new ProviderError(`upstream error ${res.status}`, 502);
    }
    const body = (await res.json().catch(() => null)) as GeminiResponse | null;
    // Thinking models add "thought" parts: skip them, the JSON answer is in the other parts.
    const text = (body?.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('');
    if (!text) throw new ProviderError('empty model response', 502);
    return text;
  }

  async hint(req: ProxyRequest, timeoutMs?: number): Promise<HintResponse> {
    const [system, user] = buildMessages(req);
    const codeMode = codeAllowedInReply(req);
    const text = await this.generate(
      system?.content ?? '',
      [{ role: 'user', parts: [{ text: user?.content ?? '' }] }],
      { maxOutputTokens: codeMode ? 4096 : 2048, responseSchema: geminiSchema(codeMode) },
      timeoutMs,
    );
    return normalise(parseJson(text), codeMode);
  }

  async chat(req: ChatRequest, timeoutMs?: number): Promise<ChatResponse> {
    const { system, turns } = buildChatMessages(req);
    const codeMode = req.allowCode === true;
    const text = await this.generate(
      system,
      turns.map((t) => ({
        role: t.role === 'assistant' ? ('model' as const) : ('user' as const),
        parts: [{ text: t.content }],
      })),
      { maxOutputTokens: codeMode ? 4096 : 3072, responseSchema: geminiChatSchema(codeMode) },
      timeoutMs,
    );
    return normaliseChat(parseJson(text), codeMode, pseudocodeAllowed(req));
  }
}

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
export const DEFAULT_OPENAI_MODEL = 'gpt-5.4-mini';

const OPENAI_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['hint', 'steps', 'line', 'quote'],
  properties: {
    hint: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
    line: { type: ['integer', 'null'] },
    quote: { type: ['string', 'null'] },
  },
};

/** Strict mode wants every property required, so `code` is required-but-nullable when offered. */
export function openAISchema(codeMode: boolean) {
  return codeMode
    ? {
        ...OPENAI_SCHEMA,
        required: [...OPENAI_SCHEMA.required, 'code'],
        properties: { ...OPENAI_SCHEMA.properties, code: { type: ['string', 'null'] } },
      }
    : OPENAI_SCHEMA;
}

/**
 * Newer models (GPT-5 and the o-series) think before answering. They take max_completion_tokens,
 * which also covers that thinking, and they refuse a custom temperature. Older models get a
 * plain output cap: chat replies run longer than hints.
 */
export function openAILimits(model: string, withCode: boolean, kind: 'hint' | 'chat' = 'hint') {
  if (/^(gpt-5|o\d)/.test(model))
    return { max_completion_tokens: withCode ? 6000 : 4000, reasoning_effort: 'low' };
  if (kind === 'chat') return { temperature: 0.4, max_tokens: withCode ? 2200 : 900 };
  return { temperature: 0.4, max_tokens: withCode ? 1800 : 600 };
}

const OPENAI_CHAT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply'],
  properties: { reply: { type: 'string' } },
};

export function openAIChatSchema(codeMode: boolean) {
  return codeMode
    ? {
        ...OPENAI_CHAT_SCHEMA,
        required: ['reply', 'code'],
        properties: { ...OPENAI_CHAT_SCHEMA.properties, code: { type: ['string', 'null'] } },
      }
    : OPENAI_CHAT_SCHEMA;
}
export class OpenAIProvider implements LLMProvider {
  readonly kind = 'openai';
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    // Wrapped: calling a detached `fetch` as a method throws "Illegal invocation" in Workers.
    private readonly fetchFn: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  /** One chat-completions call. Returns the model's JSON text. Shared by hint and chat. */
  private async complete(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    config: { limits: ReturnType<typeof openAILimits>; name: string; schema: object },
    timeoutMs = UPSTREAM_TIMEOUT_MS,
  ): Promise<string> {
    let res: Response;
    try {
      res = await this.fetchFn(OPENAI_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages,
          ...config.limits,
          response_format: {
            type: 'json_schema',
            json_schema: { name: config.name, strict: true, schema: config.schema },
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw upstreamFailure(e);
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
    return content;
  }

  async hint(req: ProxyRequest, timeoutMs?: number): Promise<HintResponse> {
    const codeMode = codeAllowedInReply(req);
    const content = await this.complete(
      buildMessages(req),
      { limits: openAILimits(this.model, codeMode), name: 'hint', schema: openAISchema(codeMode) },
      timeoutMs,
    );
    return normalise(parseJson(content), codeMode);
  }

  async chat(req: ChatRequest, timeoutMs?: number): Promise<ChatResponse> {
    const { system, turns } = buildChatMessages(req);
    const codeMode = req.allowCode === true;
    const content = await this.complete(
      [{ role: 'system', content: system }, ...turns],
      {
        limits: openAILimits(this.model, codeMode, 'chat'),
        name: 'chat',
        schema: openAIChatSchema(codeMode),
      },
      timeoutMs,
    );
    return normaliseChat(parseJson(content), codeMode, pseudocodeAllowed(req));
  }
}

export type ProviderName = 'gemini' | 'openai';

/** The whole chain must answer before the extension gives up at 20 s. */
export const CHAIN_BUDGET_MS = 18_000;
/** Longest wait for any provider that has another one behind it. */
export const TRY_MS = 9_000;
/** Not worth starting a call with less time than this left. */
export const MIN_TRY_MS = 3_000;

/**
 * Tries each provider in turn: when one fails for any reason (quota, outage, timeout, a reply
 * that doesn't parse), the next is asked the same thing, all within CHAIN_BUDGET_MS. A provider
 * that has another one behind it waits at most TRY_MS. After a timeout the chain skips the rest
 * of that kind: a second model of a slow service is likely slow too. Nothing about the request
 * is logged.
 */
export class FallbackProvider implements LLMProvider {
  readonly kind?: ProviderName;
  constructor(
    private readonly chain: LLMProvider[],
    private readonly now: () => number = Date.now,
  ) {
    this.kind = chain[0]?.kind;
  }

  private async either<T>(call: (p: LLMProvider, timeoutMs: number) => Promise<T>): Promise<T> {
    const start = this.now();
    let last: unknown;
    let slow: ProviderName | null = null;
    for (const [i, p] of this.chain.entries()) {
      if (slow && p.kind === slow) continue;
      const left = CHAIN_BUDGET_MS - (this.now() - start);
      if (i > 0) {
        if (left < MIN_TRY_MS) break;
        const status = last instanceof ProviderError ? last.status : 'error';
        console.warn(`provider failed (${status}), trying provider ${i + 1}`);
      }
      const behind = this.chain.slice(i + 1).some((q) => !slow || q.kind !== slow);
      try {
        return await call(p, behind ? Math.min(TRY_MS, left) : left);
      } catch (e) {
        last = e;
        if (e instanceof ProviderError && e.status === 504) slow = p.kind ?? null;
      }
    }
    throw last;
  }

  hint(req: ProxyRequest): Promise<HintResponse> {
    return this.either((p, ms) => p.hint(req, ms));
  }

  chat(req: ChatRequest): Promise<ChatResponse> {
    return this.either((p, ms) => p.chat(req, ms));
  }
}

/** What the router reads from the environment. Blank values count as unset. */
export type ProviderEnv = {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Second Gemini model, tried when the first fails. "none" turns it off. */
  GEMINI_FALLBACK_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  /** Older name for OPENAI_MODEL, still read so existing .dev.vars files keep working. */
  MODEL?: string;
};

/**
 * The router: Gemini when its key is set, otherwise OpenAI when its key is set, otherwise null
 * (the handler then answers 503 not_configured). With a Gemini key, a second Gemini model stands
 * behind the first, and OpenAI behind both when its key is set too.
 */
export function selectProvider(
  env: ProviderEnv,
  fetchFn?: typeof fetch,
): { name: ProviderName; fallback?: ProviderName; provider: LLMProvider } | null {
  const openai = env.OPENAI_API_KEY
    ? new OpenAIProvider(
        env.OPENAI_API_KEY,
        env.OPENAI_MODEL || env.MODEL || DEFAULT_OPENAI_MODEL,
        fetchFn,
      )
    : null;
  if (env.GEMINI_API_KEY) {
    const model = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
    const backup = env.GEMINI_FALLBACK_MODEL || DEFAULT_GEMINI_FALLBACK_MODEL;
    const chain: LLMProvider[] = [new GeminiProvider(env.GEMINI_API_KEY, model, fetchFn)];
    if (backup !== 'none' && backup !== model)
      chain.push(new GeminiProvider(env.GEMINI_API_KEY, backup, fetchFn));
    if (openai) chain.push(openai);
    const provider = chain.length > 1 ? new FallbackProvider(chain) : chain[0]!;
    return { name: 'gemini', ...(openai ? { fallback: 'openai' as const } : {}), provider };
  }
  if (openai) return { name: 'openai', provider: openai };
  return null;
}
