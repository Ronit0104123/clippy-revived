import { describe, expect, it } from 'vitest';
import {
  addHint,
  fenced,
  inlineCode,
  isDue,
  isoDay,
  lineOf,
  markReviewed,
  markSolved,
  MAX_ENTRIES,
  MAX_NOTES,
  mdText,
  nextReviewAt,
  type NoteEntry,
  overflow,
  parseNote,
  type ProblemInfo,
  type ProblemNote,
  problemTitle,
  problemUrl,
  renderIndex,
  renderNote,
  sortNotes,
} from './notes';

const DAY = 24 * 60 * 60_000;
const T0 = new Date(2026, 11, 6, 14, 5).getTime();

const info: ProblemInfo = {
  slug: 'two-sum',
  title: 'Two Sum',
  difficulty: 'easy',
  language: 'python3',
  minutes: 12,
  failedRuns: 2,
};
const entry = (hint: string, extra: Partial<NoteEntry> = {}): NoteEntry => ({
  at: T0,
  level: 1,
  hint,
  steps: ['Trace nums = [3, 3] by hand', 'Watch which index you return'],
  ...extra,
});
const noted = (over: Partial<ProblemNote> = {}): ProblemNote => ({
  ...addHint(null, info, entry('Line 4 returns the same index twice.', { line: 4 }), T0),
  ...over,
});

describe('a note per problem', () => {
  it('starts on the first hint with the problem facts and that hint', () => {
    const n = noted();
    expect(n).toMatchObject({
      slug: 'two-sum',
      title: 'Two Sum',
      difficulty: 'easy',
      firstAt: T0,
      lastAt: T0,
      solvedAt: null,
      reviews: 0,
    });
    expect(n.entries).toHaveLength(1);
    expect(parseNote(n)).toEqual(n);
  });

  it('adds later hints, keeps the highest time and failed runs, and skips an exact repeat', () => {
    let n = noted();
    n = addHint(
      n,
      { ...info, minutes: 20, failedRuns: 1 },
      entry('Second idea', { level: 2 }),
      T0 + 60_000,
    );
    n = addHint(n, info, entry('Second idea', { level: 2 }), T0 + 120_000);
    expect(n.entries.map((e) => e.hint)).toEqual([
      'Line 4 returns the same index twice.',
      'Second idea',
    ]);
    expect(n).toMatchObject({ minutes: 20, failedRuns: 2, lastAt: T0 + 120_000, firstAt: T0 });
  });

  it(`keeps only the last ${MAX_ENTRIES} hints`, () => {
    let n = noted();
    for (let i = 0; i < MAX_ENTRIES + 5; i++) n = addHint(n, info, entry(`hint ${i}`), T0 + i);
    expect(n.entries).toHaveLength(MAX_ENTRIES);
    expect(n.entries.at(-1)?.hint).toBe(`hint ${MAX_ENTRIES + 4}`);
  });

  it('is solved once: a later Accepted keeps the first time', () => {
    const once = markSolved(noted(), T0 + DAY);
    expect(once.solvedAt).toBe(T0 + DAY);
    expect(markSolved(once, T0 + 2 * DAY).solvedAt).toBe(T0 + DAY);
  });

  it('rejects stored data that is not a note', () => {
    expect(parseNote({ slug: '../etc', title: 'x' })).toBeNull();
    expect(parseNote({ ...noted(), slug: 'Two Sum' })).toBeNull();
  });
});

describe('review schedule', () => {
  it('is due 1, 3, 7, then every 21 days after each review', () => {
    let n = noted();
    expect(nextReviewAt(n)).toBe(T0 + DAY);
    expect(isDue(n, T0 + DAY - 1)).toBe(false);
    expect(isDue(n, T0 + DAY)).toBe(true);
    const gaps = [3, 7, 21, 21].map((days, i) => {
      n = markReviewed(n, T0 + (i + 1) * DAY);
      return (nextReviewAt(n) - n.reviewedAt!) / DAY;
    });
    expect(gaps).toEqual([3, 7, 21, 21]);
  });

  it('lists due notes first, the longest overdue on top, then the rest by last seen', () => {
    const now = T0 + 10 * DAY;
    const a = noted({ slug: 'a', lastAt: T0 + 2 * DAY }); // due day 3
    const b = noted({ slug: 'b', lastAt: T0 }); // due day 1
    const c = noted({ slug: 'c', lastAt: T0 + 9.5 * DAY }); // not due
    const d = noted({ slug: 'd', lastAt: T0 + 9.8 * DAY }); // not due, seen last
    expect(sortNotes([a, c, d, b], now).map((n) => n.slug)).toEqual(['b', 'a', 'd', 'c']);
  });

  it(`drops the notes seen longest ago past ${MAX_NOTES}`, () => {
    const many = Array.from({ length: MAX_NOTES + 2 }, (_, i) =>
      noted({ slug: `p${i}`, lastAt: T0 + i }),
    );
    expect(overflow(many)).toEqual(['p0', 'p1']);
    expect(overflow(many.slice(0, MAX_NOTES))).toEqual([]);
  });
});

