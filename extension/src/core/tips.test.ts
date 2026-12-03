import { describe, expect, it } from 'vitest';
import { HintResponseSchema } from '../shared/messages';
import { inspectCode, type CodeLine } from './code-health';
import { localTip as tipFor } from './tips';

const localTip = (l: CodeLine[], lang: string) => {
  const f = inspectCode(l, lang);
  return f && tipFor(f, lang);
};

const lines = (s: string) => s.split('\n').map((text, i) => ({ n: i + 1, text }));
const py = (body: string) => lines(`class Solution:\n    def f(self, nums):\n        ${body}`);

describe('ready-made tips', () => {
  it('names the line with random typing and gives no approach away', () => {
    const t = localTip(py('xzxazxXXxXcvevvdvvwv'), 'python')!;
    expect(t.hint).toContain('Line 3');
    expect(t.next).toEqual({ level: 2, label: 'Show the approach' });
    expect([t.hint, ...t.steps].join(' ')).not.toMatch(/hash|pointer|loop|sort|map|xzxaz/i);
  });

  it('says how to turn a stray note into a comment, in their language', () => {
    expect(localTip(py('please help me'), 'python')!.steps.join()).toContain('#');
    expect(localTip(lines('please help me'), 'javascript')!.steps.join()).toContain('//');
  });

  it('points at the exact bracket', () => {
    expect(localTip(py('x = max(nums]'), 'python')!.hint).toBe(
      'Line 3 has "]", but the last open bracket is "(" on line 3.',
    );
    expect(localTip(py('x = max(nums))'), 'python')!.hint).toContain('no matching bracket');
  });

  it('every tip is a valid hint', () => {
    for (const body of ['asdfasdf', 'please help me', 'x = (]', 'x = )']) {
      const { next, ...hint } = localTip(py(body), 'python')!;
      expect(HintResponseSchema.safeParse(hint).success).toBe(true);
      expect([1, 2]).toContain(next.level);
    }
  });

  it('passes on the syntax fix with its line', () => {
    const t = tipFor(
      { issue: 'syntax', line: 4, fix: 'This line needs a ":" at the end.' },
      'python',
    );
    expect(t.hint).toBe('Line 4: This line needs a ":" at the end.');
    expect(t.next.level).toBe(1);
  });
});
