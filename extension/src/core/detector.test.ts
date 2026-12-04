import { describe, expect, it } from 'vitest';
import { createDetector } from './detector';

const S = 1000;
const MIN = 60 * S;

describe('detector: coding', () => {
  it('starts at zero and not struggling', () => {
    const d = createDetector('coding');
    expect(d.score(0)).toMatchObject({ pageType: 'coding', score: 0, evidence: [] });
    expect(d.isStruggling(0)).toBe(false);
  });

  it('2 failed runs are not enough; a third means the wrong direction', () => {
    const d = createDetector('coding');
    d.push({ kind: 'failedRun' }, 0);
    d.push({ kind: 'failedRun' }, 1 * MIN);
    expect(d.isStruggling(1 * MIN)).toBe(false);
    d.push({ kind: 'failedRun' }, 2 * MIN);
    expect(d.isStruggling(2 * MIN)).toBe(true);
    expect(d.score(2 * MIN).evidence).toContain('3 failed runs in the last 15 min');
  });

  it('one very strong kind alone triggers (4 failed runs)', () => {
    const d = createDetector('coding');
    for (let i = 0; i < 4; i++) d.push({ kind: 'failedRun' }, i * MIN);
    expect(d.isStruggling(3 * MIN)).toBe(true);
  });

  it('a passing run clears the slate', () => {
    const d = createDetector('coding');
    for (let i = 0; i < 4; i++) d.push({ kind: 'failedRun' }, i * S);
    d.push({ kind: 'progress' }, 5 * S);
    expect(d.score(5 * S).score).toBe(0);
  });

  it('idle beyond 10 min counts as away, not stuck', () => {
    const d = createDetector('coding');
    d.push({ kind: 'failedRun' }, 0);
    d.push({ kind: 'failedRun' }, S);
    d.push({ kind: 'idle', ms: 4 * MIN }, 4 * MIN);
    expect(d.isStruggling(4 * MIN)).toBe(true);
    d.push({ kind: 'idle', ms: 11 * MIN }, 4 * MIN + S);
    expect(d.isStruggling(4 * MIN + S)).toBe(false);
  });

  it('normal typing alone never triggers', () => {
    const d = createDetector('coding');
    for (let t = 0; t < 10 * MIN; t += 5 * S) d.push({ kind: 'edit', count: 20 }, t);
    expect(d.isStruggling(10 * MIN)).toBe(false);
  });

  it('long idle alone does not trigger (could be away from keyboard)', () => {
    const d = createDetector('coding');
    d.push({ kind: 'idle', ms: 20 * MIN }, 20 * MIN);
    expect(d.isStruggling(20 * MIN)).toBe(false);
  });

  it('long idle + failed runs triggers', () => {
    const d = createDetector('coding');
    d.push({ kind: 'failedRun' }, 0);
    d.push({ kind: 'failedRun' }, 30 * S);
    d.push({ kind: 'idle', ms: 3 * MIN }, 3.5 * MIN);
    expect(d.isStruggling(3.5 * MIN)).toBe(true);
  });

  it('idle is a level: activity (idle 0) clears it', () => {
    const d = createDetector('coding');
    d.push({ kind: 'idle', ms: 3 * MIN }, 3 * MIN);
    const before = d.score(3 * MIN).score;
    d.push({ kind: 'idle', ms: 0 }, 3 * MIN + S);
    expect(d.score(3 * MIN + S).score).toBeLessThan(before);
  });

  it('repeated idle reports do not stack', () => {
    const d = createDetector('coding');
    for (let i = 1; i <= 10; i++) d.push({ kind: 'idle', ms: i * MIN }, i * MIN);
    d.push({ kind: 'failedRun' }, 10 * MIN);
    // idle capped (3) + 1 failed run (1.5) = 4.5 → struggling, but only once-counted
    expect(d.score(10 * MIN).score).toBeCloseTo(4.5);
  });

  it('events decay out of the window', () => {
    const d = createDetector('coding');
    for (let i = 0; i < 4; i++) d.push({ kind: 'failedRun' }, i * S);
    expect(d.isStruggling(4 * S)).toBe(true);
    expect(d.isStruggling(16 * MIN)).toBe(false);
    expect(d.score(16 * MIN).score).toBe(0);
  });

  it('reverts count toward struggle', () => {
    const d = createDetector('coding');
    d.push({ kind: 'failedRun' }, 0);
    d.push({ kind: 'failedRun' }, S);
    for (let i = 0; i < 3; i++) d.push({ kind: 'revert' }, 2 * S + i * S);
    expect(d.isStruggling(10 * S)).toBe(true);
  });

  it('reset clears everything', () => {
    const d = createDetector('coding');
    for (let i = 0; i < 5; i++) d.push({ kind: 'failedRun' }, i * S);
    d.reset();
    expect(d.score(5 * S).score).toBe(0);
  });
});

