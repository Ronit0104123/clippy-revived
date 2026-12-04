import {
  LanguageSchema,
  MAX_CODE_CHARS,
  MAX_RUN_RESULT_CHARS,
  type PageType,
} from '../shared/messages';
import type { CodeLine } from './code-health';
import { redact } from './redact';

// Builds the exact text that would be sent, after the user says yes.
// Reads visible text nodes only; never reads form field values (except the code editor,
// which is the thing the user is stuck on). Everything is redacted, then truncated.
//
// Coding pages produce three separate pieces so the model can tell them apart:
//   text       the problem page (title, statement), without the editor or the run result
//   code       the editor contents, redacted, every line numbered ("7: ...")
//   runResult  the latest run as the page shows it (input, expected, output, error), or the
//              "Accepted" panel when it passed

export const EDITOR_SELECTOR = '.monaco-editor, .cm-editor, .CodeMirror, [data-clippy-editor]';
export const DEFAULT_MAX_CHARS = 3500;

/** Status line LeetCode shows when a run or submission fails. */
export const RUN_FAILURE_RE =
  /^(Wrong Answer|Runtime Error|Time Limit Exceeded|Memory Limit Exceeded|Compile Error|Output Limit Exceeded)\b/;

/** Status line LeetCode shows when a run or submission passes. */
export const RUN_PASS_RE = /^Accepted\b/;

/** The problem statement on LeetCode. */
export const STATEMENT_SELECTOR = '[data-track-load="description_content"]';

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
  maxCodeChars?: number;
  maxRunResultChars?: number;
  /** Leave out an "Accepted" panel: the code has changed since it was judged. */
  skipPass?: boolean;
};

export type Extracted = {
  text: string;
  truncated: boolean;
  redactions: number;
  /** Editor contents, redacted, each line prefixed with its number. Coding pages only. */
  code?: string;
  /** Editor language id when the editor tells us (e.g. "python"). */
  language?: string;
  /** The latest run, redacted: a failure, or else a pass. Coding pages only. */
  runResult?: string;
};

/** Everything that would leave the tab for this request, in characters. */
export const extractedChars = (e: Extracted) =>
  e.text.length + (e.code?.length ?? 0) + (e.runResult?.length ?? 0);

const TRUNCATED = '…[truncated]';
const REDACTION_TOKEN = /\[(email|card|secret|phone|id-number)\]/g;
const countTokens = (s: string) => (s.match(REDACTION_TOKEN) ?? []).length;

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

// ---- the code editor ----

type EditorRead = { lines: CodeLine[]; language: string | null };

/** Language id the editor advertises (Monaco sets data-mode-id). Never guessed from the code. */
function readLanguage(editor: Element): string | null {
  const raw =
    editor.getAttribute('data-clippy-language') ??
    editor.getAttribute('data-mode-id') ??
    editor.closest('[data-mode-id]')?.getAttribute('data-mode-id') ??
    editor.querySelector('[data-mode-id]')?.getAttribute('data-mode-id') ??
    null;
  const ok = raw ? LanguageSchema.safeParse(raw.trim().toLowerCase()) : null;
  return ok?.success ? ok.data : null;
}

/**
 * Monaco only renders the lines in view, so a line's position in the DOM is not its line
 * number. The gutter shows the real numbers; match each line to its gutter label by `top`.
 * If any line has no label, fall back to counting from 1.
 */
function numberedLines(editor: Element, viewLines: HTMLElement[]) {
  const top = (e: HTMLElement) => parseFloat(e.style.top || '0');
  const gutter = new Map<number, number>();
  for (const o of editor.querySelectorAll<HTMLElement>('.margin-view-overlays > div')) {
    const n = parseInt(o.querySelector('.line-numbers')?.textContent ?? '', 10);
    if (Number.isFinite(n) && n > 0) gutter.set(top(o), n);
  }
  const sorted = [...viewLines].sort((a, b) => top(a) - top(b));
  const numbers = sorted.map((l) => gutter.get(top(l)));
  const labelled = numbers.every((n) => n !== undefined);
  return sorted.map((line, i) => ({ n: labelled ? (numbers[i] as number) : i + 1, line }));
}

