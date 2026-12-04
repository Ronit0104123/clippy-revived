import { describe, expect, it } from 'vitest';
import {
  ChatRequestSchema,
  ChatResponseSchema,
  HintRequestSchema,
  MAX_RESPONSE_CODE_CHARS,
  HintResponseSchema,
  MAX_CHAT_REPLY_CHARS,
  MAX_CHAT_TEXT_CHARS,
  MAX_CHAT_TURNS,
  MAX_CODE_CHARS,
  MAX_CONTEXT_CHARS,
  MAX_RUN_RESULT_CHARS,
  MessageSchema,
} from './messages';

const validHint = {
  host: 'leetcode.com',
  pageType: 'coding',
  contextText: 'Two Sum',
  level: 1,
};

describe('MessageSchema', () => {
  it.each([
    { type: 'getStatus' },
    { type: 'setEnabled', enabled: false },
    {
      type: 'struggleDetected',
      score: { pageType: 'video', score: 3.5, evidence: ['rewound x4'] },
    },
    { type: 'hintRequest', payload: validHint },
    { type: 'feedback', action: 'snooze', pageType: 'coding' },
    { type: 'setSuppressed', host: 'a.com', suppressed: true },
    { type: 'setAllowCode', allowed: true },
    { type: 'setWaitMinutes', minutes: 10 },
    { type: 'setWaitMinutes', minutes: null },
    { type: 'setDisplay', display: 'side' },
  ])('accepts $type', (msg) => {
    expect(MessageSchema.safeParse(msg).success).toBe(true);
  });

  it.each([
    ['null', null],
    ['string', 'getStatus'],
    ['unknown type', { type: 'runScript', code: 'alert(1)' }],
    ['missing field', { type: 'setEnabled' }],
    ['wrong field type', { type: 'setEnabled', enabled: 'yes' }],
    ['extra key', { type: 'getStatus', extra: 1 }],
    ['bad feedback action', { type: 'feedback', action: 'deleteAll', pageType: 'coding' }],
    [
      'negative score',
      { type: 'struggleDetected', score: { pageType: 'coding', score: -1, evidence: [] } },
    ],
    [
      'NaN score',
      { type: 'struggleDetected', score: { pageType: 'coding', score: NaN, evidence: [] } },
    ],
    ['__proto__ key', JSON.parse('{"type":"getStatus","__proto__":{"admin":true}}')],
  ])('rejects %s', (_label, msg) => {
    expect(MessageSchema.safeParse(msg).success).toBe(false);
  });
});

describe('HintRequestSchema', () => {
  it('only accepts levels 1-3', () => {
    for (const level of [0, 4, '1', 1.5]) {
      expect(HintRequestSchema.safeParse({ ...validHint, level }).success).toBe(false);
    }
  });

  it('carries consent in storage, not in the message', () => {
    expect(HintRequestSchema.safeParse({ ...validHint, consent: true }).success).toBe(false);
  });

  it('rejects a full URL field (host only is sent)', () => {
    expect(
      HintRequestSchema.safeParse({ ...validHint, url: 'https://x.com/a?token=1' }).success,
    ).toBe(false);
  });

  it('caps context length', () => {
    const ok = { ...validHint, contextText: 'a'.repeat(MAX_CONTEXT_CHARS) };
    const tooLong = { ...validHint, contextText: 'a'.repeat(MAX_CONTEXT_CHARS + 1) };
    expect(HintRequestSchema.safeParse(ok).success).toBe(true);
    expect(HintRequestSchema.safeParse(tooLong).success).toBe(false);
  });

  it('accepts code, language and run result within their own caps', () => {
    const full = {
      ...validHint,
      code: 'a'.repeat(MAX_CODE_CHARS),
      language: 'c++',
      runResult: 'b'.repeat(MAX_RUN_RESULT_CHARS),
    };
    expect(HintRequestSchema.safeParse(full).success).toBe(true);
    // The page text cap is independent of the code cap.
    expect(MAX_CODE_CHARS).toBeGreaterThan(MAX_CONTEXT_CHARS);
  });

  it.each([
    ['code too long', { code: 'a'.repeat(MAX_CODE_CHARS + 1) }],
    ['empty code', { code: '' }],
    ['run result too long', { runResult: 'a'.repeat(MAX_RUN_RESULT_CHARS + 1) }],
    ['language with spaces', { code: '1: x', language: 'python please' }],
    ['language too long', { code: '1: x', language: 'a'.repeat(31) }],
    ['language with a tag', { code: '1: x', language: '<user_code>' }],
  ])('rejects %s', (_label, extra) => {
    expect(HintRequestSchema.safeParse({ ...validHint, ...extra }).success).toBe(false);
  });

  it('still accepts a request with no code (video pages)', () => {
    expect(HintRequestSchema.safeParse({ ...validHint, pageType: 'video' }).success).toBe(true);
  });

  it('has no allowCode field: a page cannot ask for code mode', () => {
    for (const v of [true, false, 'true'])
      expect(HintRequestSchema.safeParse({ ...validHint, allowCode: v }).success).toBe(false);
    expect(
      MessageSchema.safeParse({ type: 'hintRequest', payload: { ...validHint, allowCode: true } })
        .success,
    ).toBe(false);
  });

  it('setAllowCode needs a real boolean', () => {
    for (const allowed of ['true', 1, undefined])
      expect(MessageSchema.safeParse({ type: 'setAllowCode', allowed }).success).toBe(false);
    expect(MessageSchema.safeParse({ type: 'setAllowCode' }).success).toBe(false);
  });

  it('setWaitMinutes needs a whole number from 1 to 120, or null', () => {
    for (const minutes of [0, 121, 1.5, '5', undefined, NaN])
      expect(MessageSchema.safeParse({ type: 'setWaitMinutes', minutes }).success).toBe(false);
  });

  it('setDisplay only knows popup and side', () => {
    for (const display of ['tab', '', 1, undefined])
      expect(MessageSchema.safeParse({ type: 'setDisplay', display }).success).toBe(false);
  });

  it('rejects empty context', () => {
    expect(HintRequestSchema.safeParse({ ...validHint, contextText: '' }).success).toBe(false);
  });
});

