import { describe, expect, it } from 'vitest';
import {
  ACTIVE_WINDOW_MS,
  applyResult,
  budgetMs,
  isStale,
  newProgress,
  parseDifficulty,
  problemSlug,
  ProgressSchema,
  tickProgress,
} from './leetcode';

const MIN = 60_000;

describe('budgets', () => {
  it('scale with difficulty and mode', () => {
    expect(budgetMs('practice', 'easy')).toBe(20 * MIN);
    expect(budgetMs('practice', 'hard')).toBe(50 * MIN);
    expect(budgetMs('interview', 'medium')).toBe(25 * MIN);
    expect(budgetMs('practice', null)).toBe(35 * MIN); // unknown → medium
  });
});

describe('parsing', () => {
  it.each([
    ['Easy', 'easy'],
    [' Medium ', 'medium'],
    ['HARD', 'hard'],
    ['Med.', null],
    [null, null],
  ])('difficulty %s → %s', (input, out) => {
    expect(parseDifficulty(input)).toBe(out);
  });

  it.each([
    ['https://leetcode.com/problems/two-sum/', 'two-sum'],
    ['https://leetcode.com/problems/3sum/description/?envType=x', '3sum'],
    ['https://leetcode.com/contest/', null],
    ['https://evil.io/problems/two-sum/', null],
    ['http://localhost:5180/coding.html', 'coding'],
    ['nope', null],
  ])('slug %s → %s', (url, slug) => {
    expect(problemSlug(url)).toBe(slug);
  });
});

describe('progress', () => {
  const base = { now: 10_000, elapsedMs: 1000, visible: true, lastActivity: 9_000 };

  it('counts active, visible time', () => {
    expect(tickProgress(newProgress('a', 0), base).activeMs).toBe(1000);
  });

  it('does not count hidden tabs or long inactivity', () => {
    const p = newProgress('a', 0);
    expect(tickProgress(p, { ...base, visible: false }).activeMs).toBe(0);
    expect(
      tickProgress(p, { ...base, lastActivity: base.now - ACTIVE_WINDOW_MS - 1 }).activeMs,
    ).toBe(0);
  });

  it('stops the clock once solved', () => {
    expect(tickProgress({ ...newProgress('a', 0), solved: true }, base).activeMs).toBe(0);
  });

  it('clamps long gaps (laptop sleep) to one tick', () => {
    expect(tickProgress(newProgress('a', 0), { ...base, elapsedMs: 3_600_000 }).activeMs).toBe(
      5000,
    );
  });

  it('repairs corrupt stored values', () => {
    const p = ProgressSchema.parse({
      slug: 'a',
      difficulty: 'impossible',
      activeMs: -5,
      failedRuns: 'x',
      solved: 1,
    });
    expect(p).toMatchObject({ difficulty: null, activeMs: 0, failedRuns: 0, solved: false });
  });

  it('expires after a few days', () => {
    expect(isStale({ ...newProgress('a', 0), updatedAt: 0 }, 4 * 24 * 60 * MIN)).toBe(true);
  });
});

describe('run results', () => {
  const p = newProgress('a', 0);
  it('only an accepted submission solves the problem', () => {
    expect(applyResult(p, { passed: true, submitted: false }).solved).toBe(false);
    expect(applyResult(p, { passed: true, submitted: true }).solved).toBe(true);
  });
  it('a failure counts and reopens a solved problem', () => {
    const after = applyResult({ ...p, solved: true }, { passed: false, submitted: false });
    expect(after).toMatchObject({ solved: false, failedRuns: 1 });
  });
});