const monacoLines = (editor: Element, viewLines: HTMLElement[]): CodeLine[] =>
  numberedLines(editor, viewLines).map(({ n, line }) => ({
    n,
    text: (line.textContent ?? '').replace(/\u00a0/g, ' '),
  }));

/** The element that shows line `n` of the editor, if it is on screen. */
export function findLineElement(doc: Document, n: number): HTMLElement | null {
  const editor = doc.querySelector(EDITOR_SELECTOR);
  if (!editor) return null;
  const view = [...editor.querySelectorAll<HTMLElement>('.view-line')];
  if (view.length) return numberedLines(editor, view).find((l) => l.n === n)?.line ?? null;
  return editor.querySelectorAll<HTMLElement>('.cm-line, .CodeMirror-line')[n - 1] ?? null;
}

/**
 * The whole file from Monaco, if the page-world helper (content/page-code.iife.ts) is there to give it.
 * Monaco draws only the lines in view, so the DOM alone misses the rest of a long solution.
 * The request is a DOM event and the answer an attribute, so this stays a plain DOM read.
 */
function monacoModelText(doc: Document): string | null {
  doc.dispatchEvent(new CustomEvent('clippy:read-code'));
  return doc.documentElement.getAttribute('data-clippy-code');
}

export function readEditor(doc: Document): EditorRead | null {
  const editor = doc.querySelector(EDITOR_SELECTOR);
  if (!editor) return null;
  const language = readLanguage(editor);
  if (editor.classList.contains('monaco-editor')) {
    const whole = monacoModelText(doc);
    if (whole !== null)
      return {
        lines: whole.split(/\r?\n/).map((text, i) => ({ n: i + 1, text })),
        language,
      };
  }
  const viewLines = [...editor.querySelectorAll<HTMLElement>('.view-line')];
  if (viewLines.length) return { lines: monacoLines(editor, viewLines), language };
  const plain = (texts: string[]): EditorRead => ({
    lines: texts.map((text, i) => ({ n: i + 1, text })),
    language,
  });
  const cm = editor.querySelectorAll('.cm-line, .CodeMirror-line');
  if (cm.length) return plain([...cm].map((l) => l.textContent ?? ''));
  const field = editor.matches('textarea') ? editor : editor.querySelector('textarea');
  if (field instanceof HTMLTextAreaElement && !field.matches(SENSITIVE_FIELD))
    return plain(field.value.split('\n'));
  return null;
}

/**
 * Redact each line, then number it ("7: ..."). Numbering comes last so the prefix can never
 * change what a redaction pattern matches. Lines the editor did not render show as "…".
 * Whole lines are dropped to fit the cap, and a marker line says so.
 */
export function numberCode(
  read: CodeLine[],
  maxChars = MAX_CODE_CHARS,
): { code: string; truncated: boolean; redactions: number } | null {
  if (read.every((l) => !l.text.trim())) return null;
  let redactions = 0;
  const out: string[] = [];
  let prev = 0;
  for (const l of read) {
    if (l.n > prev + 1) out.push('…');
    const clean = redact(l.text.replace(/\s+$/, ''));
    redactions += countTokens(clean) - countTokens(l.text);
    out.push(clean ? `${l.n}: ${clean}` : `${l.n}:`);
    prev = l.n;
  }
  const full = out.join('\n');
  if (full.length <= maxChars) return { code: full, truncated: false, redactions };

  const room = maxChars - TRUNCATED.length - 1;
  const kept: string[] = [];
  let used = 0;
  for (const line of out) {
    const add = line.length + (kept.length ? 1 : 0);
    if (used + add > room) break;
    kept.push(line);
    used += add;
  }
  if (!kept.length) kept.push((out[0] ?? '').slice(0, room));
  return { code: [...kept, TRUNCATED].join('\n'), truncated: true, redactions };
}

// ---- visible page text ----

/** Visible text under `root`, one entry per block element, consecutive duplicates dropped. */
function collectLines(root: Node, isVisible: (el: Element) => boolean, exclude: Element | null) {
  const lines: string[] = [];
  const push = (s: string) => {
    const t = s.replace(/\s+/g, ' ').trim();
    if (t && t !== lines[lines.length - 1]) lines.push(t);
  };
  const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
  );
  let block: Element | null = null;
  let buf = '';
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || parent.closest(SKIP) || exclude?.contains(parent) || !isVisible(parent))
      continue;
    const b = parent.closest(BLOCK);
    if (b !== block) {
      push(buf);
      buf = '';
      block = b;
    }
    buf += n.textContent ?? '';
  }
  push(buf);
  return lines;
}

