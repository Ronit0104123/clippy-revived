import type { Parser } from '@lezer/common';
import type { Language } from './languages';

// Real syntax errors, from a grammar, with a plain-words fix. The grammar decides IF something
// is wrong; the patterns below only explain it. Runs on the device and sends nothing.

/** What kind of thing to look for. Shown before the fix. */
export type SyntaxClue = 'end' | 'bracket' | 'indent' | 'word' | 'unknown';
export type SyntaxProblem = { index: number; fix: string; clue: SyntaxClue };

/** Lezer's Java grammar misreads the ">>" that closes nested generics, so split it. */
function prepare(text: string, lang: Language): string {
  if (lang.id !== 'java') return text;
  return text
    .split('\n')
    .map((l) => (/<[^;()]*<[^;]*>>/.test(l) ? l.replace(/>(?=>)(?!>\s*[\d(])/g, '> ') : l))
    .join('\n');
}

/** Line indexes of errors. Anything at the very end is just unfinished, or scrolled away. */
export function errorLines(parser: Parser, text: string, lang: Language): number[] {
  const src = prepare(text, lang);
  const end = src.trimEnd().length;
  const found: number[] = [];
  parser.parse(src).iterate({
    enter(n) {
      if (n.type.isError && n.from < end) found.push(src.slice(0, n.from).split('\n').length - 1);
    },
  });
  return [...new Set(found)].sort((a, b) => a - b);
}

const indentOf = (l: string) => l.length - l.trimStart().length;

/** An opening bracket that nothing later closes, before line `to`. */
function unclosedBefore(code: string[], to: number): { index: number; ch: string } | null {
  const stack: Array<{ index: number; ch: string }> = [];
  for (const [index, l] of code.entries())
    for (const ch of l) {
      if ('(['.includes(ch)) stack.push({ index, ch });
      else if (')]'.includes(ch)) stack.pop();
    }
  return stack.find((s) => s.index <= to) ?? null;
}

type Rule = [RegExp, string, SyntaxClue?];
const PYTHON: Rule[] = [
  [/^\s*else\s+if\b/, 'Python writes "else if" as "elif".'],
  [/(\+\+|--)\s*$|(\+\+|--)\s*[;)]/, 'Python has no ++ or --. Use += 1 or -= 1.'],
  [/&&|\|\|/, 'Python uses the words "and" and "or" instead of && and ||.'],
  [/(^|[\s(])![\w(]/, 'Python uses the word "not" instead of !.'],
  [
    /^\s*(var|let|const|int|float|string|auto)\s+\w+/,
    'Python needs no type or "var" before a name.',
  ],
  [/^\s*function\b/, 'Python starts a function with "def".'],
  [/^\s*(if|elif|while)\b[^=!<>]*[^=!<>:]=[^=]/, 'Use == to compare. A single = stores a value.'],
  [
    /^\s*(if|elif|else|for|while|def|class|try|except|finally|with|match|case)\b.*[^:\s]\s*$|^\s*(else|try|finally)\s*$/,
    'This line needs a ":" at the end.',
    'end',
  ],
];
const C_LIKE: Rule[] = [
  [/\belif\b/, 'Use "else if" here. "elif" is Python.'],
  [/^\s*def\s/, 'A function does not start with "def" here. That is Python.'],
];
const RULES: Record<string, Rule[]> = {
  python: PYTHON,
  javascript: [
    [/^\s*def\s/, 'JavaScript starts a function with "function", not "def".'],
    [/\b(and|or|not)\b/, 'Use &&, || and ! instead of the words and, or, not.'],
    ...C_LIKE,
  ],
  java: [[/\b(and|or|not)\b/, 'Use &&, || and ! instead of the words and, or, not.'], ...C_LIKE],
  c: C_LIKE,
  cpp: C_LIKE,
  php: C_LIKE,
  rust: [...C_LIKE, [/(\+\+|--)/, 'Rust has no ++ or --. Use += 1 or -= 1.']],
  go: [
    [/^\s*while\b/, 'Go has no "while". Use "for" with the condition.'],
    [/^\s*(const|let|var)?\s*\w+\s*=\s*\(.*\)\s*=>/, 'Go writes functions with "func".'],
    ...C_LIKE,
  ],
};
RULES.typescript = RULES.javascript ?? [];

/**
 * The first real syntax problem. `code` has comments and strings already blanked out, with the
 * same line numbers as `text`.
 */
export function findSyntaxProblem(
  parser: Parser,
  text: string[],
  code: string[],
  lang: Language,
  ignore: ReadonlySet<string> = new Set(),
): SyntaxProblem | null {
  for (const at of errorLines(parser, text.join('\n'), lang)) {
    if (ignore.has((text[at] ?? '').trim())) continue;
    const line = code[at] ?? '';
    let before = at - 1;
    while (before >= 0 && !code[before]?.trim()) before--;
    const prev = code[before] ?? '';

    if (lang.id === 'python') {
      // A function that has no body yet is unfinished, not wrong.
      const opened = /^\s*(def|class)\b.*:\s*$/.test(prev);
      if (opened && /^\s*(def|class|@)/.test(line) && indentOf(line) <= indentOf(prev)) continue;
      // The error can land on the line after the one that is missing something.
      const rule = [at, before].find((i) =>
        PYTHON.some(([re]) => i >= 0 && re.test((code[i] ?? '').trimEnd())),
      );
      const open = unclosedBefore(code, at);
      if (open)
        return {
          index: open.index,
          fix: `The "${open.ch}" on this line is never closed.`,
          clue: 'bracket',
        };
      if (/:\s*$/.test(prev) && line.trim() && indentOf(line) <= indentOf(prev))
        return {
          index: at,
          fix: 'Indent this line: it belongs to the line above that ends in ":".',
          clue: 'indent',
        };
      const hit = PYTHON.find(
        ([re]) => rule !== undefined && re.test((code[rule] ?? '').trimEnd()),
      );
      if (rule !== undefined && hit) return { index: rule, fix: hit[1], clue: hit[2] ?? 'word' };
      return {
        index: at,
        fix: "Python can't read this line. Check for a missing or extra part.",
        clue: 'unknown',
      };
    }

    const rule = (RULES[lang.id] ?? []).find(([re]) => re.test(line));
    if (rule) return { index: at, fix: rule[1], clue: rule[2] ?? 'word' };
    const open = unclosedBefore(code, at);
    if (open)
      return {
        index: open.index,
        fix: `The "${open.ch}" on this line is never closed.`,
        clue: 'bracket',
      };
    if (lang.semicolons && prev.trim() && !/[;{}(,:[&|+\-*/=<>?]\s*$/.test(prev))
      return { index: before, fix: 'This line is probably missing a ";" at the end.', clue: 'end' };
    return {
      index: at,
      fix: `${lang.name} can't read this line. Check for a missing or extra part.`,
      clue: 'unknown',
    };
  }
  return null;
}
