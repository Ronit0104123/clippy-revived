import { z } from 'zod';

// Wire format between the extension's background worker and this proxy.
// Kept in sync by hand with extension/src/shared/messages.ts (small on purpose).

export const MAX_CONTEXT_CHARS = 4000;
/** Keep equal to extension/src/shared/messages.ts. */
export const MAX_CODE_CHARS = 6000;
export const MAX_RUN_RESULT_CHARS = 1500;
/** Longest code block a reply may carry. Keep equal to extension/src/shared/messages.ts. */
export const MAX_RESPONSE_CODE_CHARS = 4000;
export const LanguageSchema = z.string().regex(/^[A-Za-z0-9+#._-]{1,30}$/);
const text = z.string().min(1).max(500);

export const HintResponseSchema = z.strictObject({
  hint: z.string().min(1).max(600),
  steps: z.array(text).min(2).max(4),
  /** What to light up on the page: a line of the user's code, and words from the problem. */
  line: z.number().int().min(1).max(9999).optional(),
  quote: z.string().min(1).max(200).optional(),
  /** Corrected or complete code. Only returned when the request set allowCode. */
  code: z.string().min(1).max(MAX_RESPONSE_CODE_CHARS).optional(),
});
export type HintResponse = z.infer<typeof HintResponseSchema>;

export const ProblemContextSchema = z.strictObject({
  difficulty: z.enum(['easy', 'medium', 'hard']).nullable(),
  minutes: z
    .number()
    .int()
    .min(0)
    .max(24 * 60),
  failedRuns: z.number().int().min(0).max(1000),
  practiceMode: z.enum(['practice', 'interview']),
});
export type ProblemContext = z.infer<typeof ProblemContextSchema>;

export const ProxyRequestSchema = z.strictObject({
  pageType: z.enum(['coding', 'article', 'video', 'generic']),
  contextText: z.string().min(1).max(MAX_CONTEXT_CHARS),
  code: z.string().min(1).max(MAX_CODE_CHARS).optional(),
  language: LanguageSchema.optional(),
  runResult: z.string().min(1).max(MAX_RUN_RESULT_CHARS).optional(),
  /** The user turned on code mode (set by the extension's background from stored settings). */
  allowCode: z.boolean().optional(),
  problem: ProblemContextSchema.optional(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  previous: z.array(z.string().min(1).max(600)).max(2).optional(),
});
export type ProxyRequest = z.infer<typeof ProxyRequestSchema>;

/** Code mode applies to coding pages only, and only when the request says the user turned it on. */
export const codeModeOn = (r: Pick<ProxyRequest, 'allowCode' | 'pageType'>): boolean =>
  r.allowCode === true && r.pageType === 'coding';

/** A reply may carry code only in code mode, and only at the walkthrough level. */
export const codeAllowedInReply = (
  r: Pick<ProxyRequest, 'allowCode' | 'pageType' | 'level'>,
): boolean => codeModeOn(r) && r.level === 3;

/** Drop the model's `code` unless this request allows it. We never rely on the model to obey. */
export function withoutDisallowedCode(
  r: Pick<ProxyRequest, 'allowCode' | 'pageType' | 'level'>,
  h: HintResponse,
): HintResponse {
  if (codeAllowedInReply(r) || h.code === undefined) return h;
  const { code: _dropped, ...rest } = h;
  void _dropped;
  return rest;
}
