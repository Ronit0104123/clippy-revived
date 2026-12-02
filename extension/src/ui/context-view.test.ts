// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { contextView, splitContext } from './context-view';

describe('context view', () => {
  it('splits the title from the page text', () => {
    expect(splitContext('Title: Two Sum\nGiven nums')).toEqual({
      title: 'Two Sum',
      page: 'Given nums',
    });
    expect(splitContext('just text')).toEqual({ title: null, page: 'just text' });
  });

  it('shows page text, run result and numbered code as separate sections', () => {
    const v = contextView({
      contextText: 'Title: Two Sum\nGiven nums',
      runResult: 'Wrong Answer\nInput: [3,3]\nExpected: [0,1]',
      code: '1: for (;;) {}\n2: return []',
      language: 'javascript',
    });
    expect(
      [...v.querySelectorAll('.ctx-head > span:first-child')].map((n) => n.textContent),
    ).toEqual(['From the page', 'Latest run result', 'Your code (javascript)']);
    expect(v.querySelector('pre.code')?.textContent).toBe('1: for (;;) {}\n2: return []');
    expect(v.textContent).toContain('Expected: [0,1]');
  });

  it('leaves out sections that were not sent', () => {
    const v = contextView({ contextText: 'Title: Video\ncaptions' });
    expect(v.querySelectorAll('.ctx-section')).toHaveLength(1);
  });

  it('shows redactions as labels and never parses HTML', () => {
    const v = contextView({
      contextText: 'Title: <b>x</b>\nmail [email] <img src=x onerror=alert(1)>',
      runResult: 'Error <script>alert(1)</script>',
      code: '1: key=[secret]',
    });
    expect(v.querySelector('img, b, script')).toBeNull();
    expect([...v.querySelectorAll('.redacted')].map((n) => n.textContent)).toEqual([
      'email removed',
      'key removed',
    ]);
    expect(v.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(v.textContent).toContain('<script>alert(1)</script>');
  });
});
