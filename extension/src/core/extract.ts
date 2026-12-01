import type { PageType } from '../shared/messages';
import { redact } from './redact';

// Builds the exact text that would be sent, after the user says yes.
// Reads visible text nodes only; never reads form field values (except the code editor,
// which is the thing the user is stuck on). Everything is redacted, then truncated.

export const EDITOR_SELECTOR = '.monaco-editor, .cm-editor, .CodeMirror, [data-clippy-editor]';
export const DEFAULT_MAX_CHARS = 3500;

const SKIP =
  'script, style, noscript, template, svg, canvas, iframe, input, textarea, select, option, ' +
  '[contenteditable="true"], [aria-hidden="true"], [hidden], [data-clippy], ' +
  EDITOR_SELECTOR;

const SENSITIVE_FIELD =
  'input[type=password], input[type=email], input[type=tel], input[type=number], ' +
  '[autocomplete*="cc-"], [name*="card" i], [name*="cvv" i], [name*="payment" i]';

const BLOCK =
  'p, li, h1, h2, h3, h4, h5, h6, pre, td, th, dt, dd, blockquote, figcaption, div, section, article';

export type ExtractOptions = {
  isVisible?: (el: Element) => boolean;
  maxChars?: number;
};

export type Extracted = { text: string; truncated: boolean; redactions: number };

export function defaultIsVisible(el: Element): boolean {
  if (
    typeof (el as HTMLElement).checkVisibility === 'function' &&
    !(el as HTMLElement).checkVisibility()
  )
    return false;
  const r = el.getBoundingClientRect();
  const h = window.innerHeight;
  return r.bottom > -h * 0.5 && r.top < h * 1.5 && r.width > 0 && r.height > 0;
}

function readEditor(doc: Document): string {
  const editor = doc.querySelector(EDITOR_SELECTOR);
  if (!editor) return '';
  const monacoLines = [...editor.querySelectorAll<HTMLElement>('.view-line')];
  if (monacoLines.length)
    return monacoLines
      .sort((a, b) => parseFloat(a.style.top || '0') - parseFloat(b.style.top || '0'))
      .map((l) => (l.textContent ?? '').replace(/\u00a0/g, ' '))
      .join('\n');
  const cm = editor.querySelectorAll('.cm-line, .CodeMirror-line');
  if (cm.length) return [...cm].map((l) => l.textContent ?? '').join('\n');
  const field = editor.matches('textarea') ? editor : editor.querySelector('textarea');
  if (field instanceof HTMLTextAreaElement && !field.matches(SENSITIVE_FIELD)) return field.value;
  return '';
}

export function extractContext(
  doc: Document,
  pageType: PageType,
  opts: ExtractOptions = {},
): Extracted {
  const isVisible = opts.isVisible ?? defaultIsVisible;
  const maxChars = opts.maxChars ?? DEFAULT_MAX_CHARS;

  const lines: string[] = [];
  const push = (s: string) => {
    const t = s.replace(/\s+/g, ' ').trim();
    if (t && t !== lines[lines.length - 1]) lines.push(t);
  };

  if (doc.title) push(`Title: ${doc.title}`);

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let block: Element | null = null;
  let buf = '';
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || parent.closest(SKIP) || !isVisible(parent)) continue;
    const b = parent.closest(BLOCK);
    if (b !== block) {
      push(buf);
      buf = '';
      block = b;
    }
    buf += n.textContent ?? '';
  }
  push(buf);

  let text = lines.join('\n');
  if (pageType === 'coding') {
    const code = readEditor(doc).trim();
    if (code) text += `\nCode:\n${code}`;
  }

  const count = (s: string) => (s.match(/\[(email|card|secret|phone|id-number)\]/g) ?? []).length;
  const before = count(text);
  const clean = redact(text);
  const redactions = count(clean) - before;

  const truncated = clean.length > maxChars;
  const marker = '\n…[truncated]';
  return {
    text: truncated ? clean.slice(0, maxChars - marker.length) + marker : clean,
    truncated,
    redactions,
  };
}
