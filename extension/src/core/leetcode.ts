import { z } from 'zod';

// LeetCode-specific knowledge, kept pure. Budgets are the time a typical candidate
// should spend before reaching for a hint (practice) or the pace expected in an
// interview. Sources and reasoning: docs/leetcode-budgets.md.

export type Difficulty = 'easy' | 'medium' | 'hard';
export type PracticeMode = 'practice' | 'interview';
/** How the time is set: one of the presets, or one time of the user's own for every problem. */
export type PracticeStyle = PracticeMode | 'custom';

export const CUSTOM_MINUTES = { min: 5, max: 60, default: 30 } as const;

export const BUDGET_MIN: Record<PracticeMode, Record<Difficulty, number>> = {
  practice: { easy: 20, medium: 35, hard: 50 },
  interview: { easy: 15, medium: 25, hard: 40 },
};
/** Used until the difficulty badge is found. */
export const DEFAULT_DIFFICULTY: Difficulty = 'medium';

export function budgetMs(mode: PracticeMode, difficulty: Difficulty | null): number {
  return BUDGET_MIN[mode][difficulty ?? DEFAULT_DIFFICULTY] * 60_000;
}

/** The time to measure against, and whether it is the user's own (asks exactly then). */
export function timing(
  style: PracticeStyle,
  difficulty: Difficulty | null,
  customMinutes: number,
): { budgetMs: number; exact: boolean } {
  if (style === 'custom') return { budgetMs: customMinutes * 60_000, exact: true };
  return { budgetMs: budgetMs(style, difficulty), exact: false };
}

export function parseDifficulty(text: string | null | undefined): Difficulty | null {
  const t = text?.trim().toLowerCase();
  return t === 'easy' || t === 'medium' || t === 'hard' ? t : null;
}

/** "/problems/two-sum/description/" → "two-sum". Only on leetcode.com or local test pages. */
export function problemSlug(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.hostname === 'leetcode.com')
    return /^\/problems\/([a-z0-9-]+)/.exec(u.pathname)?.[1] ?? null;
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
    return /([a-z0-9-]+)\.html$/.exec(u.pathname)?.[1] ?? null;
  return null;
}

// ---- per-problem progress, persisted so a reload doesn't reset the clock ----

export const ProgressSchema = z.object({
  slug: z.string().max(120),
  difficulty: z.enum(['easy', 'medium', 'hard']).nullable().catch(null),
  activeMs: z.number().min(0).catch(0),
  failedRuns: z.number().int().min(0).catch(0),
  solved: z.boolean().catch(false),
  updatedAt: z.number().catch(0),
});
export type Progress = z.infer<typeof ProgressSchema>;

export const newProgress = (slug: string, now: number): Progress => ({
  slug,
  difficulty: null,
  activeMs: 0,
  failedRuns: 0,
  solved: false,
  updatedAt: now,
});

/** A run or submission finished. Passing the sample cases (Run) is not solving the problem. */
export function applyResult(p: Progress, r: { passed: boolean; submitted: boolean }): Progress {
  if (!r.passed) return { ...p, failedRuns: p.failedRuns + 1, solved: false };
  return r.submitted ? { ...p, solved: true } : p;
}

/** Time only counts while the tab is visible and the user did something recently. */
export const ACTIVE_WINDOW_MS = 2 * 60_000;

export function tickProgress(
  p: Progress,
  o: { now: number; elapsedMs: number; visible: boolean; lastActivity: number },
): Progress {
  const active = o.visible && o.now - o.lastActivity <= ACTIVE_WINDOW_MS && !p.solved;
  const step = Math.max(0, Math.min(o.elapsedMs, 5_000)); // clamp sleeps / throttled timers
  return active ? { ...p, activeMs: p.activeMs + step, updatedAt: o.now } : p;
}

/** Drop progress older than a few days so storage stays small. */
export const PROGRESS_TTL_MS = 3 * 24 * 60 * 60_000;
export const isStale = (p: Progress, now: number) => now - p.updatedAt > PROGRESS_TTL_MS;
