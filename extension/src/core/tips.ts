import type { HintResponse } from '../shared/messages';
import type { CodeFinding } from './code-health';
import { findLanguage } from './languages';
import type { SyntaxClue } from './syntax';

// Ready-made help for problems Clippy can see by itself. No network, no model. The hint says where
// to look and what kind of thing is missing; the fix is separate and shown only when asked for.
// Tips use line numbers and brackets, never the user's own text.

export type Tip = HintResponse & {
  /** The answer to this small problem, behind its own button. */
  fix?: string;
  /** Where "more help" goes: always the first, gentlest hint. */
  next: { level: 1; label: string };
  /** The card's heading, when "Here's what to look at" doesn't fit. */
  title?: string;
};

const NEXT_HINT = { level: 1, label: 'Get a hint' } as const;

const CLUES: Record<SyntaxClue, string> = {
  end: 'Look at how it ends. Something is missing there.',
  bracket: 'Count its opening and closing brackets.',
  indent: 'Look at the spaces at the start of it, and at the line above.',
  word: "Read it word by word. One word or symbol doesn't work this way in this language.",
  unknown: 'Read it from left to right. A part is missing, or there is one too many.',
};

export function localTip(found: CodeFinding, language: string | null): Tip {
  const comment = findLanguage(language)?.line[0] ?? '//';
  return { line: found.line, ...words(found, comment) };
}

function words(found: CodeFinding, comment: string): Tip {
  const line = `Line ${found.line}`;
  switch (found.issue) {
    case 'gibberish':
      return {
        hint: `${line} doesn't look like code yet. Start from the example in the problem.`,
        steps: [
          'Copy the first example and work out its answer by hand.',
          'Write one sentence that says what you did to get that answer.',
          'Clear the line and turn that sentence into code, one small step at a time.',
        ],
        next: NEXT_HINT,
      };
    case 'nonsense':
      return {
        hint: `${line} is only words, so it doesn't do anything yet.`,
        steps: [
          'Decide what this line should do: store a value, check something, repeat or return.',
          `If it is a note to yourself, start the line with ${comment}.`,
        ],
        next: NEXT_HINT,
      };
    case 'syntax':
      return {
        hint: `${line} has a small mistake that stops the code from running.`,
        steps: [CLUES[found.clue], 'Compare it with a line of the same kind that works.'],
        ...(found.clue === 'unknown' ? {} : { fix: `${line}: ${found.fix}` }),
        next: NEXT_HINT,
      };
    case 'broken': {
      const { close, open, openLine } = found;
      return {
        hint: `The brackets don't match up around line ${found.line}.`,
        steps: [
          'Start at that line and go back, pairing each closing bracket with its opening one.',
          'Stop at the first one that has no partner of the same kind.',
        ],
        fix: open
          ? `${line} has "${close}", but the last open bracket is "${open}" on line ${openLine}.`
          : `${line} has a "${close}" with no matching bracket before it.`,
        next: NEXT_HINT,
      };
    }
  }
}

/**
 * LeetCode already says the code passed, so there is nothing to fix and no need to ask the AI.
 * `total` is set after a submit ("93 / 93 testcases passed"); a run only checks the examples.
 */
export function passedTip(r: { passed: number | null; total: number | null }): Tip {
  const next = { level: 1, label: 'Ask the AI anyway' } as const;
  if (r.total !== null && r.passed === r.total) {
    return {
      title: 'Your code passed',
      hint: `LeetCode ran your code on all ${r.total} tests and every one passed. It is correct.`,
      steps: [
        'Say in one or two sentences why it works. That is what sticks for next time.',
        'Want more practice? Check the runtime and memory, and see if you can do better.',
      ],
      next,
    };
  }
  return {
    title: 'The examples pass',
    hint: 'Your code passed the example tests. LeetCode has more tests it only runs when you submit.',
    steps: [
      'Before you submit, try one tricky input by hand: the smallest one, or one with repeats.',
      'Then press Submit to run every test.',
    ],
    next,
  };
}