describe('detector: article', () => {
  it('returning to the same section >3 times within 5 min triggers', () => {
    const d = createDetector('article');
    for (let i = 0; i < 3; i++) d.push({ kind: 'sectionReturn', index: 2 }, i * MIN);
    expect(d.isStruggling(3 * MIN)).toBe(false);
    d.push({ kind: 'sectionReturn', index: 2 }, 4.5 * MIN);
    expect(d.isStruggling(4.5 * MIN)).toBe(true);
    expect(d.score(4.5 * MIN).evidence).toContain('returned to section 2 4× in 5 min');
  });

  it('returns spread over 30 min do not trigger', () => {
    const d = createDetector('article');
    for (let i = 0; i < 6; i++) d.push({ kind: 'sectionReturn', index: 2 }, i * 6 * MIN);
    expect(d.isStruggling(30 * MIN)).toBe(false);
  });

  it('returns to different sections do not stack (normal skimming)', () => {
    const d = createDetector('article');
    for (let i = 0; i < 8; i++) d.push({ kind: 'sectionReturn', index: i }, i * 10 * S);
    expect(d.isStruggling(80 * S)).toBe(false);
  });

  it('long dwell on one region + a return triggers', () => {
    const d = createDetector('article');
    d.push({ kind: 'sectionReturn', index: 1 }, 0);
    d.push({ kind: 'dwell', ms: 4 * MIN, regionIndex: 1 }, 4 * MIN);
    expect(d.isStruggling(4 * MIN)).toBe(true);
  });
});

describe('detector: video', () => {
  it('rewinding into the same ~30s segment >3 times triggers', () => {
    const d = createDetector('video');
    const starts = [120, 125, 118, 130];
    starts.forEach((s, i) =>
      d.push({ kind: 'rewind', segmentStart: s, segmentEnd: s + 20 }, i * 20 * S),
    );
    expect(d.isStruggling(80 * S)).toBe(true);
    expect(d.score(80 * S).evidence[0]).toMatch(/rewound to ~2:0\d 4×/);
  });

  it('rewinds to far-apart segments do not trigger', () => {
    const d = createDetector('video');
    [10, 200, 400, 600, 800].forEach((s, i) =>
      d.push({ kind: 'rewind', segmentStart: s, segmentEnd: s + 10 }, i * 10 * S),
    );
    expect(d.isStruggling(60 * S)).toBe(false);
  });
});

describe('detector: generic', () => {
  it('long idle + scroll jitter triggers', () => {
    const d = createDetector('generic');
    d.push({ kind: 'idle', ms: 3 * MIN }, 3 * MIN);
    d.push({ kind: 'sectionReturn', index: 0 }, 3 * MIN);
    d.push({ kind: 'sectionReturn', index: 0 }, 3 * MIN + 10 * S);
    expect(d.isStruggling(3 * MIN + 10 * S)).toBe(true);
  });
});

