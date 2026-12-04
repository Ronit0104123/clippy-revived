// Signal shapes per .kiro/specs/design.md. Produced by the content-script collectors
// (Task 4), consumed by the pure detector. No chrome.* anywhere in src/core.

/**
 * gibberish: mashed keys. nonsense: words that do nothing. broken: brackets that can't match.
 * syntax: the language's grammar can't read a line.
 */
export type CodeIssue = 'gibberish' | 'nonsense' | 'broken' | 'syntax';

export type Signal =
  | { kind: 'idle'; ms: number } // level: current idle duration (0 = active again)
  | { kind: 'edit'; count: number } // activity marker; typing alone is not struggle
  | { kind: 'revert' }
  | { kind: 'failedRun'; error?: string } // e.g. "Wrong Answer"
  // level: active time vs budget. exact: the user picked this time, so ask when it is reached.
  | { kind: 'timeOnTask'; ms: number; budgetMs: number; exact?: boolean }
  | { kind: 'offTrack'; issue: CodeIssue | null; ms: number } // level: how long the code has looked wrong
  | { kind: 'rewrite' } // wiped most of the code and started over
  | { kind: 'progress'; submitted?: boolean } // passing run or accepted submission: clears struggle
  | { kind: 'sectionReturn'; index: number }
  | { kind: 'dwell'; ms: number; regionIndex: number } // level: dwell on current region
  | { kind: 'rewind'; segmentStart: number; segmentEnd: number }; // seconds into video

export type SignalKind = Signal['kind'];