// ---- the latest run ----

const RESULT_LOOKAROUND = 7; // how many ancestors to climb looking for the whole result panel
const RESULT_PANEL_MAX = 8000; // a bigger ancestor is the page, not the result
const RESULT_EXTRA_LEVELS = 2; // after the first ancestor with content, how far to look for "Expected"

/** Status lines that match `re`, visible and outside the editor and the problem statement. */
function* statusLines(doc: Document, isVisible: (el: Element) => boolean, re: RegExp) {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const head = (n.textContent ?? '').trim();
    const parent = n.parentElement;
    if (!parent || head.length > 80 || !re.test(head)) continue;
    if (parent.closest(SKIP) || parent.closest(STATEMENT_SELECTOR) || !isVisible(parent)) continue;
    yield { parent, head };
  }
}

/** The ancestors of a status line that could still be its result panel, smallest first. */
function* panelsAround(start: Element) {
  let cur = start;
  for (let i = 0; i < RESULT_LOOKAROUND; i++) {
    const up: Element | null = cur.parentElement;
    if (!up || up === start.ownerDocument.body) return;
    if (up.querySelector(EDITOR_SELECTOR) || up.querySelector(STATEMENT_SELECTOR)) return;
    if ((up.textContent ?? '').length > RESULT_PANEL_MAX) return;
    yield up;
    cur = up;
  }
}

/**
 * Find the panel that shows a failed run: the status line ("Wrong Answer") plus whatever sits
 * with it (input, output, expected, error). Climbs from the status line to the smallest
 * ancestor that has the "Expected" label, or else the first with more than the status line.
 */
export function findRunResult(doc: Document, isVisible: (el: Element) => boolean): Element | null {
  for (const { parent, head } of statusLines(doc, isVisible, RUN_FAILURE_RE)) {
    let best: Element | null = null;
    let extra = 0;
    for (const up of panelsAround(parent)) {
      const size = (up.textContent ?? '').length;
      if (/\bExpected\b/i.test(up.textContent ?? '')) {
        best = up;
        break;
      }
      if (!best && size > head.length + 20) best = up;
      else if (best && ++extra >= RESULT_EXTRA_LEVELS) break;
    }
    if (best) return best;
  }
  return null;
}

export type PassedRun = {
  /** The "Accepted" line itself. */
  status: Element;
  /** The whole result panel around it. */
  panel: Element;
  /** "93 / 93 testcases passed" after a submit; null after a run of the examples. */
  passed: number | null;
  total: number | null;
};

/** An element whose whole text is this label. Page text runs together, so match labels whole. */
const hasLabel = (root: Element, label: string) =>
  [...root.querySelectorAll('*')].some(
    (e) => !e.childElementCount && e.textContent?.trim() === label,
  );

const PASS_COUNT_RE = /(\d+)\s*\/\s*(\d+)\s*test\s*cases?\s+passed/i;

/**
 * Find a run that passed, when no failure shows. The "Accepted" line must sit in a real result
 * panel: one with "N / N testcases passed" (a submit) or the example's input and output (a run).
 * That keeps out other places the word shows up, like the problem's "Accepted 3.4M" count or the
 * list of old submissions.
 */
export function findPassedRun(
  doc: Document,
  isVisible: (el: Element) => boolean,
): PassedRun | null {
  if (findRunResult(doc, isVisible)) return null;
  for (const { parent } of statusLines(doc, isVisible, RUN_PASS_RE)) {
    for (const up of panelsAround(parent)) {
      const text = up.textContent ?? '';
      const count = PASS_COUNT_RE.exec(text);
      if (count) {
        if (count[1] !== count[2]) return null; // not a real pass
        return { status: parent, panel: up, passed: Number(count[1]), total: Number(count[2]) };
      }
      if (hasLabel(up, 'Input') && hasLabel(up, 'Output')) {
        return { status: parent, panel: up, passed: null, total: null };
      }
    }
  }
  return null;
}

