import { describe, expect, it } from 'vitest';
import {
  HintRequestSchema,
  MAX_RESPONSE_CODE_CHARS,
  HintResponseSchema,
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
