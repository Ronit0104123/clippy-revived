import type { Parser } from '@lezer/common';
import { findLanguage, type Language } from './languages';
import type { CodeIssue, Signal } from './signals';
import { errorLines, findSyntaxProblem, type SyntaxClue } from './syntax';

// Is the code in the editor heading somewhere, or clearly off track? Pure and local: it looks
// at the shape of the code, never at meaning, and nothing it reads leaves the tab.
// It leans towards silence: half-typed real code must not look wrong.

export type CodeLine = { n: number; text: string };

const KEYWORDS = new Set(
  (
    'abstract and as assert async auto await begin bool boolean break byte case catch char class ' +
    'const constexpr continue def default defer del delete do double elif else end ensure enum ' +
    'except explicit export extends extern false False final finally float fn for foreach from fun ' +
    'func function global go goto guard if impl implements import in include inline int interface ' +
    'is lambda let long loop match mod module mut mutable namespace new nil None nonlocal not null ' +
    'object of operator or override package pass print private protected pub public raise range ' +
    'register rescue return self short signed sizeof static string struct super switch template ' +
    'then this throw throws trait true True try type typedef typename typeof union unless unsafe ' +
    'unsigned until use using val var virtual void volatile where while with yield'
  ).split(' '),
);

const WORD = /[A-Za-z_$][\w$]*/g;
const ONLY_WORDS = /^[A-Za-z_$][\w$]*(?:\s+[A-Za-z_$][\w$]*)*$/;
const MASHED = /asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|zxcv|xcvb|cvbn/;

/** C library names: strncpy, strrchr, memcpy. */
const C_LIBRARY = /^(str|mem|wcs)[a-z]{2,5}$/;

/** Keyboard mashing rather than a name: long consonant runs, few vowels, or row slides. */
export function looksRandom(word: string): boolean {
  if (word.length < 6) return false;
  const w = word.toLowerCase();
  if (C_LIBRARY.test(w)) return false;
  if (MASHED.test(w) || /([a-z])\1{3,}/.test(w)) return true;
  // Short forms joined together (strBldr, nxt_ptr) are real names, so judge each part alone.
  const parts = word.split(/(?<=[a-z])(?=[A-Z])|[_$\d]+/);
  if (parts.some((p) => /[bcdfghjklmnpqrstvwxz]{6,}/i.test(p))) return true;
  const letters = w.replace(/[^a-z]/g, '');
  const vowels = letters.replace(/[^aeiouy]/g, '').length;
  return letters.length >= 9 && vowels / letters.length < 0.15;
}

const UNKNOWN: Language = {
  id: '',
  name: 'your language',
  line: ['//', '#'],
  quote: 'string',
  brackets: false,
};

