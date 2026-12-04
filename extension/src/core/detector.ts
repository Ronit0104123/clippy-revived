import type { PageType, StruggleScore } from '../shared/messages';
import type { CodeIssue, Signal } from './signals';

/**
 * Struggle detector — pure, deterministic, time injected via `now` (ms).
 *
 * score = Σ event weights inside a sliding window   (events "decay" by expiring)
 *       + level terms for idle / dwell              (latest value only, capped)
 *
 * Robustness rules on top of the raw score:
 *  - corroboration: needs ≥ minKinds different kinds of evidence, unless one kind
 *    alone is very strong (≥ strongSingle × threshold)
 *  - progress (passing run) clears the slate
 *  - idle beyond idle.awayMs counts as "away", not stuck
 *  - time budget (coding): quiet before time.minRatio of the budget unless runs keep
 *    failing; over time.overRatio of the budget is enough on its own
 *  - wrong direction (coding): 3 failed runs, 2 rewrites, or code that has looked wrong for
 *    a while skip the quiet period; the timer is for people who are getting somewhere
 *  - hold: must stay above threshold for holdMs before prompting
 *  - cooldown: at most one prompt per cooldownMs
 *  - scale: per-user threshold multiplier learned from yes/no feedback
 *  - wait: a time the user chose (coding). It replaces the budget rules: quiet before it unless
 *    the code is going the wrong way, and enough on its own once reached. The scale is ignored.
 */

type LevelConfig = { weightPerMin: number; cap: number; awayMs: number };

/** Time-on-task scoring against a per-problem budget (e.g. LeetCode difficulty). */
type TimeConfig = {
  /** points start accruing past this fraction of the budget */
  startRatio: number;
  /** points per 1.0 of budget beyond startRatio */
  weight: number;
  cap: number;
  /** before this fraction, stay quiet unless failures ≥ earlyFailures */
  minRatio: number;
  earlyFailures: number;
  /** at or past this fraction, time alone is enough */
  overRatio: number;
};

export type DetectorConfig = {
  windowMs: number;
  threshold: number;
  minKinds: number;
  strongSingle: number;
  holdMs: number;
  cooldownMs: number;
  failedRun: number;
  revert: number;
  sectionReturn: number;
  rewind: number;
  repeatedError: number;
  idle: LevelConfig;
  time: TimeConfig | null;
  rewrite: number;
  /** rewrites that count as going the wrong way */
  manyRewrites: number;
  /** how long the code must look wrong before asking, per issue (null = not used) */
  offTrackMs: Record<CodeIssue, number> | null;
  dwell: LevelConfig;
  rewindToleranceS: number;
};

const S = 1000;
const MIN = 60 * S;
const OFF: LevelConfig = { weightPerMin: 0, cap: 0, awayMs: Infinity };
const BASE: DetectorConfig = {
  windowMs: 5 * MIN,
  threshold: 4,
  minKinds: 1,
  strongSingle: 1.5,
  holdMs: 10 * S,
  cooldownMs: 10 * MIN,
  failedRun: 0,
  revert: 0,
  sectionReturn: 0,
  rewind: 0,
  repeatedError: 0,
  idle: OFF,
  time: null,
  rewrite: 0,
  manyRewrites: Infinity,
  offTrackMs: null,
  dwell: OFF,
  rewindToleranceS: 30,
};

export const CONFIGS: Record<PageType, DetectorConfig> = {
  coding: {
    ...BASE,
    windowMs: 15 * MIN, // attempts on one problem spread out more than 5 min
    minKinds: 2,
    failedRun: 1.5,
    revert: 0.5,
    repeatedError: 1,
    rewrite: 2,
    manyRewrites: 2,
    offTrackMs: { gibberish: 8 * S, nonsense: 45 * S, broken: 45 * S, syntax: 30 * S },
    idle: { weightPerMin: 1, cap: 3, awayMs: 10 * MIN },
    time: { startRatio: 0.5, weight: 4, cap: 4, minRatio: 0.35, earlyFailures: 3, overRatio: 1.5 },
  },
  article: { ...BASE, sectionReturn: 1, dwell: { weightPerMin: 1, cap: 3, awayMs: 15 * MIN } },
  video: { ...BASE, rewind: 1 },
  generic: {
    ...BASE,
    minKinds: 2,
    sectionReturn: 1,
    idle: { weightPerMin: 1, cap: 3, awayMs: 10 * MIN },
  },
};

const OFF_TRACK_TEXT: Record<CodeIssue, string> = {
  gibberish: "the code doesn't look like a solution yet",
  nonsense: "a line in the code doesn't do anything",
  broken: "the brackets in the code don't match",
  syntax: 'a line in the code has a syntax error',
};

const CLOCK_SLACK_MS = 1_000;
const MAX_EVENTS = 400;
const MAX_EVIDENCE = 20;