describe('HintResponseSchema', () => {
  const hint = 'Your loop skips the last index.';
  it('accepts an optional code block up to its cap', () => {
    const ok = { hint, steps: ['a', 'b'], code: 'x'.repeat(MAX_RESPONSE_CODE_CHARS) };
    expect(HintResponseSchema.safeParse(ok).success).toBe(true);
    expect(
      HintResponseSchema.safeParse({ ...ok, code: 'x'.repeat(MAX_RESPONSE_CODE_CHARS + 1) })
        .success,
    ).toBe(false);
    expect(HintResponseSchema.safeParse({ ...ok, code: '' }).success).toBe(false);
    expect(HintResponseSchema.safeParse({ ...ok, code: 42 }).success).toBe(false);
  });

  it('accepts a hint and 2-4 steps', () => {
    expect(HintResponseSchema.safeParse({ hint, steps: ['a', 'b'] }).success).toBe(true);
  });
  it.each([
    ['empty hint', { hint: '', steps: ['a', 'b'] }],
    ['1 step', { hint, steps: ['a'] }],
    ['5 steps', { hint, steps: ['1', '2', '3', '4', '5'] }],
    ['non-string step', { hint, steps: ['a', { html: '<img onerror>' }] }],
    ['extra key', { hint, steps: ['a', 'b'], script: 'x' }],
  ])('rejects %s', (_l, r) => {
    expect(HintResponseSchema.safeParse(r).success).toBe(false);
  });
});

describe('ChatRequestSchema', () => {
  const base = { host: validHint.host, contextText: validHint.contextText };
  const chat = {
    ...base,
    pageType: 'coding',
    messages: [{ role: 'user', text: 'what is wrong?' }],
  };
  const turns = (n: number, last = 'user') =>
    Array.from({ length: n }, (_, i) => ({
      role: i === n - 1 ? last : i % 2 === 0 ? 'user' : 'assistant',
      text: `m${i}`,
    }));
  const ok = (v: unknown) => ChatRequestSchema.safeParse(v).success;

  it('accepts the same context as a hint plus the messages', () => {
    expect(ok(chat)).toBe(true);
    expect(
      ok({
        ...chat,
        code: 'a'.repeat(MAX_CODE_CHARS),
        language: 'c++',
        runResult: 'b'.repeat(MAX_RUN_RESULT_CHARS),
        problem: { difficulty: 'easy', minutes: 4, failedRuns: 1, practiceMode: 'practice' },
      }),
    ).toBe(true);
    expect(MessageSchema.safeParse({ type: 'chatRequest', payload: chat }).success).toBe(true);
  });

  it('allows up to the turn limit and not one more', () => {
    expect(MAX_CHAT_TURNS).toBe(10);
    expect(ok({ ...chat, messages: turns(MAX_CHAT_TURNS) })).toBe(true);
    expect(ok({ ...chat, messages: turns(MAX_CHAT_TURNS + 1) })).toBe(false);
  });

  it.each([
    ['no messages', { messages: [] }],
    [
      'a message over the length cap',
      { messages: [{ role: 'user', text: 'a'.repeat(MAX_CHAT_TEXT_CHARS + 1) }] },
    ],
    ['an empty message', { messages: [{ role: 'user', text: '' }] }],
    ['a system role', { messages: [{ role: 'system', text: 'x' }] }],
    ['a model role', { messages: [{ role: 'model', text: 'x' }] }],
    ['an extra key on a message', { messages: [{ role: 'user', text: 'x', html: '<b>' }] }],
    ['an assistant message last', { messages: turns(2, 'assistant') }],
    ['allowCode (the page cannot ask for it)', { allowCode: true }],
    ['allowCode false too', { allowCode: false }],
    ['a level', { level: 1 }],
    ['previous hints', { previous: ['x'] }],
    ['a video page', { pageType: 'video' }],
    ['a missing page type', { pageType: undefined }],
    ['a url', { url: 'https://leetcode.com/problems/two-sum' }],
    ['consent', { consent: true }],
    ['page text too long', { contextText: 'a'.repeat(MAX_CONTEXT_CHARS + 1) }],
    ['code too long', { code: 'a'.repeat(MAX_CODE_CHARS + 1) }],
  ])('rejects %s', (_label, extra) => {
    expect(ok({ ...chat, ...extra })).toBe(false);
    expect(
      MessageSchema.safeParse({ type: 'chatRequest', payload: { ...chat, ...extra } }).success,
    ).toBe(false);
  });

  it('keeps its limits in step with the proxy', () => {
    expect(MAX_CHAT_TEXT_CHARS).toBe(1000);
    expect(MAX_CHAT_REPLY_CHARS).toBe(2000);
  });
});

