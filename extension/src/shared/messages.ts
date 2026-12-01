import { z } from 'zod';

// Single source of truth for every message crossing popup ⇄ background ⇄ content.
// Names follow .kiro/specs/design.md. All objects are strict: unknown keys are rejected.

export const MAX_CONTEXT_CHARS = 4000;
const shortText = z.string().min(1).max(500);

export const PageTypeSchema = z.enum(['coding', 'article', 'video', 'generic']);
export type PageType = z.infer<typeof PageTypeSchema>;

export const StruggleScoreSchema = z.strictObject({
  pageType: PageTypeSchema,
  score: z.number().finite().min(0),
  evidence: z.array(shortText).max(20),
});
export type StruggleScore = z.infer<typeof StruggleScoreSchema>;

export const HintRequestSchema = z.strictObject({
  consent: z.literal(true),
  host: z.string().min(1).max(253),
  pageType: PageTypeSchema,
  contextText: z.string().min(1).max(MAX_CONTEXT_CHARS),
});
export type HintRequest = z.infer<typeof HintRequestSchema>;

export const HintResponseSchema = z.strictObject({
  questions: z.array(shortText).min(1).max(2),
  steps: z.array(shortText).min(3).max(5),
});
export type HintResponse = z.infer<typeof HintResponseSchema>;

export const FeedbackActionSchema = z.enum(['biggerHint', 'no', 'snooze', 'neverThisSite']);

export const MessageSchema = z.discriminatedUnion('type', [
  // popup ⇄ background
  z.strictObject({ type: z.literal('getStatus') }),
  z.strictObject({ type: z.literal('setEnabled'), enabled: z.boolean() }),
  // content → background
  z.strictObject({ type: z.literal('struggleDetected'), score: StruggleScoreSchema }),
  z.strictObject({ type: z.literal('hintRequest'), payload: HintRequestSchema }),
  z.strictObject({ type: z.literal('feedback'), action: FeedbackActionSchema }),
]);
export type Message = z.infer<typeof MessageSchema>;
export type MessageType = Message['type'];

export const StatusSchema = z.strictObject({ enabled: z.boolean() });
export type Status = z.infer<typeof StatusSchema>;

// Every reply from the background is a Result; callers validate it too.
export const ResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), status: StatusSchema.optional() }),
  z.strictObject({ ok: z.literal(false), error: z.string().max(200) }),
]);
export type Result = z.infer<typeof ResultSchema>;

/** Which sender contexts may send each message type. */
export const ALLOWED_SENDERS: Record<MessageType, ReadonlyArray<'popup' | 'content'>> = {
  getStatus: ['popup', 'content'],
  setEnabled: ['popup'],
  struggleDetected: ['content'],
  hintRequest: ['content'],
  feedback: ['content'],
};