type Timed<S extends Signal = Signal> = { at: number; signal: S };
type Level = { at: number; ms: number; region?: number };
type Task = { at: number; ms: number; budgetMs: number };

export type Evaluation = {
  score: StruggleScore;
  threshold: number; // after per-user scale
  kinds: number;
  minKinds: number;
  struggling: boolean;
  /** the code has looked wrong long enough; that wait replaces the hold */
  offTrack: boolean;
  holdLeftMs: number; // time left before a prompt may fire (0 = ready or not struggling)
  cooldownLeftMs: number;
};

export type Detector = {
  push(signal: Signal, now: number): void;
  score(now: number): StruggleScore;
  evaluate(now: number): Evaluation;
  isStruggling(now: number): boolean;
  /** Call on every tick; true when a prompt should be shown now. */
  shouldPrompt(now: number): boolean;
  markPrompted(now: number): void;
  setScale(scale: number): void;
  /** Minutes of active time before offering help, in ms. null = use the problem's budget. */
  setWait(ms: number | null): void;
  reset(): void;
  /** number of buffered events (for tests / memory bound) */
  size(): number;
};

const ok = (n: number) => Number.isFinite(n) && n >= 0;

export function createDetector(
  pageType: PageType,
  config: DetectorConfig = CONFIGS[pageType],
): Detector {
  let events: Timed[] = [];
  let idle: Level | undefined;
  let dwell: Level | undefined;
  let task: Task | undefined;
  let offTrack: { at: number; issue: CodeIssue; ms: number } | undefined;
  let scale = 1;
  let wait: number | null = null;
  let aboveSince: number | undefined;
  let lastPrompt: number | undefined;

  // A signal is often stamped a moment after the tick's own `now`; that is not the future.
  const inWindow = (at: number, now: number) =>
    now - at >= -CLOCK_SLACK_MS && now - at <= config.windowMs;

  function push(signal: Signal, now: number): void {
    if (!ok(now)) return;
    switch (signal.kind) {
      case 'idle':
        if (ok(signal.ms)) idle = { at: now, ms: signal.ms };
        return;
      case 'dwell':
        if (ok(signal.ms)) dwell = { at: now, ms: signal.ms, region: signal.regionIndex };
        return;
      case 'timeOnTask':
        if (ok(signal.ms) && signal.budgetMs > 0)
          task = { at: now, ms: signal.ms, budgetMs: signal.budgetMs };
        return;
      case 'offTrack':
        offTrack =
          signal.issue && ok(signal.ms)
            ? { at: now, issue: signal.issue, ms: signal.ms }
            : undefined;
        return;
      case 'edit':
        return; // activity only; collectors use it to reset idle
      case 'progress':
        events = [];
        idle = dwell = offTrack = undefined;
        aboveSince = undefined;
        return;
      case 'rewind':
        if (!ok(signal.segmentStart)) return;
        break;
    }
    events.push({ at: now, signal });
    events = events.filter((e) => inWindow(e.at, now));
    if (events.length > MAX_EVENTS) events = events.slice(-MAX_EVENTS);
  }

  function compute(now: number): {
    score: StruggleScore;
    parts: number[];
    failed: number;
    ratio: number | null;
    rewrites: number;
    off: boolean;
  } {
    const live = events.filter((e) => inWindow(e.at, now));
    const of = <K extends Signal['kind']>(k: K) =>
      live.filter((e): e is Timed<Extract<Signal, { kind: K }>> => e.signal.kind === k);
    const evidence: string[] = [];
    const parts: number[] = [];
    const windowMin = Math.round(config.windowMs / MIN);
    const add = (points: number, why: string) => {
      if (points <= 0) return;
      parts.push(points);
      evidence.push(why);
    };

    const failed = of('failedRun').length;
    if (config.failedRun && failed)
      add(
        failed * config.failedRun,
        `${failed} failed run${failed > 1 ? 's' : ''} in the last ${windowMin} min`,
      );

    if (config.repeatedError && failed >= 2) {
      // Same error twice in a row = stuck on the same idea.
      const errs = of('failedRun').map((e) => e.signal.error ?? '');
      const a = errs[errs.length - 1];
      if (a && a === errs[errs.length - 2])
        add(config.repeatedError, `same error twice in a row: ${a}`);
    }

    const reverts = of('revert').length;
    if (config.revert && reverts)
      add(
        reverts * config.revert,
        `${reverts} revert${reverts > 1 ? 's' : ''} in the last ${windowMin} min`,
      );

    const rewrites = of('rewrite').length;
    if (config.rewrite && rewrites)
      add(rewrites * config.rewrite, `started over ${rewrites}× in the last ${windowMin} min`);

    let off = false;
    if (config.offTrackMs && offTrack && inWindow(offTrack.at, now)) {
      off = offTrack.ms >= config.offTrackMs[offTrack.issue] * scale;
      if (off) add(config.threshold * scale, OFF_TRACK_TEXT[offTrack.issue]);
    }

    if (config.sectionReturn) {
      const counts = new Map<number, number>();
      for (const e of of('sectionReturn'))
        counts.set(e.signal.index, (counts.get(e.signal.index) ?? 0) + 1);
      const [index, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
      if (n)
        add(n * config.sectionReturn, `returned to section ${index} ${n}× in ${windowMin} min`);
    }

    if (config.rewind) {
      const starts = of('rewind').map((e) => e.signal.segmentStart);
      let best = { anchor: 0, n: 0 };
      for (const a of starts) {
        const n = starts.filter((s) => Math.abs(s - a) <= config.rewindToleranceS).length;
        if (n > best.n) best = { anchor: a, n };
      }
      if (best.n) add(best.n * config.rewind, `rewound to ~${fmtTime(best.anchor)} ${best.n}×`);
    }

    const lv = (l: Level | undefined, cfg: LevelConfig, label: (m: number) => string) => {
      if (!l || !cfg.weightPerMin || !inWindow(l.at, now) || l.ms > cfg.awayMs) return;
      const v = Math.min((l.ms / MIN) * cfg.weightPerMin, cfg.cap);
      if (v >= 0.5) add(v, label(Math.floor(l.ms / MIN)));
    };
    lv(idle, config.idle, (m) => `idle for ${m} min`);
    lv(dwell, config.dwell, (m) => `stayed on section ${dwell?.region} for ${m} min`);

    let ratio: number | null = null;
    if (config.time && task && inWindow(task.at, now)) {
      ratio = task.ms / task.budgetMs;
      const pts = Math.min(config.time.cap, (ratio - config.time.startRatio) * config.time.weight);
      if (pts > 0)
        add(
          pts,
          `${Math.floor(task.ms / MIN)} of ${Math.round(task.budgetMs / MIN)} min on this problem`,
        );
    }

    const total = parts.reduce((a, b) => a + b, 0);
    return {
      score: { pageType, score: round(total), evidence: evidence.slice(0, MAX_EVIDENCE) },
      parts,
      failed,
      ratio,
      rewrites,
      off,
    };
  }

  function evaluate(now: number): Evaluation {
    const { score, parts, failed, ratio, rewrites, off } = compute(now);
    const threshold = round(config.threshold * scale);
    const strongest = Math.max(0, ...parts);
    const wrongWay =
      !!config.time && (failed >= config.time.earlyFailures || rewrites >= config.manyRewrites);
    let struggling =
      score.score >= threshold &&
      (wrongWay || parts.length >= config.minKinds || strongest >= threshold * config.strongSingle);
    if (config.time && wait !== null && task && inWindow(task.at, now)) {
      struggling = task.ms >= wait || (wrongWay && struggling);
    } else if (config.time && ratio !== null) {
      // Give people room to think before interrupting; but well past budget, ask anyway.
      if (ratio < config.time.minRatio && !wrongWay) struggling = false;
      if (ratio >= config.time.overRatio * scale) struggling = true;
    }
    if (off) struggling = true; // clearly wrong code: no need to wait for the clock
    const holdLeftMs =
      struggling && !off && aboveSince !== undefined
        ? Math.max(0, config.holdMs - (now - aboveSince))
        : 0;
    const cooldownLeftMs =
      lastPrompt === undefined ? 0 : Math.max(0, config.cooldownMs - (now - lastPrompt));
    return {
      score,
      threshold,
      kinds: parts.length,
      minKinds: config.minKinds,
      struggling,
      offTrack: off,
      holdLeftMs,
      cooldownLeftMs,
    };
  }

  function shouldPrompt(now: number): boolean {
    const ev = evaluate(now);
    if (!ev.struggling) {
      aboveSince = undefined;
      return false;
    }
    aboveSince ??= now;
    return (ev.offTrack || now - aboveSince >= config.holdMs) && ev.cooldownLeftMs === 0;
  }

  return {
    push,
    score: (now) => compute(now).score,
    evaluate,
    isStruggling: (now) => evaluate(now).struggling,
    shouldPrompt,
    markPrompted: (now) => {
      lastPrompt = now;
      aboveSince = undefined;
    },
    setScale: (s) => {
      if (Number.isFinite(s) && s > 0) scale = s;
    },
    setWait: (ms) => {
      wait = ms !== null && Number.isFinite(ms) && ms > 0 ? ms : null;
    },
    reset: () => {
      events = [];
      idle = dwell = task = offTrack = undefined;
      aboveSince = lastPrompt = undefined;
    },
    size: () => events.length,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

function fmtTime(sec: number): string {
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
