import { describe, expect, it } from 'vitest';
import { HintResponseSchema } from '../shared/messages';
import { inspectCode, type CodeLine } from './code-health';
import { passedTip, localTip as tipFor } from './tips';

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
    expect(t.next).toEqual({ level: 1, label: 'Get a hint' });
    expect([t.hint, ...t.steps].join(' ')).not.toMatch(/hash|pointer|loop|sort|map|xzxaz/i);
  });

  it('says how to turn a stray note into a comment, in their language', () => {
    expect(localTip(py('please help me'), 'python')!.steps.join()).toContain('#');
    expect(localTip(lines('please help me'), 'javascript')!.steps.join()).toContain('//');
  });

  it('brackets: the hint gives the line, only the fix names the bracket', () => {
    const t = localTip(py('x = max(nums]'), 'python')!;
    expect(t.hint).toContain('line 3');
    expect([t.hint, ...t.steps].join(' ')).not.toMatch(/["()[\]]/);
    expect(t.fix).toBe('Line 3 has "]", but the last open bracket is "(" on line 3.');
    expect(localTip(py('x = max(nums))'), 'python')!.fix).toContain('no matching bracket');
  });

  it('every tip is a valid hint', () => {
    for (const body of ['asdfasdf', 'please help me', 'x = (]', 'x = )']) {
      const t = localTip(py(body), 'python')!;
      expect(HintResponseSchema.safeParse({ hint: t.hint, steps: t.steps }).success).toBe(true);
      expect(t.next.level).toBe(1);
    }
  });

  it('syntax: the hint gives the line and a clue, never the fix', () => {
    const fix = 'This line needs a ":" at the end.';
    for (const clue of ['end', 'bracket', 'indent', 'word', 'unknown'] as const) {
      const t = tipFor({ issue: 'syntax', line: 4, fix, clue }, 'python');
      expect(t.hint).toContain('Line 4');
      expect([t.hint, ...t.steps].join(' ')).not.toMatch(/[":;()]/);
      expect(t.fix).toBe(clue === 'unknown' ? undefined : `Line 4: ${fix}`);
    }
  });
});

describe('passed card', () => {
  it('after a submit that passed every test: says it is correct, with the count', () => {
    const t = passedTip({ passed: 93, total: 93 });
    expect(t.title).toBe('Your code passed');
    expect(t.hint).toContain('all 93 tests');
    expect(t.hint).toContain('correct');
    expect(t.next.label).toBe('Ask the AI anyway');
    expect(HintResponseSchema.safeParse({ hint: t.hint, steps: t.steps }).success).toBe(true);
  });

  it('after a run: only the examples passed, so it does not call the code correct', () => {
    const t = passedTip({ passed: null, total: null });
    expect(t.title).toBe('The examples pass');
    expect(t.hint).not.toMatch(/correct/i);
    expect(t.steps.join(' ')).toContain('Submit');
  });
});
