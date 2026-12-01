import { el } from './dom';

// Renders the exact text that is (or was) sent, split into readable sections.
// Every piece is a text node or a span with textContent — nothing is parsed as HTML.

const TOKEN = /\[(email|card|secret|phone|id-number)\]|…\[truncated\]/g;
const LABEL: Record<string, string> = {
  email: 'email removed',
  card: 'card removed',
  secret: 'key removed',
  phone: 'phone removed',
  'id-number': 'ID removed',
};

export type ContextParts = { title: string | null; page: string; code: string | null };

export function splitContext(text: string): ContextParts {
  const codeAt = text.indexOf('\nCode:\n');
  const head = codeAt >= 0 ? text.slice(0, codeAt) : text;
  const code = codeAt >= 0 ? text.slice(codeAt + '\nCode:\n'.length) : null;
  const m = /^Title: (.*)\n?/.exec(head);
  return { title: m?.[1] ?? null, page: m ? head.slice(m[0].length) : head, code };
}

/** Text with redaction tokens shown as small labels. */
export function richText(text: string): Node[] {
  const out: Node[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)));
    out.push(
      m[1]
        ? el('span', { class: 'redacted', text: LABEL[m[1]] ?? 'removed', attrs: { title: m[0] } })
        : el('span', { class: 'truncated', text: '… trimmed to fit' }),
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)));
  return out;
}

const count = (s: string) => `${s.length.toLocaleString()} chars`;

export function contextView(text: string, opts: { testId?: string } = {}): HTMLElement {
  const { title, page, code } = splitContext(text);
  const section = (label: string, body: HTMLElement, chars: string) =>
    el('div', { class: 'ctx-section' }, [
      el('div', { class: 'ctx-head' }, [
        el('span', { text: label }),
        el('span', { class: 'count', text: chars }),
      ]),
      body,
    ]);

  const pageBody = el(
    'div',
    { class: 'ctx-body', attrs: { tabindex: '0', 'aria-label': 'Page text' } },
    [title ? el('div', { class: 'ctx-title', text: title }) : null, ...richText(page)],
  );
  return el('div', { class: 'ctx', attrs: opts.testId ? { 'data-testid': opts.testId } : {} }, [
    section('From the page', pageBody, count((title ?? '') + page)),
    code !== null
      ? section(
          'Your code',
          el(
            'pre',
            { class: 'ctx-body code', attrs: { tabindex: '0', 'aria-label': 'Code' } },
            richText(code),
          ),
          count(code),
        )
      : null,
  ]);
}