function readRunResult(
  panel: Element,
  isVisible: (el: Element) => boolean,
  maxChars: number,
): { text: string; truncated: boolean; redactions: number } | null {
  const raw = collectLines(panel, isVisible, null).join('\n');
  if (!raw) return null;
  const clean = redact(raw);
  const redactions = countTokens(clean) - countTokens(raw);
  if (clean.length <= maxChars) return { text: clean, truncated: false, redactions };
  return {
    text: clean.slice(0, maxChars - TRUNCATED.length - 1) + `\n${TRUNCATED}`,
    truncated: true,
    redactions,
  };
}

export function extractContext(
  doc: Document,
  pageType: PageType,
  opts: ExtractOptions = {},
): Extracted {
  const isVisible = opts.isVisible ?? defaultIsVisible;
  const maxChars = opts.maxChars ?? DEFAULT_MAX_CHARS;

  // The run result is sent on its own, so keep it out of the page text.
  const panel =
    pageType === 'coding'
      ? (findRunResult(doc, isVisible) ??
        (opts.skipPass ? null : (findPassedRun(doc, isVisible)?.panel ?? null)))
      : null;
  const lines = collectLines(doc.body, isVisible, panel);
  const title = doc.title.replace(/\s+/g, ' ').trim();
  const raw = [...(title ? [`Title: ${title}`] : []), ...lines].join('\n');

  const clean = redact(raw);
  let redactions = countTokens(clean) - countTokens(raw);
  const textTruncated = clean.length > maxChars;
  const out: Extracted = {
    text: textTruncated
      ? clean.slice(0, maxChars - TRUNCATED.length - 1) + `\n${TRUNCATED}`
      : clean,
    truncated: textTruncated,
    redactions: 0,
  };

  if (pageType === 'coding') {
    const editor = readEditor(doc);
    const numbered = editor ? numberCode(editor.lines, opts.maxCodeChars ?? MAX_CODE_CHARS) : null;
    if (editor && numbered) {
      out.code = numbered.code;
      if (editor.language) out.language = editor.language;
      out.truncated ||= numbered.truncated;
      redactions += numbered.redactions;
    }
    const run = panel
      ? readRunResult(panel, isVisible, opts.maxRunResultChars ?? MAX_RUN_RESULT_CHARS)
      : null;
    if (run) {
      out.runResult = run.text;
      out.truncated ||= run.truncated;
      redactions += run.redactions;
    }
  }
  out.redactions = redactions;
  return out;
}

// ---- YouTube: send what the struggle is about, not the page (comments, feed) ----

export type Caption = { t: number; text: string };
export type VideoInfo = {
  title: string;
  channel: string;
  description: string;
  /** the part being re-watched, in seconds */
  segment: { start: number; end: number } | null;
  captions: Caption[];
};

const CAPTION_MARGIN_S = 15;
const DESCRIPTION_MAX = 600;

export const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

export function buildVideoContext(v: VideoInfo, maxChars = DEFAULT_MAX_CHARS): Extracted {
  const lines: string[] = [];
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (v.title) lines.push(`Title: ${clean(v.title)}`);
  if (v.channel) lines.push(`Channel: ${clean(v.channel)}`);
  if (v.segment) {
    lines.push(`Keeps re-watching: ${fmtClock(v.segment.start)}–${fmtClock(v.segment.end)}`);
    const near = v.captions.filter(
      (c) => c.t >= v.segment!.start - CAPTION_MARGIN_S && c.t <= v.segment!.end + CAPTION_MARGIN_S,
    );
    const seen = new Set<string>();
    const unique = near.filter((c) => {
      const k = clean(c.text);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (unique.length) {
      lines.push('Captions from that part:');
      for (const c of unique) lines.push(`[${fmtClock(c.t)}] ${clean(c.text)}`);
    } else {
      lines.push('Captions: not available (captions were off).');
    }
  }
  const desc = clean(v.description).slice(0, DESCRIPTION_MAX);
  if (desc) lines.push(`Description: ${desc}`);

  const text = lines.join('\n');
  const count = (s: string) => (s.match(/\[(email|card|secret|phone|id-number)\]/g) ?? []).length;
  const red = redact(text);
  const redactions = count(red) - count(text);
  const truncated = red.length > maxChars;
  const marker = '\n…[truncated]';
  return {
    text: truncated ? red.slice(0, maxChars - marker.length) + marker : red,
    truncated,
    redactions,
  };
}
