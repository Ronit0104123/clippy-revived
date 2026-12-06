import {
  addHint,
  lineOf,
  markSolved,
  type NoteEntry,
  type ProblemInfo,
  problemTitle,
} from '../core/notes';
import type { HintLevel, HintResponse } from '../shared/messages';
import { updateNote } from '../shared/notes-store';
import type { Progress } from '../core/leetcode';

// Turns what happens on a LeetCode problem into mistake notes. Everything stays on this device:
// chrome.storage.local, and the user's own notes folder if they connected one.

/** The line a hint is about: the reply's own field, or "line 7" in its text. */
export function hintLine(hint: HintResponse): number | undefined {
  const n = hint.line ?? Number(/\bline (\d{1,4})\b/i.exec(hint.hint)?.[1] ?? 0);
  return n > 0 ? n : undefined;
}

export function noteEntry(
  hint: HintResponse,
  level: HintLevel,
  sent: { code?: string; runResult?: string },
  now: number,
): NoteEntry {
  const line = hintLine(hint);
  const lineText = lineOf(sent.code, line);
  return {
    at: now,
    level,
    hint: hint.hint,
    steps: hint.steps.slice(0, 4).map((s) => s.slice(0, 300)),
    ...(line ? { line } : {}),
    ...(lineText ? { lineText } : {}),
    ...(sent.runResult ? { runResult: sent.runResult.slice(0, 600) } : {}),
  };
}

export function problemInfo(
  p: Progress,
  docTitle: string,
  language: string | undefined,
): ProblemInfo {
  return {
    slug: p.slug,
    title: problemTitle(docTitle, p.slug),
    difficulty: p.difficulty,
    language: language ? language.slice(0, 30) : null,
    minutes: Math.floor(p.activeMs / 60_000),
    failedRuns: p.failedRuns,
  };
}

/** Never lets a storage error reach the hint the user is waiting for. */
const quietly = (work: Promise<unknown>) => void work.catch(() => {});

export function recordHint(info: ProblemInfo, entry: NoteEntry, now = Date.now()): void {
  quietly(updateNote(info.slug, (n) => addHint(n, info, entry, now)));
}

/** Only problems that already have a note: solving one without help isn't a mistake. */
export function recordSolved(slug: string, now = Date.now()): void {
  quietly(updateNote(slug, (n) => (n ? markSolved(n, now) : null)));
}