/** Where a "/" starts a regular expression instead of dividing. */
const REGEX_MAY_START = /(^|[(,=:[!&|?{};>]|\breturn)\s*$/;
/** One regular expression; it may still be half typed. */
const REGEX = /^\/(?![*/])(?:\\(?:.|$)|\[(?:\\(?:.|$)|[^\]\\])*(?:\]|$)|[^/\\[])+(?:\/[a-z]*|$)/;

/** Blank out comments and strings, keeping one entry per line. */
export function stripCode(lines: string[], lang: Language): string[] {
  let until: string | null = null;
  return lines.map((line) => {
    let out = '';
    let i = 0;
    while (i < line.length) {
      if (until) {
        const end = line.indexOf(until, i);
        if (end < 0) return out;
        i = end + until.length;
        until = null;
        continue;
      }
      const rest = line.slice(i);
      const raw = lang.raw?.find((r) => rest.startsWith(r));
      if (raw || (lang.block && rest.startsWith(lang.block[0]))) {
        if (raw) out += '""';
        i += (raw ?? lang.block?.[0] ?? '').length;
        until = raw ?? lang.block?.[1] ?? null;
        continue;
      }
      if (lang.line.some((c) => rest.startsWith(c)) && !(lang.id === 'bash' && /[$\w]$/.test(out)))
        return out;
      // Racket writes one character as #\( and Rust writes lifetimes as 'a.
      // The last case is a bracket in quotes whose closing quote is not typed yet.
      const single = /^#\\\S|^'(?:\\.[^']*|[^'\\])'|^'[^'\\\w\s]$/.exec(rest)?.[0];
      if (single && (single[0] === '#' ? lang.id === 'racket' : lang.quote === 'char')) {
        out += '""';
        i += single.length;
        continue;
      }
      const regex = lang.regex && REGEX_MAY_START.test(out) ? REGEX.exec(rest)?.[0] : undefined;
      if (regex) {
        out += '""';
        i += regex.length;
        continue;
      }
      const ch = line[i] ?? '';
      if (ch === '"' || (ch === "'" && lang.quote === 'string')) {
        let j = i + 1;
        while (j < line.length && line[j] !== ch) j += line[j] === '\\' ? 2 : 1;
        out += '""';
        i = j + 1;
        continue;
      }
      out += ch;
      i++;
    }
    return out;
  });
}

const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

type Stray = { line: number; close: string; open?: string; openLine?: number };

/** A closing bracket that matches nothing. Unclosed ones are normal while typing. */
function findStrayBracket(code: string[]): Stray | null {
  const stack: Array<{ ch: string; line: number }> = [];
  for (const [i, text] of code.entries())
    for (const ch of text) {
      if ('([{'.includes(ch)) stack.push({ ch, line: i });
      else if (PAIRS[ch]) {
        const top = stack.pop();
        if (top?.ch === PAIRS[ch]) continue;
        return { line: i, close: ch, ...(top ? { open: top.ch, openLine: top.line + 1 } : {}) };
      }
    }
  return null;
}

export type CodeFinding =
  | { issue: 'gibberish' | 'nonsense'; line: number }
  | { issue: 'syntax'; line: number; fix: string; clue: SyntaxClue }
  | { issue: 'broken'; line: number; close: string; open?: string; openLine?: number };

export type InspectOptions = {
  /** The grammar for this language, when there is one and it has loaded. */
  parser?: Parser | null;
  /** Lines the grammar already disliked before the user typed anything (starter code). */
  ignore?: ReadonlySet<string>;
};

/** What is clearly wrong with this code and on which line, or null. */
export function inspectCode(
  lines: CodeLine[],
  language: string | null,
  opts: InspectOptions = {},
): CodeFinding | null {
  const lang = findLanguage(language) ?? UNKNOWN;
  const text = lines.map((l) => l.text);
  const code = stripCode(text, lang);
  const at = (i: number) => lines[i]?.n ?? i + 1;

  const seen = new Map<string, number>();
  for (const w of code.join('\n').match(WORD) ?? []) seen.set(w, (seen.get(w) ?? 0) + 1);
  // Real names get used again; mashed keys don't.
  const mashed = (w: string) => seen.get(w) === 1 && !KEYWORDS.has(w) && looksRandom(w);

  if ([...seen.keys()].filter(mashed).length >= 2) {
    const i = code.findIndex((l) => (l.match(WORD) ?? []).some(mashed));
    return { issue: 'gibberish', line: at(i) };
  }

  let nonsense: number | null = null;
  let depth = 0;
  let continued = false;
  for (const [i, raw] of code.entries()) {
    const line = raw.trim().replace(/;+$/, '').trim();
    if (line && depth <= 0 && !continued && ONLY_WORDS.test(line)) {
      const words = line.split(/\s+/);
      if (!words.some((w) => KEYWORDS.has(w))) {
        if (words.some(mashed)) return { issue: 'gibberish', line: at(i) };
        const idle = words.length > 1 || (line.length >= 4 && seen.get(line) === 1);
        if (idle && lang.plainWords) nonsense ??= at(i);
      }
    }
    for (const ch of raw) {
      if ('(['.includes(ch)) depth++;
      else if (')]'.includes(ch)) depth = Math.max(0, depth - 1);
    }
    if (line) continued = /[\\,+\-*/=&|?<>.]$/.test(line);
  }
  if (nonsense !== null) return { issue: 'nonsense', line: nonsense };

  // The rest needs to see the code from its first line.
  if (!lines.every((l, i) => l.n === i + 1)) return null;
  const stray = lang.brackets ? findStrayBracket(code) : null;
  if (stray) return { issue: 'broken', ...stray, line: at(stray.line) };
  const problem =
    opts.parser && findSyntaxProblem(opts.parser, text, code, lang, opts.ignore ?? new Set());
  return problem
    ? { issue: 'syntax', line: at(problem.index), fix: problem.fix, clue: problem.clue }
    : null;
}

export const findCodeIssue = (lines: CodeLine[], language: string | null): CodeIssue | null =>
  inspectCode(lines, language)?.issue ?? null;

const REWRITE_MIN_CHARS = 60;
const REWRITE_DROP = 0.5;
const RECENT_EDIT_MS = 4_000;
const MAX_STEP_MS = 5_000;
/** Still typing on the bad line: leave them alone until they move on or pause this long. */
const SETTLE_MS = 8_000;

/**
 * Follows the editor over time. Reports how long the code has looked wrong, and each time the
 * user wipes most of what they wrote.
 */
export function createCodeTracker() {
  let finding: CodeFinding | null = null;
  let key = '';
  let ms = 0;
  let last: number | null = null;
  let language: string | null = null;
  let languageAt = 0;
  let starter: Set<string> | null = null;
  let prev: CodeLine[] = [];
  let editedLine: number | null = null;
  /** Size of what was there before they typed, and the most they have added to it. */
  let base = 0;
  let peak = 0;

  return {
    /** The latest problem and how long it has lasted. */
    finding: () => (finding ? { finding, language, ms } : null),

    update(o: {
      lines: CodeLine[];
      language: string | null;
      parser?: Parser | null;
      now: number;
      lastEdit: number;
      active: boolean;
    }): Signal[] {
      const step = last === null ? 0 : Math.max(0, Math.min(o.now - last, MAX_STEP_MS));
      if (last === null || o.language !== language) {
        languageAt = o.now;
        starter = null;
      }
      last = o.now;

      const changed = o.lines.find((l) => prev.find((q) => q.n === l.n)?.text !== l.text);
      if (changed && prev.length) editedLine = changed.n;
      prev = o.lines;

      // Starter code can look unfinished to a grammar. Remember it before the user types.
      const lang = findLanguage(o.language);
      if (o.parser && lang && !starter) {
        const text = o.lines.map((l) => l.text);
        starter = new Set(
          o.lastEdit <= languageAt
            ? errorLines(o.parser, text.join('\n'), lang).map((i) => (text[i] ?? '').trim())
            : [],
        );
      }

      finding = o.active
        ? inspectCode(o.lines, o.language, {
            parser: o.parser ?? null,
            ignore: starter ?? new Set(),
          })
        : null;
      // The clock belongs to one problem on one line, so fixing it and breaking another restarts.
      const line = finding?.line;
      const nextKey = !finding
        ? ''
        : finding.issue === 'gibberish'
          ? 'gibberish'
          : `${finding.issue}:${o.lines.find((l) => l.n === line)?.text.trim()}`;
      const typingHere = editedLine === line && o.now - o.lastEdit < SETTLE_MS;
      if (!finding || nextKey !== key) ms = 0;
      else if (finding.issue === 'gibberish' || !typingHere) ms += step;
      key = nextKey;
      const out: Signal[] = [{ kind: 'offTrack', issue: finding?.issue ?? null, ms }];

      // Only trust sizes when the top of the file is on screen (editors hide other lines).
      const size = o.lines.reduce((n, l) => n + l.text.trim().length, 0);
      if (o.language !== language) {
        language = o.language;
        base = o.lastEdit <= languageAt ? size : 0;
        peak = size - base;
      } else if (o.lines.every((l, i) => l.n === i + 1)) {
        const typed = o.now - o.lastEdit <= RECENT_EDIT_MS;
        // Count only their own code: long starter code would hide that a short answer was wiped.
        // Reopened work is part of `base`, so wiping into that counts too.
        const wiped = (from: number, to: number) =>
          from >= REWRITE_MIN_CHARS && from - to >= from * REWRITE_DROP;
        const mine = Math.max(0, size - base);
        if (wiped(peak, mine) || wiped(base, Math.min(base, size))) {
          if (typed) out.push({ kind: 'rewrite' });
          base = Math.min(base, size);
          peak = size - base;
        } else peak = Math.max(peak, mine);
      }
      return out;
    },
  };
}