describe('detector: robustness', () => {
  it('ignores garbage numbers', () => {
    const d = createDetector('coding');
    d.push({ kind: 'idle', ms: NaN }, 0);
    d.push({ kind: 'idle', ms: -5 }, 0);
    d.push({ kind: 'edit', count: Infinity }, 0);
    d.push({ kind: 'failedRun' }, NaN);
    expect(d.score(0).score).toBe(0);
  });

  it('keeps memory bounded on long sessions', () => {
    const d = createDetector('coding');
    for (let t = 0; t < 2 * 60 * MIN; t += S) d.push({ kind: 'revert' }, t);
    expect(d.size()).toBeLessThanOrEqual(400);
  });

  it('evidence fits the message schema (≤20 items)', () => {
    const d = createDetector('article');
    for (let i = 0; i < 50; i++) d.push({ kind: 'sectionReturn', index: i % 25 }, i * S);
    expect(d.score(50 * S).evidence.length).toBeLessThanOrEqual(20);
  });
});

describe('detector: prompting', () => {
  const stuck = () => {
    const d = createDetector('coding');
    for (let i = 0; i < 4; i++) d.push({ kind: 'failedRun' }, i * S);
    return d;
  };

  it('waits for the score to hold ~10s before prompting', () => {
    const d = stuck();
    expect(d.shouldPrompt(4 * S)).toBe(false);
    expect(d.shouldPrompt(9 * S)).toBe(false);
    expect(d.shouldPrompt(14 * S)).toBe(true);
  });

  it('a brief spike does not prompt', () => {
    const d = createDetector('coding');
    for (let i = 0; i < 4; i++) d.push({ kind: 'failedRun' }, i * S);
    expect(d.shouldPrompt(4 * S)).toBe(false);
    d.push({ kind: 'progress' }, 6 * S);
    expect(d.shouldPrompt(6 * S)).toBe(false);
    expect(d.shouldPrompt(20 * S)).toBe(false);
  });

  it('cooldown: at most one prompt per 10 min', () => {
    const d = stuck();
    d.shouldPrompt(4 * S);
    expect(d.shouldPrompt(14 * S)).toBe(true);
    d.markPrompted(14 * S);
    for (let i = 0; i < 4; i++) d.push({ kind: 'failedRun' }, 60 * S + i * S);
    d.shouldPrompt(64 * S);
    expect(d.shouldPrompt(80 * S)).toBe(false);
    expect(d.evaluate(80 * S).cooldownLeftMs).toBeGreaterThan(0);
  });

  it('per-user scale raises the bar', () => {
    const d = stuck();
    expect(d.isStruggling(4 * S)).toBe(true);
    d.setScale(1.6); // threshold 6.4; 4 runs = 6 points
    expect(d.isStruggling(4 * S)).toBe(false);
  });
});

describe('detector: LeetCode time budget', () => {
  const budget = 35 * MIN; // medium, practice
  const time = (ms: number) => ({ kind: 'timeOnTask' as const, ms, budgetMs: budget });

  it('stays quiet early on even with a couple of failures', () => {
    const d = createDetector('coding');
    d.push(time(5 * MIN), 5 * MIN);
    d.push({ kind: 'failedRun', error: 'Wrong Answer' }, 5 * MIN);
    d.push({ kind: 'failedRun', error: 'Wrong Answer' }, 5 * MIN);
    d.push({ kind: 'revert' }, 5 * MIN);
    d.push({ kind: 'revert' }, 5 * MIN);
    expect(d.evaluate(5 * MIN).score.score).toBeGreaterThanOrEqual(4);
    expect(d.isStruggling(5 * MIN)).toBe(false);
  });

  it('many early failures still count', () => {
    const d = createDetector('coding');
    d.push(time(5 * MIN), 5 * MIN);
    for (let i = 0; i < 3; i++) d.push({ kind: 'failedRun', error: 'Runtime Error' }, 5 * MIN);
    expect(d.isStruggling(5 * MIN)).toBe(true);
  });

  it('time past half the budget adds evidence', () => {
    const d = createDetector('coding');
    d.push(time(35 * MIN), 35 * MIN);
    const ev = d.evaluate(35 * MIN);
    expect(ev.score.score).toBeCloseTo(2);
    expect(ev.score.evidence).toContain('35 of 35 min on this problem');
  });

  it('over budget + one failure asks', () => {
    const d = createDetector('coding');
    d.push(time(40 * MIN), 40 * MIN);
    d.push({ kind: 'failedRun' }, 40 * MIN);
    expect(d.isStruggling(40 * MIN)).toBe(true);
  });

  it('1.5x the budget is enough on its own', () => {
    const d = createDetector('coding');
    d.push(time(50 * MIN), 50 * MIN);
    expect(d.isStruggling(50 * MIN)).toBe(false);
    d.push(time(53 * MIN), 53 * MIN);
    expect(d.isStruggling(53 * MIN)).toBe(true);
  });

  it('the same error twice in a row is extra evidence', () => {
    const d = createDetector('coding');
    d.push(time(20 * MIN), 20 * MIN);
    d.push({ kind: 'failedRun', error: 'Time Limit Exceeded' }, 20 * MIN);
    d.push({ kind: 'failedRun', error: 'Time Limit Exceeded' }, 20 * MIN);
    expect(d.score(20 * MIN).evidence).toContain('same error twice in a row: Time Limit Exceeded');
  });
});

