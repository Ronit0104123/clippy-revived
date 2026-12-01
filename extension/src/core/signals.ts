// Signal shapes per .kiro/specs/design.md. Produced by the content-script collectors
// (Task 4), consumed by the pure detector. No chrome.* anywhere in src/core.

export type Signal =
  | { kind: 'idle'; ms: number } // level: current idle duration (0 = active again)
  | { kind: 'edit'; count: number } // activity marker; typing alone is not struggle
  | { kind: 'revert' }
  | { kind: 'failedRun'; error?: string } // e.g. "Wrong Answer"
  | { kind: 'timeOnTask'; ms: number; budgetMs: number } // level: active time vs budget
  | { kind: 'progress' } // passing run / accepted submission: clears struggle
  | { kind: 'sectionReturn'; index: number }
  | { kind: 'dwell'; ms: number; regionIndex: number } // level: dwell on current region
  | { kind: 'rewind'; segmentStart: number; segmentEnd: number }; // seconds into video

export type SignalKind = Signal['kind'];
