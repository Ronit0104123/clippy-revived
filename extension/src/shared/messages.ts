import { z } from 'zod';

// Single source of truth for every message crossing popup ⇄ background ⇄ content.
// Names follow docs/ARCHITECTURE.md. All objects are strict: unknown keys are rejected.

export const MAX_CONTEXT_CHARS = 4000;
/** The user's code, line-numbered, sent in its own field. Keep equal to proxy/src/schema.ts. */
export const MAX_CODE_CHARS = 6000;
/** The latest run result (failing input, expected, actual, error). Keep equal to the proxy. */
export const MAX_RUN_RESULT_CHARS = 1500;
/** An editor language id such as "python3" or "c++". Short, no spaces: it goes into a prompt. */
export const LanguageSchema = z.string().regex(/^[A-Za-z0-9+#._-]{1,30}$/);
const shortText = z.string().min(1).max(500);
const host = z.string().min(1).max(253);

export const PageTypeSchema = z.enum(['coding', 'article', 'video', 'generic']);
export type PageType = z.infer<typeof PageTypeSchema>;

export const StruggleScoreSchema = z.strictObject({
  pageType: PageTypeSchema,
  score: z.number().finite().min(0),
  evidence: z.array(shortText).max(20),
});
export type StruggleScore = z.infer<typeof StruggleScoreSchema>;

/** Longest code block a reply may carry. Keep equal to proxy/src/schema.ts. */
export const MAX_RESPONSE_CODE_CHARS = 4000;
/** Chat limits. Keep equal to proxy/src/schema.ts. */
export const MAX_CHAT_TURNS = 10;
export const MAX_CHAT_TEXT_CHARS = 1000;
export const MAX_CHAT_REPLY_CHARS = 2000;

export const HintResponseSchema = z.strictObject({
  hint: z.string().min(1).max(600),
  steps: z.array(shortText).min(2).max(4),
  /** What to light up on the page: a line of the user's code, and words from the problem. */
  line: z.number().int().min(1).max(9999).optional(),
  quote: z.string().min(1).max(200).optional(),
  /** Corrected or complete code. Only ever present when the user turned on code mode. */
  code: z.string().min(1).max(MAX_RESPONSE_CODE_CHARS).optional(),
});
export type HintResponse = z.infer<typeof HintResponseSchema>;

/** Hint ladder: 1 = nudge, 2 = approach, 3 = walkthrough (still no full code). */
export const HintLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type HintLevel = z.infer<typeof HintLevelSchema>;

export const DifficultySchema = z.enum(['easy', 'medium', 'hard']);
export const PracticeModeSchema = z.enum(['practice', 'interview']);
export const DisplaySchema = z.enum(['popup', 'side']);
/** The setting. Custom is one time for every problem; the hint service only hears practice. */
export const PracticeStyleSchema = z.enum(['practice', 'interview', 'custom']);
const CustomMinutesSchema = z.number().int().min(5).max(60);

/** What the model is told about the problem so the hint strength fits. */
export const ProblemContextSchema = z.strictObject({
  difficulty: DifficultySchema.nullable(),
  minutes: z
    .number()
    .int()
    .min(0)
    .max(24 * 60),
  failedRuns: z.number().int().min(0).max(1000),
  practiceMode: PracticeModeSchema,
});
export type ProblemContext = z.infer<typeof ProblemContextSchema>;

// Consent is not a field here: the background checks the stored per-site opt-in.
export const HintRequestSchema = z.strictObject({
  host,
  pageType: PageTypeSchema,
  contextText: z.string().min(1).max(MAX_CONTEXT_CHARS),
  /** Coding pages: the editor contents, redacted, every line numbered ("7: ..."). */
  code: z.string().min(1).max(MAX_CODE_CHARS).optional(),
  language: LanguageSchema.optional(),
  /** Coding pages: the latest failing run as shown on the page (input, expected, output, error). */
  runResult: z.string().min(1).max(MAX_RUN_RESULT_CHARS).optional(),
  problem: ProblemContextSchema.optional(),
  level: HintLevelSchema,
  /** Earlier hints for this problem, so the next level doesn't repeat them. */
  previous: z.array(z.string().min(1).max(600)).max(2).optional(),
});
export type HintRequest = z.infer<typeof HintRequestSchema>;

export const ChatTurnSchema = z.strictObject({
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1).max(MAX_CHAT_TEXT_CHARS),
});
export type ChatTurn = z.infer<typeof ChatTurnSchema>;

/**
 * A chat message from the content script. The same context as a hint (reused, not copied), plus
 * the conversation. Chat is for coding problems, so pageType can only be "coding". There is no
 * allowCode here either: the background adds it from stored settings.
 */
export const ChatRequestSchema = HintRequestSchema.omit({ level: true, previous: true })
  .extend({
    pageType: z.literal('coding'),
    messages: z.array(ChatTurnSchema).min(1).max(MAX_CHAT_TURNS),
  })
  .refine((r) => r.messages[r.messages.length - 1]?.role === 'user', {
    message: 'the last message must be from the user',
    path: ['messages'],
  });
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const ChatResponseSchema = z.strictObject({
  reply: z.string().min(1).max(MAX_CHAT_REPLY_CHARS),
  /** Corrected or complete code. Only ever present when the user turned on code mode. */
  code: z.string().min(1).max(MAX_RESPONSE_CODE_CHARS).optional(),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

/** Why a hint could not be fetched — each has its own UI state. */
export const HintErrorSchema = z.enum([
  'not_configured',
  'no_consent',
  'network',
  'timeout',
  'rate_limited',
  'daily_limit',
  'cooldown',
  'bad_response',
]);
export type HintError = z.infer<typeof HintErrorSchema>;

/** The exact request body that left the browser, for the transparency drawer. */
export const LastSentSchema = z.strictObject({
  at: z.number(),
  host,
  pageType: PageTypeSchema,
  /** 'hint' unless absent. A chat message has no level. */
  kind: z.enum(['hint', 'chat']).optional(),
  level: HintLevelSchema.optional(),
  body: z.string().max(64_000),
});
export type LastSent = z.infer<typeof LastSentSchema>;

export const SensitivitySchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
export type Sensitivity = z.infer<typeof SensitivitySchema>;

export const FeedbackActionSchema = z.enum([
  'helpful',
  'biggerHint',
  'notNow',
  'notHelpful',
  'snooze',
  'neverThisSite',
]);
export type FeedbackAction = z.infer<typeof FeedbackActionSchema>;

export const MessageSchema = z.discriminatedUnion('type', [
  // popup or content → background
  z.strictObject({ type: z.literal('getStatus'), host: host.optional() }),
  // popup → background
  z.strictObject({ type: z.literal('setEnabled'), enabled: z.boolean() }),
  z.strictObject({ type: z.literal('setDebug'), enabled: z.boolean() }),
  z.strictObject({ type: z.literal('setSnooze'), on: z.boolean() }),
  z.strictObject({ type: z.literal('setSuppressed'), host, suppressed: z.boolean() }),
  z.strictObject({ type: z.literal('setSensitivity'), level: SensitivitySchema }),
  z.strictObject({ type: z.literal('setPracticeMode'), mode: PracticeStyleSchema }),
  z.strictObject({ type: z.literal('setCustomMinutes'), minutes: CustomMinutesSchema }),
  z.strictObject({ type: z.literal('setShowTimer'), on: z.boolean() }),
  // Code mode: replies may include full code. Popup only: a page can never turn it on.
  z.strictObject({ type: z.literal('setAllowCode'), allowed: z.boolean() }),
  z.strictObject({ type: z.literal('setDisplay'), display: DisplaySchema }),
  z.strictObject({ type: z.literal('setNotes'), on: z.boolean() }),
  // popup names the host; content may only change its own tab's host
  z.strictObject({ type: z.literal('setAutoHints'), host: host.optional(), allowed: z.boolean() }),
  z.strictObject({ type: z.literal('resetLearning') }),
  z.strictObject({ type: z.literal('getLastSent') }),
  z.strictObject({ type: z.literal('clearData') }),
  z.strictObject({ type: z.literal('checkProxy') }),

  // content → background
  z.strictObject({ type: z.literal('struggleDetected'), score: StruggleScoreSchema }),
  z.strictObject({ type: z.literal('hintRequest'), payload: HintRequestSchema }),
  z.strictObject({ type: z.literal('chatRequest'), payload: ChatRequestSchema }),
  z.strictObject({
    type: z.literal('feedback'),
    action: FeedbackActionSchema,
    pageType: PageTypeSchema,
  }),
]);
export type Message = z.infer<typeof MessageSchema>;
export type MessageType = Message['type'];

export const ScaleSchema = z.strictObject({
  coding: z.number(),
  article: z.number(),
  video: z.number(),
  generic: z.number(),
});

/** What popup/content need to know, computed for one host. */
export const StatusSchema = z.strictObject({
  enabled: z.boolean(),
  debug: z.boolean(),
  snoozedUntil: z.number().nullable(),
  suppressed: z.boolean(),
  scale: ScaleSchema,
  sensitivity: SensitivitySchema,
  practiceMode: PracticeStyleSchema,
  customMinutes: CustomMinutesSchema,
  showTimer: z.boolean(),
  /** Code mode is on: replies may include full code. */
  allowCode: z.boolean(),
  display: DisplaySchema,
  /** Mistake notes are kept (on this device only). */
  notes: z.boolean(),
  blockedHosts: z.array(host).max(500),
  /** Hints show up on their own on this host (user opted in once). */
  autoHints: z.boolean(),
  autoHosts: z.array(host).max(500),
});
export type Status = z.infer<typeof StatusSchema>;

// Every reply from the background is a Result; callers validate it too.
export const ResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    status: StatusSchema.optional(),
    hint: HintResponseSchema.optional(),
    chat: ChatResponseSchema.optional(),
    lastSent: LastSentSchema.nullable().optional(),
    proxy: z
      .strictObject({ url: z.string(), reachable: z.boolean(), configured: z.boolean() })
      .optional(),
  }),
  z.strictObject({ ok: z.literal(false), error: z.string().max(200) }),
]);
export type Result = z.infer<typeof ResultSchema>;