describe('a signal stamped just after the tick started', () => {
  it('still counts, so being far past the budget leads to a prompt', () => {
    const d = createDetector('coding');
    let at: number | null = null;
    for (let s = 1790; s <= 1830 && at === null; s++) {
      const now = 1_000_000 + s * 1000;
      const late = s % 3; // 0, 1 or 2 ms, as in a real browser
      d.push({ kind: 'idle', ms: 3000 }, now + late);
      d.push({ kind: 'timeOnTask', ms: s * 1000, budgetMs: 20 * 60_000 }, now + late);
      if (d.shouldPrompt(now)) at = s;
    }
    expect(at).toBeGreaterThanOrEqual(1800);
    expect(at).toBeLessThanOrEqual(1812);
  });

  it('ignores signals from a clock that is really ahead', () => {
    const d = createDetector('coding');
    d.push({ kind: 'timeOnTask', ms: 1_900_000, budgetMs: 1_200_000 }, 1_060_000);
    expect(d.evaluate(1_000_000).struggling).toBe(false);
  });
});

describe('detector: wrong direction', () => {
  const time = (ms: number) => ({ kind: 'timeOnTask' as const, ms, budgetMs: 35 * MIN });

  it('three different errors early on are enough', () => {
    const d = createDetector('coding');
    d.push(time(3 * MIN), 3 * MIN);
    for (const error of ['Wrong Answer', 'Runtime Error', 'Time Limit Exceeded'])
      d.push({ kind: 'failedRun', error }, 3 * MIN);
    expect(d.isStruggling(3 * MIN)).toBe(true);
  });

  it('starting over twice is enough, once is not', () => {
    const d = createDetector('coding');
    d.push(time(3 * MIN), 3 * MIN);
    d.push({ kind: 'rewrite' }, 3 * MIN);
    expect(d.isStruggling(3 * MIN)).toBe(false);
    d.push({ kind: 'rewrite' }, 4 * MIN);
    expect(d.isStruggling(4 * MIN)).toBe(true);
  });

  it('gibberish prompts after 8 s, in the first minute, without the extra hold', () => {
    const d = createDetector('coding');
    d.push(time(20 * S), 20 * S);
    d.push({ kind: 'offTrack', issue: 'gibberish', ms: 6 * S }, 20 * S);
    expect(d.shouldPrompt(20 * S)).toBe(false);
    d.push({ kind: 'offTrack', issue: 'gibberish', ms: 8 * S }, 22 * S);
    expect(d.shouldPrompt(22 * S)).toBe(true);
    expect(d.score(22 * S).evidence).toContain("the code doesn't look like a solution yet");
  });

  it('weaker issues wait 45 s, and fixing the code clears them', () => {
    const d = createDetector('coding');
    d.push({ kind: 'offTrack', issue: 'broken', ms: 44 * S }, 60 * S);
    expect(d.isStruggling(60 * S)).toBe(false);
    d.push({ kind: 'offTrack', issue: 'broken', ms: 46 * S }, 62 * S);
    expect(d.isStruggling(62 * S)).toBe(true);
    d.push({ kind: 'offTrack', issue: null, ms: 0 }, 64 * S);
    expect(d.isStruggling(64 * S)).toBe(false);
  });

  it('"too early" answers make it wait longer, and the cooldown still applies', () => {
    const d = createDetector('coding');
    d.setScale(1.5);
    d.push({ kind: 'offTrack', issue: 'gibberish', ms: 10 * S }, 20 * S);
    expect(d.shouldPrompt(20 * S)).toBe(false);
    d.push({ kind: 'offTrack', issue: 'gibberish', ms: 12 * S }, 22 * S);
    expect(d.shouldPrompt(22 * S)).toBe(true);
    d.markPrompted(22 * S);
    d.push({ kind: 'offTrack', issue: 'gibberish', ms: 60 * S }, 70 * S);
    expect(d.shouldPrompt(70 * S)).toBe(false);
  });

  it('steady work in the right direction is left alone until the timer', () => {
    const d = createDetector('coding');
    for (let t = 0; t <= 20 * MIN; t += 2 * S) {
      d.push(time(t), t);
      d.push({ kind: 'edit', count: 5 }, t);
      d.push({ kind: 'offTrack', issue: null, ms: 0 }, t);
      expect(d.shouldPrompt(t)).toBe(false);
    }
  });
});

