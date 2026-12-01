import { describe, expect, it } from 'vitest';
import { classifyPage, type DomProbes } from './classifier';

const none: DomProbes = { hasCodeEditor: false, hasArticleBody: false, hasVideo: false };

describe('classifyPage', () => {
  it.each([
    ['https://leetcode.com/problems/two-sum/', { ...none, hasCodeEditor: true }, 'coding'],
    [
      'https://leetcode.com/problems/two-sum/description/',
      { ...none, hasCodeEditor: true },
      'coding',
    ],
    ['https://www.youtube.com/watch?v=abc', { ...none, hasVideo: true }, 'video'],
    ['http://localhost:5173/article.html', { ...none, hasArticleBody: true }, 'article'],
    ['http://localhost:5173/editor.html', { ...none, hasCodeEditor: true }, 'coding'],
    ['http://localhost:5173/video.html', { ...none, hasVideo: true }, 'video'],
    ['http://localhost:5173/', none, 'generic'],
  ] as const)('%s → %s', (url, probes, expected) => {
    expect(classifyPage(url, probes)).toBe(expected);
  });

  it('URL match without DOM confirmation falls back', () => {
    expect(classifyPage('https://leetcode.com/problems/two-sum/', none)).toBe('generic');
    expect(classifyPage('https://www.youtube.com/watch?v=abc', none)).toBe('generic');
  });

  it('does not trust look-alike hosts', () => {
    const probes = { ...none, hasCodeEditor: true };
    expect(classifyPage('https://leetcode.com.evil.io/problems/x', probes)).toBe('coding'); // via DOM only
    expect(classifyPage('https://evil.io/?next=leetcode.com/problems/x', none)).toBe('generic');
  });

  it('video wins over article when both present', () => {
    expect(
      classifyPage('https://blog.example/post', { ...none, hasVideo: true, hasArticleBody: true }),
    ).toBe('video');
  });

  it('invalid URL is generic', () => {
    expect(classifyPage('not a url', none)).toBe('generic');
  });
});
