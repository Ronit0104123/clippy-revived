import { describe, expect, it } from 'vitest';
import { contentMatches, isBuiltInSite, matchesPattern } from './sites';

describe('site matching', () => {
  it.each([
    ['https://leetcode.com/problems/two-sum/', true],
    ['https://leetcode.com/contest/', false],
    ['https://www.youtube.com/watch?v=abc', true],
    ['https://www.youtube.com/feed', false],
    ['http://localhost:5180/coding.html', true],
    ['https://leetcode.com.evil.io/problems/x', false],
    ['chrome://extensions', false],
  ])('%s → %s', (url, expected) => {
    expect(isBuiltInSite(url)).toBe(expected);
  });

  it('rejects malformed input', () => {
    expect(matchesPattern('not a url', 'https://a.com/*')).toBe(false);
    expect(matchesPattern('https://a.com/', 'nonsense')).toBe(false);
  });
});

describe('release vs dev matches', () => {
  it('release builds load on LeetCode and YouTube only, to see clicks into a problem or video', () => {
    expect(contentMatches(false)).toEqual(['https://leetcode.com/*', 'https://www.youtube.com/*']);
  });
  it('dev builds add local mock pages', () => {
    expect(contentMatches(true)).toContain('http://localhost/*');
  });
});