describe('detector: a wait the user chose', () => {
  const time = (ms: number) => ({ kind: 'timeOnTask' as const, ms, budgetMs: 10 * MIN });
  const withWait = (min: number | null) => {
    const d = createDetector('coding');
    d.setWait(min === null ? null : min * MIN);
    return d;
  };

  it('stays quiet before the wait, even over the problem budget rules', () => {
    const d = withWait(10);
    d.push(time(9 * MIN), 9 * MIN);
    expect(d.isStruggling(9 * MIN)).toBe(false);
  });

  it('is struggling at the wait, and prompts after the usual hold', () => {
    const d = withWait(10);
    d.push(time(10 * MIN), 10 * MIN);
    expect(d.isStruggling(10 * MIN)).toBe(true);
    expect(d.shouldPrompt(10 * MIN)).toBe(false);
    expect(d.shouldPrompt(10 * MIN + 11 * S)).toBe(true);
  });

  it('ignores the learned scale', () => {
    const d = withWait(5);
    d.setScale(3);
    d.push(time(5 * MIN), 5 * MIN);
    expect(d.isStruggling(5 * MIN)).toBe(true);
  });

  it('clearly wrong code still brings it up sooner', () => {
    const d = withWait(30);
    d.push(time(3 * MIN), 3 * MIN);
    for (const error of ['Wrong Answer', 'Runtime Error', 'Time Limit Exceeded'])
      d.push({ kind: 'failedRun', error }, 3 * MIN);
    expect(d.isStruggling(3 * MIN)).toBe(true);
  });

  it('code that is off track still wins', () => {
    const d = withWait(30);
    d.push(time(20 * S), 20 * S);
    d.push({ kind: 'offTrack', issue: 'gibberish', ms: 8 * S }, 22 * S);
    expect(d.shouldPrompt(22 * S)).toBe(true);
  });

  it('the cooldown still applies after a prompt', () => {
    const d = withWait(5);
    d.push(time(5 * MIN), 5 * MIN);
    d.markPrompted(5 * MIN);
    d.push(time(6 * MIN), 6 * MIN);
    expect(d.shouldPrompt(6 * MIN)).toBe(false);
    expect(d.shouldPrompt(6 * MIN + 11 * S)).toBe(false);
  });

  it('reset keeps the chosen wait', () => {
    const d = withWait(10);
    d.reset();
    d.push(time(9 * MIN), 9 * MIN);
    expect(d.isStruggling(9 * MIN)).toBe(false);
    d.push(time(10 * MIN), 10 * MIN);
    expect(d.isStruggling(10 * MIN)).toBe(true);
  });

  it('null brings back the budget rules', () => {
    const d = withWait(5);
    d.setWait(null);
    d.push(time(5 * MIN), 5 * MIN);
    expect(d.isStruggling(5 * MIN)).toBe(false);
    d.push(time(16 * MIN), 16 * MIN);
    expect(d.isStruggling(16 * MIN)).toBe(true);
  });
});
