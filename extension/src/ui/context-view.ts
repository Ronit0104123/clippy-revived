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

export type ContextParts = { title: string | null; page: string };

/** Everything that is (or was) sent for a hint, as separate pieces. */
export type ContextInput = {
  contextText: string;
  code?: string | undefined;
  language?: string | undefined;
  runResult?: string | undefined;
  /** Code mode was on for this request: the reply could include full code. */
  allowCode?: boolean | undefined;
  /** A chat request: the conversation that was sent along with the page and code. */
  chat?: Array<{ role: string; text: string }> | undefined;
};

export function splitContext(text: string): ContextParts {
  const m = /^Title: (.*)\n?/.exec(text);
  return { title: m?.[1] ?? null, page: m ? text.slice(m[0].length) : text };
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

export function contextView(input: ContextInput, opts: { testId?: string } = {}): HTMLElement {
  const { title, page } = splitContext(input.contextText);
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
    input.allowCode
      ? el('p', {
          class: 'ctx-note',
          text: input.chat
            ? 'Code mode was on: a reply can include full code.'
            : 'Code mode was on: a level 3 reply can include full code.',
          attrs: { 'data-testid': 'code-mode-note' },
        })
      : null,
    input.chat?.length
      ? section(
          'Your chat messages',
          el(
            'div',
            { class: 'ctx-body', attrs: { tabindex: '0', 'aria-label': 'Chat messages' } },
            input.chat.map((m) =>
              el('p', { class: 'ctx-turn' }, [
                el('b', { text: m.role === 'user' ? 'You: ' : 'Clippy: ' }),
                document.createTextNode(m.text),
              ]),
            ),
          ),
          `${input.chat.length} message${input.chat.length === 1 ? '' : 's'}`,
        )
      : null,
    section('From the page', pageBody, count((title ?? '') + page)),
    input.runResult
      ? section(
          'Latest run result',
          el(
            'pre',
            { class: 'ctx-body', attrs: { tabindex: '0', 'aria-label': 'Latest run result' } },
            richText(input.runResult),
          ),
          count(input.runResult),
        )
      : null,
    input.code
      ? section(
          input.language ? `Your code (${input.language})` : 'Your code',
          el(
            'pre',
            { class: 'ctx-body code', attrs: { tabindex: '0', 'aria-label': 'Code' } },
            richText(input.code),
          ),
          count(input.code),
        )
      : null,
  ]);
}
