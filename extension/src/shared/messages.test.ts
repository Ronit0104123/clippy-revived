import { describe, expect, it } from 'vitest';
import {
  HintRequestSchema,
  HintResponseSchema,
  MAX_CONTEXT_CHARS,
  MessageSchema,
} from './messages';

const validHint = {
  consent: true,
  host: 'leetcode.com',
  pageType: 'coding',
  contextText: 'Two Sum',
  mode: 'first',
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
  it('requires consent to be literal true', () => {
    for (const consent of [false, 'true', 1, undefined]) {
      expect(HintRequestSchema.safeParse({ ...validHint, consent }).success).toBe(false);
    }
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

  it('rejects empty context', () => {
    expect(HintRequestSchema.safeParse({ ...validHint, contextText: '' }).success).toBe(false);
  });
});

describe('HintResponseSchema', () => {
  const steps = ['a', 'b', 'c'];
  it('accepts 1-2 questions and 3-5 steps', () => {
    expect(HintResponseSchema.safeParse({ questions: ['q?'], steps }).success).toBe(true);
  });
  it.each([
    ['no questions', { questions: [], steps }],
    ['3 questions', { questions: ['a', 'b', 'c'], steps }],
    ['2 steps', { questions: ['q'], steps: ['a', 'b'] }],
    ['6 steps', { questions: ['q'], steps: ['1', '2', '3', '4', '5', '6'] }],
    ['non-string step', { questions: ['q'], steps: ['a', 'b', { html: '<img onerror>' }] }],
    ['extra key', { questions: ['q'], steps, script: 'x' }],
  ])('rejects %s', (_l, r) => {
    expect(HintResponseSchema.safeParse(r).success).toBe(false);
  });
});