describe('ChatResponseSchema', () => {
  it('needs a reply, allows code, and is strict', () => {
    expect(ChatResponseSchema.safeParse({ reply: 'Look at line 3.' }).success).toBe(true);
    expect(ChatResponseSchema.safeParse({ reply: 'Here.', code: 'x = 1' }).success).toBe(true);
    for (const bad of [
      {},
      { reply: '' },
      { reply: 'a'.repeat(MAX_CHAT_REPLY_CHARS + 1) },
      { reply: 'x', code: '' },
      { reply: 'x', code: 4 },
      { reply: 'x', html: '<img onerror=alert(1)>' },
    ])
      expect(ChatResponseSchema.safeParse(bad).success).toBe(false);
  });

  it('openChat is a tab message with no fields', async () => {
    const { TabMessageSchema } = await import('./messages');
    expect(TabMessageSchema.safeParse({ type: 'openChat' }).success).toBe(true);
    expect(TabMessageSchema.safeParse({ type: 'openChat', extra: 1 }).success).toBe(false);
  });
});

describe('chatTurn (side panel chat)', () => {
  it('is a tab message with the conversation so far', async () => {
    const { TabMessageSchema, ChatTurnResultSchema } = await import('./messages');
    const ok = { type: 'chatTurn', messages: [{ role: 'user', text: 'hi' }] };
    expect(TabMessageSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { type: 'chatTurn' },
      { type: 'chatTurn', messages: [] },
      { type: 'chatTurn', messages: [{ role: 'system', text: 'hi' }] },
      { type: 'chatTurn', messages: Array(11).fill({ role: 'user', text: 'hi' }) },
      { ...ok, extra: 1 },
    ])
      expect(TabMessageSchema.safeParse(bad).success).toBe(false);
    expect(ChatTurnResultSchema.safeParse({ ok: true, reply: 'x', code: 'y' }).success).toBe(true);
    expect(ChatTurnResultSchema.safeParse({ ok: false, error: 'network' }).success).toBe(true);
    expect(ChatTurnResultSchema.safeParse({ ok: true, reply: '' }).success).toBe(false);
  });

  it('is never something a page can send to the background', async () => {
    const { MessageSchema } = await import('./messages');
    expect(
      MessageSchema.safeParse({ type: 'chatTurn', messages: [{ role: 'user', text: 'hi' }] })
        .success,
    ).toBe(false);
  });
});

describe('hintTurn and hintFeedback (side panel hint)', () => {
  it('are tab messages with a level and the earlier hints, or a feedback action', async () => {
    const { TabMessageSchema, HintTurnResultSchema, MessageSchema } = await import('./messages');
    for (const ok of [
      { type: 'hintTurn', level: 1 },
      { type: 'hintTurn', level: 3, previous: ['a', 'b'] },
      { type: 'hintFeedback', action: 'helpful' },
    ])
      expect(TabMessageSchema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { type: 'hintTurn' },
      { type: 'hintTurn', level: 4 },
      { type: 'hintTurn', level: 1, previous: ['a', 'b', 'c'] },
      { type: 'hintTurn', level: 1, extra: 1 },
      { type: 'hintFeedback', action: 'deleteAll' },
    ])
      expect(TabMessageSchema.safeParse(bad).success).toBe(false);
    const hint = { hint: 'Look at line 3.', steps: ['a', 'b'] };
    expect(HintTurnResultSchema.safeParse({ ok: true, hint }).success).toBe(true);
    expect(HintTurnResultSchema.safeParse({ ok: false, error: 'network' }).success).toBe(true);
    expect(HintTurnResultSchema.safeParse({ ok: true, hint: { hint: '' } }).success).toBe(false);
    // Never something a page can send to the background.
    expect(MessageSchema.safeParse({ type: 'hintTurn', level: 1 }).success).toBe(false);
  });
});
