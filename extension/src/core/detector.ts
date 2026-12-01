import type { PageType, StruggleScore } from '../shared/messages';
import type { Signal } from './signals';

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
 *  - hold: must stay above threshold for holdMs before prompting
 *  - cooldown: at most one prompt per cooldownMs
 *  - scale: per-user threshold multiplier learned from yes/no feedback
 */

type LevelConfig = { weightPerMin: number; cap: number; awayMs: number };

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
  idle: LevelConfig;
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
  idle: OFF,
  dwell: OFF,
  rewindToleranceS: 30,
};

export const CONFIGS: Record<PageType, DetectorConfig> = {
  coding: {
    ...BASE,
    minKinds: 2,
    failedRun: 1.5,
    revert: 0.5,
    idle: { weightPerMin: 1, cap: 3, awayMs: 10 * MIN },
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

const MAX_EVENTS = 400;
const MAX_EVIDENCE = 20;

type Timed<S extends Signal = Signal> = { at: number; signal: S };
type Level = { at: number; ms: number; region?: number };

export type Evaluation = {
  score: StruggleScore;
  threshold: number; // after per-user scale
  kinds: number;
  minKinds: number;
  struggling: boolean;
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
  let scale = 1;
  let aboveSince: number | undefined;
  let lastPrompt: number | undefined;

  const inWindow = (at: number, now: number) => now - at >= 0 && now - at <= config.windowMs;

  function push(signal: Signal, now: number): void {
    if (!ok(now)) return;
    switch (signal.kind) {
      case 'idle':
        if (ok(signal.ms)) idle = { at: now, ms: signal.ms };
        return;
      case 'dwell':
        if (ok(signal.ms)) dwell = { at: now, ms: signal.ms, region: signal.regionIndex };
        return;
      case 'edit':
        return; // activity only; collectors use it to reset idle
      case 'progress':
        events = [];
        idle = dwell = undefined;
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

  function compute(now: number): { score: StruggleScore; parts: number[] } {
    const live = events.filter((e) => inWindow(e.at, now));
    const of = <K extends Signal['kind']>(k: K) =>
      live.filter((e): e is Timed<Extract<Signal, { kind: K }>> => e.signal.kind === k);
    const evidence: string[] = [];
    const parts: number[] = [];
    const add = (points: number, why: string) => {
      if (points <= 0) return;
      parts.push(points);
      evidence.push(why);
    };

    const failed = of('failedRun').length;
    if (config.failedRun && failed)
      add(
        failed * config.failedRun,
        `${failed} failed run${failed > 1 ? 's' : ''} in the last 5 min`,
      );

    const reverts = of('revert').length;
    if (config.revert && reverts)
      add(reverts * config.revert, `${reverts} revert${reverts > 1 ? 's' : ''} in the last 5 min`);

    if (config.sectionReturn) {
      const counts = new Map<number, number>();
      for (const e of of('sectionReturn'))
        counts.set(e.signal.index, (counts.get(e.signal.index) ?? 0) + 1);
      const [index, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
      if (n) add(n * config.sectionReturn, `returned to section ${index} ${n}× in 5 min`);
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

    const total = parts.reduce((a, b) => a + b, 0);
    return {
      score: { pageType, score: round(total), evidence: evidence.slice(0, MAX_EVIDENCE) },
      parts,
    };
  }

  function evaluate(now: number): Evaluation {
    const { score, parts } = compute(now);
    const threshold = round(config.threshold * scale);
    const strongest = Math.max(0, ...parts);
    const struggling =
      score.score >= threshold &&
      (parts.length >= config.minKinds || strongest >= threshold * config.strongSingle);
    const holdLeftMs =
      struggling && aboveSince !== undefined ? Math.max(0, config.holdMs - (now - aboveSince)) : 0;
    const cooldownLeftMs =
      lastPrompt === undefined ? 0 : Math.max(0, config.cooldownMs - (now - lastPrompt));
    return {
      score,
      threshold,
      kinds: parts.length,
      minKinds: config.minKinds,
      struggling,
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
    return now - aboveSince >= config.holdMs && ev.cooldownLeftMs === 0;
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
    reset: () => {
      events = [];
      idle = dwell = undefined;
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
