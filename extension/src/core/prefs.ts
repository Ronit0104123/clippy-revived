import { z } from 'zod';
import { CUSTOM_MINUTES } from './leetcode';
import type { FeedbackAction, PageType, Status } from '../shared/messages';

// Snooze / suppression / calibration store — pure. The background injects storage.

export const SNOOZE_MS = 30 * 60_000;
export const SCALE_MIN = 0.8;
export const SCALE_MAX = 1.6;
const MAX_HOSTS = 500;

const scale = z.number().min(SCALE_MIN).max(SCALE_MAX).catch(1);

// Each field falls back on its own, so one corrupt value never wipes the rest.
export const PrefsSchema = z.object({
  enabled: z.boolean().catch(true),
  debug: z.boolean().catch(false),
  snoozedUntil: z.number().nullable().catch(null),
  suppressedHosts: z.array(z.string().min(1).max(253)).max(MAX_HOSTS).catch([]),
  scale: z
    .object({ coding: scale, article: scale, video: scale, generic: scale })
    .catch({ coding: 1, article: 1, video: 1, generic: 1 }),
  sensitivity: z.union([z.literal(0), z.literal(1), z.literal(2)]).catch(1),
  practiceMode: z.enum(['practice', 'interview', 'custom']).catch('practice'),
  /** Custom style: ask after this many minutes on any problem. */
  customMinutes: z
    .number()
    .int()
    .min(CUSTOM_MINUTES.min)
    .max(CUSTOM_MINUTES.max)
    .catch(CUSTOM_MINUTES.default),
  autoHosts: z.array(z.string().min(1).max(253)).max(MAX_HOSTS).catch([]),
  /** LeetCode: the side button shows time spent and fills up until Clippy asks. */
  showTimer: z.boolean().catch(true),
  /** Code mode: replies may include full code. Off unless the user turns it on. */
  allowCode: z.boolean().catch(false),
  /** Where the toolbar icon opens Clippy. */
  display: z.enum(['popup', 'side']).catch('popup'),
  /** Keep a revision note of every AI hint on a LeetCode problem, on this device only. */
  notes: z.boolean().catch(true),
});
export type Prefs = z.infer<typeof PrefsSchema>;

export const parsePrefs = (raw: unknown): Prefs => PrefsSchema.parse(raw ?? {});
export const DEFAULT_PREFS: Prefs = parsePrefs({});

export function isSnoozed(p: Prefs, now: number): boolean {
  return p.snoozedUntil !== null && p.snoozedUntil > now;
}

export function statusFor(p: Prefs, host: string | undefined, now: number): Status {
  return {
    enabled: p.enabled,
    debug: p.debug,
    snoozedUntil: isSnoozed(p, now) ? p.snoozedUntil : null,
    suppressed: host !== undefined && p.suppressedHosts.includes(host),
    scale: { ...p.scale },
    sensitivity: p.sensitivity,
    practiceMode: p.practiceMode,
    customMinutes: p.customMinutes,
    showTimer: p.showTimer,
    allowCode: p.allowCode,
    display: p.display,
    notes: p.notes,
    blockedHosts: [...p.suppressedHosts],
    autoHints: host !== undefined && p.autoHosts.includes(host),
    autoHosts: [...p.autoHosts],
  };
}

/** Sensitivity slider → threshold multiplier (0 = asks less often). */
export const SENSITIVITY_FACTOR = [1.3, 1, 0.8] as const;

/** Effective threshold multiplier for a page type: learned scale × user sensitivity. */
export function effectiveScale(s: Status, pageType: PageType): number {
  return s.scale[pageType] * SENSITIVITY_FACTOR[s.sensitivity];
}

/** Why Clippy is not watching, or null if it is. */
export function blockedReason(s: Status, now: number): 'off' | 'snoozed' | 'suppressed' | null {
  if (!s.enabled) return 'off';
  if (s.suppressed) return 'suppressed';
  if (s.snoozedUntil !== null && s.snoozedUntil > now) return 'snoozed';
  return null;
}

/** "Not now" (came too early) raises this page type's bar 10%; "Helpful" lowers it 5%. Clamped. */
export function nextScale(current: number, action: FeedbackAction): number {
  const f = action === 'notNow' ? 1.1 : action === 'helpful' ? 0.95 : 1;
  const v = Math.round(current * f * 1000) / 1000;
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, v));
}

export function setSuppressed(p: Prefs, host: string, suppressed: boolean): Prefs {
  const rest = p.suppressedHosts.filter((h) => h !== host);
  const hosts = suppressed ? [...rest, host].slice(-MAX_HOSTS) : rest;
  return { ...p, suppressedHosts: hosts };
}

export function setAutoHints(p: Prefs, host: string, allowed: boolean): Prefs {
  const rest = p.autoHosts.filter((h) => h !== host);
  return { ...p, autoHosts: allowed ? [...rest, host].slice(-MAX_HOSTS) : rest };
}

export function applyFeedback(
  p: Prefs,
  action: FeedbackAction,
  host: string,
  pageType: PageType,
  now: number,
): Prefs {
  switch (action) {
    case 'snooze':
      return { ...p, snoozedUntil: now + SNOOZE_MS };
    case 'neverThisSite':
      return setSuppressed(p, host, true);
    case 'helpful':
    case 'notNow':
      return { ...p, scale: { ...p.scale, [pageType]: nextScale(p.scale[pageType], action) } };
    case 'biggerHint':
    case 'notHelpful':
      return p;
  }
}
