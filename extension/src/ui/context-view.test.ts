// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { contextView, splitContext } from './context-view';

describe('context view', () => {
  it('splits title, page text and code', () => {
    expect(splitContext('Title: Two Sum\nGiven nums\nCode:\nfor (;;) {}')).toEqual({
      title: 'Two Sum',
      page: 'Given nums',
      code: 'for (;;) {}',
    });
    expect(splitContext('just text')).toEqual({ title: null, page: 'just text', code: null });
  });

  it('shows redactions as labels and never parses HTML', () => {
    const v = contextView(
      'Title: <b>x</b>\nmail [email] <img src=x onerror=alert(1)>\nCode:\nkey=[secret]',
    );
    expect(v.querySelector('img, b')).toBeNull();
    expect([...v.querySelectorAll('.redacted')].map((n) => n.textContent)).toEqual([
      'email removed',
      'key removed',
    ]);
    expect(v.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});