/** Which sender contexts may send each message type. */
export const ALLOWED_SENDERS: Record<MessageType, ReadonlyArray<'popup' | 'content'>> = {
  getStatus: ['popup', 'content'],
  setEnabled: ['popup'],
  setDebug: ['popup'],
  setSnooze: ['popup'],
  setSuppressed: ['popup'],
  setSensitivity: ['popup'],
  setPracticeMode: ['popup'],
  setCustomMinutes: ['popup'],
  setShowTimer: ['popup'],
  setAllowCode: ['popup'],
  setDisplay: ['popup'],
  setNotes: ['popup'],
  setAutoHints: ['popup', 'content'],
  resetLearning: ['popup'],
  getLastSent: ['popup'],
  clearData: ['popup'],
  checkProxy: ['popup'],

  struggleDetected: ['content'],
  hintRequest: ['content'],
  chatRequest: ['content'],
  feedback: ['content'],
};

// ---- popup → content (chrome.tabs.sendMessage) ----

export const TabMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('getTabState') }),
  // "Ask Clippy" in the popup: a hint now, without waiting for the detector.
  z.strictObject({ type: z.literal('askNow') }),
  // "Chat with Clippy" in the popup: opens the chat card on a coding page.
  z.strictObject({ type: z.literal('openChat') }),
  // The side panel's own chat: the page re-reads the code, asks the helper, and hands the answer back.
  z.strictObject({
    type: z.literal('chatTurn'),
    messages: z.array(ChatTurnSchema).min(1).max(MAX_CHAT_TURNS),
  }),
  // The side panel's own hint: same request as the hint card, answered back to the panel.
  z.strictObject({
    type: z.literal('hintTurn'),
    level: HintLevelSchema,
    previous: z.array(z.string().min(1).max(600)).max(2).optional(),
  }),
  // "Got it", "Not helpful" and the like, pressed in the panel.
  z.strictObject({ type: z.literal('hintFeedback'), action: FeedbackActionSchema }),
]);