describe('problem facts from the page', () => {
  it('takes the title from the tab, else the slug in words', () => {
    expect(problemTitle('1. Two Sum - LeetCode', 'two-sum')).toBe('1. Two Sum');
    expect(problemTitle('LeetCode', 'longest-common-prefix')).toBe('Longest Common Prefix');
    expect(problemTitle('', 'lru-cache')).toBe('Lru Cache');
  });

  it('builds the link from the slug only', () => {
    expect(problemUrl('two-sum')).toBe('https://leetcode.com/problems/two-sum/');
  });

  it('finds the text of a numbered line', () => {
    const code = '1: class Solution:\n2:     def f(self):\n12:         return i, i';
    expect(lineOf(code, 2)).toBe('def f(self):');
    expect(lineOf(code, 12)).toBe('return i, i');
    expect(lineOf(code, 1)).toBe('class Solution:');
    expect(lineOf(code, 3)).toBeNull();
    expect(lineOf(undefined, 2)).toBeNull();
  });
});

describe('Markdown', () => {
  it('escapes HTML and flattens line breaks in model text', () => {
    expect(mdText('a <img src=x onerror=alert(1)> & b\n# not a heading')).toBe(
      'a &lt;img src=x onerror=alert(1)&gt; &amp; b # not a heading',
    );
  });

  it('keeps code inside its backticks whatever the code contains', () => {
    expect(inlineCode('a[i]')).toBe('`a[i]`');
    expect(inlineCode('s = `x`')).toBe('`` s = `x` ``');
    expect(fenced('x = 1')).toBe('```text\nx = 1\n```');
    expect(fenced('```\nbreak out\n```')).toBe('````text\n```\nbreak out\n```\n````');
  });

  it('writes a note with front matter, the mistake, and what to do on review', () => {
    const n = addHint(
      noted(),
      info,
      entry('Check the window <before> moving on', {
        level: 2,
        line: 7,
        lineText: 'left = i',
        runResult: 'Input: nums = [3,3]\nOutput: [0,0]\nExpected: [0,1]',
      }),
      T0 + 60_000,
    );
    const md = renderNote(markSolved(n, T0 + 120_000));
    expect(
      md.startsWith('---\ntitle: "Two Sum"\nurl: "https://leetcode.com/problems/two-sum/"\n'),
    ).toBe(true);
    expect(md).toContain('difficulty: easy');
    expect(md).toContain('status: solved');
    expect(md).toContain('hints: 2');
    expect(md).toContain(`first_seen: ${isoDay(T0)}`);
    expect(md).toContain('tags: [clippy, leetcode, easy]');
    expect(md).toContain('# Two Sum');
    expect(md).toContain('Solved after 2 hints');
    expect(md).toContain('· Approach');
    expect(md).toContain('**Line 7**: `left = i`');
    expect(md).toContain('Check the window &lt;before&gt; moving on');
    expect(md).toContain('```text\nInput: nums = [3,3]\nOutput: [0,0]\nExpected: [0,1]\n```');
    expect(md).toContain('- [ ] Say in one sentence why line 4 was wrong');
    expect(md).not.toMatch(/<[a-z]/i);
  });

  it('keeps front matter valid when the title has quotes', () => {
    const md = renderNote(noted({ title: 'Say "hi": a: b' }));
    expect(md).toContain('title: "Say \\"hi\\": a: b"');
  });

  it('writes an index with what is due and a table of every problem', () => {
    const now = T0 + 2 * DAY;
    const due = noted();
    const fresh = noted({ slug: 'lru-cache', title: 'LRU | Cache', lastAt: now, solvedAt: now });
    const md = renderIndex([due, fresh], now);
    expect(md).toContain('## Due for review (1)');
    expect(md).toContain('- [Two Sum](problems/two-sum.md) · Easy · due');
    expect(md).toContain('## All problems (2)');
    expect(md).toContain('| [LRU \\| Cache](problems/lru-cache.md) | Easy | 1 | Solved |');
    expect(renderIndex([], now)).toContain('Nothing is due.');
  });
});
