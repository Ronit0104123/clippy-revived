import type { HintResponse } from '../shared/messages';
import type { CodeFinding } from './code-health';
import { findLanguage } from './languages';

// Ready-made first nudges for problems Clippy can see by itself. No network, no model, and
// they never name an approach. They use line numbers and brackets, never the user's own text.

export type Tip = HintResponse & {
  /** Where "more help" goes: a first real hint, or the approach when there is no code to review. */
  next: { level: 1 | 2; label: string };
};

const NEXT_HINT = { level: 1, label: 'Get a hint' } as const;
const NEXT_APPROACH = { level: 2, label: 'Show the approach' } as const;

export function localTip(found: CodeFinding, language: string | null): Tip {
  const comment = findLanguage(language)?.line[0] ?? '//';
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
        next: NEXT_APPROACH,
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
        hint: `${line}: ${found.fix}`,
        steps: ['Fix this line first. Later errors often go away with it.', 'Run the code again.'],
        next: NEXT_HINT,
      };
    case 'broken': {
      const { close, open, openLine } = found;
      return {
        hint: open
          ? `${line} has "${close}", but the last open bracket is "${open}" on line ${openLine}.`
          : `${line} has a "${close}" with no matching bracket before it.`,
        steps: [
          open
            ? `Match the pair: change or add a bracket so "${open}" is closed first.`
            : `Remove the extra "${close}", or add the bracket that should open it.`,
          'Run the code again.',
        ],
        next: NEXT_HINT,
      };
    }
  }
}