/** Reply to hintTurn: the hint, or why there is none. */
export const HintTurnResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), hint: HintResponseSchema }),
  z.strictObject({ ok: z.literal(false), error: z.string().max(60) }),
]);
export type HintTurnResult = z.infer<typeof HintTurnResultSchema>;

/** Reply to chatTurn: the answer (and its code, in code mode) or why there is none. */
export const ChatTurnResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    reply: z.string().min(1).max(MAX_CHAT_REPLY_CHARS),
    code: z.string().max(MAX_RESPONSE_CODE_CHARS).optional(),
  }),
  z.strictObject({ ok: z.literal(false), error: z.string().max(60) }),
]);
export type ChatTurnResult = z.infer<typeof ChatTurnResultSchema>;

/** Reply to askNow. A hint still needs the site's opt-in, and off/snooze/suppression still win. */
export const AskNowResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({
    ok: z.literal(false),
    reason: z.enum(['off', 'snoozed', 'suppressed', 'busy', 'no_page']),
  }),
]);
export type AskNowResult = z.infer<typeof AskNowResultSchema>;
/** openChat answers the same way askNow does. */
export const OpenChatResultSchema = AskNowResultSchema;
export type OpenChatResult = AskNowResult;

export const TabStateSchema = z.strictObject({
  pageType: PageTypeSchema,
  /** Where the page is (no query or hash). The side panel can't always read a tab's address itself. */
  href: z.string().max(2000).optional(),
  watching: z.boolean(),
  reason: z.enum(['off', 'snoozed', 'suppressed']).nullable(),
  score: z.number(),
  threshold: z.number(),
  kinds: z.number(),
  minKinds: z.number(),
  evidence: z.array(z.string().max(500)).max(20),
  problem: z
    .strictObject({
      slug: z.string().max(120),
      difficulty: DifficultySchema.nullable(),
      activeMs: z.number().min(0),
      budgetMs: z.number().min(0),
      failedRuns: z.number().int().min(0),
      solved: z.boolean(),
    })
    .nullable(),
  video: z
    .strictObject({
      title: z.string().max(200),
      rewinds: z.number().int().min(0),
      segment: z.strictObject({ start: z.number(), end: z.number() }).nullable(),
    })
    .nullable(),
});
export type TabState = z.infer<typeof TabStateSchema>;
