import { z } from 'zod';

// Wire format between the extension's background worker and this proxy.
// Kept in sync by hand with extension/src/shared/messages.ts (small on purpose).

export const MAX_CONTEXT_CHARS = 4000;
const text = z.string().min(1).max(500);

export const HintResponseSchema = z.strictObject({
  hint: z.string().min(1).max(600),
  steps: z.array(text).min(2).max(4),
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
  problem: ProblemContextSchema.optional(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  previous: z.array(z.string().min(1).max(600)).max(2).optional(),
});
export type ProxyRequest = z.infer<typeof ProxyRequestSchema>;
