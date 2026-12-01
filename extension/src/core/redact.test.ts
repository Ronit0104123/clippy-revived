import { describe, expect, it } from 'vitest';
import { redact } from './redact';

describe('redact', () => {
  it.each([
    ['email', 'mail me at jane.doe+x@example.co.uk today', 'mail me at [email] today'],
    ['visa', 'card 4111 1111 1111 1111 exp', 'card [card] exp'],
    ['amex dashed', 'pay 3782-822463-10005 now', 'pay [card] now'],
    ['openai key', 'key sk-proj-abcDEF1234567890abcdef1234 end', 'key [secret] end'],
    ['github token', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789', '[secret]'],
    ['aws key', 'AKIAIOSFODNN7EXAMPLE', '[secret]'],
    ['jwt', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc_DEF-123', '[secret]'],
    ['phone', 'call +1 (415) 555-0132 or 415-555-0199', 'call [phone] or [phone]'],
    ['ssn', 'ssn 123-45-6789', 'ssn [id-number]'],
  ])('%s', (_l, input, expected) => {
    expect(redact(input)).toBe(expected);
  });

  it('keeps numbers that are not cards (fails Luhn)', () => {
    expect(redact('nums = [1234 5678 9012 3456]')).toBe('nums = [1234 5678 9012 3456]');
  });

  it('keeps normal code and prose', () => {
    const code = 'for (let i = 0; i < nums.length; i++) { seen.set(nums[i], i); } // O(n)';
    expect(redact(code)).toBe(code);
  });

  it('keeps short numbers and years', () => {
    expect(redact('In 2024 we had 3 runs at 1500ms')).toBe('In 2024 we had 3 runs at 1500ms');
  });
});
