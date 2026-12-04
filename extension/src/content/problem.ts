import {
  applyResult,
  type Difficulty,
  isStale,
  newProgress,
  parseDifficulty,
  type PracticeStyle,
  type Progress,
  ProgressSchema,
  tickProgress,
  timing,
} from '../core/leetcode';
import type { Signal } from '../core/signals';

// Per-problem tracker for LeetCode: difficulty, active time, failed runs, solved.
// Progress lives in chrome.storage.local under "progress:<slug>" so a reload or a
// second visit the same day keeps the clock. Entries expire after a few days.

const SAVE_EVERY_MS = 10_000;

export function probeDifficulty(doc: Document = document): Difficulty | null {
  const el = doc.querySelector('[data-difficulty], [class*="text-difficulty-"]');
  if (!el) return null;
  return parseDifficulty(el.getAttribute('data-difficulty') ?? el.textContent);
}

export async function pruneStaleProgress(now = Date.now()): Promise<void> {
  const all = await chrome.storage.local.get(null);
  const stale = Object.entries(all)
    .filter(([k]) => k.startsWith('progress:'))
    .filter(([, v]) => {
      const p = ProgressSchema.safeParse(v);
      return !p.success || isStale(p.data, now);
    })
    .map(([k]) => k);
  if (stale.length) await chrome.storage.local.remove(stale);
}

export async function createProblemTracker(slug: string) {
  const key = `progress:${slug}`;
  const now = Date.now();
  const stored = ProgressSchema.safeParse((await chrome.storage.local.get(key))[key]);
  let p: Progress =
    stored.success && !isStale(stored.data, now) ? stored.data : newProgress(slug, now);
  let lastTick = now;
  let lastSave = 0;

  const save = () => {
    lastSave = Date.now();
    // Fails only when the extension was just reloaded; the next copy saves instead.
    chrome.storage?.local.set({ [key]: p }).catch(() => {});
  };

  return {
    get: () => p,
    timing: (style: PracticeStyle, customMinutes: number) =>
      timing(style, p.difficulty, customMinutes),
    onSignal(s: Signal) {
      if (s.kind === 'failedRun') p = applyResult(p, { passed: false, submitted: false });
      else if (s.kind === 'progress')
        p = applyResult(p, { passed: true, submitted: !!s.submitted });
      else return;
      save();
    },
    tick(t: number, visible: boolean, lastActivity: number): Progress {
      if (!p.difficulty) {
        const d = probeDifficulty();
        if (d) p = { ...p, difficulty: d };
      }
      p = tickProgress(p, { now: t, elapsedMs: t - lastTick, visible, lastActivity });
      lastTick = t;
      if (t - lastSave >= SAVE_EVERY_MS) save();
      return p;
    },
  };
}

export type ProblemTracker = Awaited<ReturnType<typeof createProblemTracker>>;
