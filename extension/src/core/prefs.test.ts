import { describe, expect, it } from 'vitest';
import {
  applyFeedback,
  blockedReason,
  DEFAULT_PREFS,
  nextScale,
  parsePrefs,
  SNOOZE_MS,
  statusFor,
} from './prefs';

const host = 'leetcode.com';

describe('parsePrefs', () => {
  it('defaults when empty', () => {
    expect(parsePrefs(undefined)).toEqual({
      enabled: true,
      debug: false,
      snoozedUntil: null,
      suppressedHosts: [],
      scale: { coding: 1, article: 1, video: 1, generic: 1 },
      sensitivity: 1,
      practiceMode: 'practice',
      autoHosts: [],
      allowCode: false,
      waitMinutes: null,
      display: 'popup',
    });
  });

  describe('allowCode', () => {
    it('is off by default and for prefs stored before the setting existed', () => {
      expect(DEFAULT_PREFS.allowCode).toBe(false);
      // What an older install has in storage: no allowCode key at all.
      const old = parsePrefs({
        enabled: true,
        autoHosts: ['leetcode.com'],
        practiceMode: 'interview',
      });
      expect(old.allowCode).toBe(false);
      expect(old.autoHosts).toEqual(['leetcode.com']);
      expect(old.practiceMode).toBe('interview');
    });

    it('keeps true, and repairs anything that is not a boolean to off', () => {
      expect(parsePrefs({ allowCode: true }).allowCode).toBe(true);
      for (const bad of ['true', 1, null, {}, []])
        expect(parsePrefs({ allowCode: bad, enabled: false })).toMatchObject({
          allowCode: false,
          enabled: false,
        });
    });

    it('shows up in the status the popup and page get', () => {
      expect(statusFor(DEFAULT_PREFS, host, 0).allowCode).toBe(false);
      expect(statusFor({ ...DEFAULT_PREFS, allowCode: true }, host, 0).allowCode).toBe(true);
    });
  });

  describe('waitMinutes and display', () => {
    it('are Automatic and popup for prefs stored before the settings existed', () => {
      expect(parsePrefs({ enabled: true })).toMatchObject({ waitMinutes: null, display: 'popup' });
    });

    it('keep good values and fall back on corrupt ones without touching the rest', () => {
      expect(parsePrefs({ waitMinutes: 10, display: 'side' })).toMatchObject({
        waitMinutes: 10,
        display: 'side',
      });
      for (const bad of [0, 500, 1.5, '5', -3]) {
        expect(parsePrefs({ waitMinutes: bad, enabled: false })).toMatchObject({
          waitMinutes: null,
          enabled: false,
        });
      }
      expect(parsePrefs({ display: 'bogus', enabled: false })).toMatchObject({
        display: 'popup',
        enabled: false,
      });
    });

    it('show up in the status the popup and page get', () => {
      const p = { ...DEFAULT_PREFS, waitMinutes: 15, display: 'side' as const };
      expect(statusFor(p, host, 0)).toMatchObject({ waitMinutes: 15, display: 'side' });
      expect(statusFor(DEFAULT_PREFS, host, 0)).toMatchObject({
        waitMinutes: null,
        display: 'popup',
      });
    });
  });

  it('repairs corrupt fields one by one', () => {
    const p = parsePrefs({ enabled: false, debug: 'x', suppressedHosts: 7, scale: { coding: 99 } });
    expect(p.enabled).toBe(false);
    expect(p.debug).toBe(false);
    expect(p.suppressedHosts).toEqual([]);
    expect(p.scale.coding).toBe(1);
  });
});

describe('snooze / suppression', () => {
  it('snooze lasts 30 min', () => {
    const p = applyFeedback(DEFAULT_PREFS, 'snooze', host, 'coding', 0);
    expect(blockedReason(statusFor(p, host, SNOOZE_MS - 1), SNOOZE_MS - 1)).toBe('snoozed');
    expect(blockedReason(statusFor(p, host, SNOOZE_MS + 1), SNOOZE_MS + 1)).toBeNull();
  });

  it('never-this-site only affects that host', () => {
    const p = applyFeedback(DEFAULT_PREFS, 'neverThisSite', host, 'coding', 0);
    expect(blockedReason(statusFor(p, host, 0), 0)).toBe('suppressed');
    expect(blockedReason(statusFor(p, 'youtube.com', 0), 0)).toBeNull();
  });

  it('suppressing twice does not duplicate', () => {
    let p = applyFeedback(DEFAULT_PREFS, 'neverThisSite', host, 'coding', 0);
    p = applyFeedback(p, 'neverThisSite', host, 'coding', 0);
    expect(p.suppressedHosts).toEqual([host]);
  });

  it('off beats everything', () => {
    expect(blockedReason(statusFor({ ...DEFAULT_PREFS, enabled: false }, host, 0), 0)).toBe('off');
  });
});

describe('calibration', () => {
  it('too early raises, helpful lowers, other actions keep', () => {
    expect(nextScale(1, 'notNow')).toBe(1.1);
    expect(nextScale(1, 'helpful')).toBe(0.95);
    expect(nextScale(1, 'snooze')).toBe(1);
  });

  it('is clamped to [0.8, 1.6]', () => {
    let s = 1;
    for (let i = 0; i < 50; i++) s = nextScale(s, 'notNow');
    expect(s).toBe(1.6);
    for (let i = 0; i < 50; i++) s = nextScale(s, 'helpful');
    expect(s).toBe(0.8);
  });

  it('feedback changes only that page type', () => {
    const p = applyFeedback(DEFAULT_PREFS, 'notNow', host, 'video', 0);
    expect(p.scale).toEqual({ coding: 1, article: 1, video: 1.1, generic: 1 });
  });
});

describe('sensitivity', () => {
  it('scales the threshold: less often = higher bar', async () => {
    const { effectiveScale } = await import('./prefs');
    const base = statusFor(DEFAULT_PREFS, host, 0);
    expect(effectiveScale({ ...base, sensitivity: 0 }, 'coding')).toBe(1.3);
    expect(effectiveScale({ ...base, sensitivity: 2 }, 'coding')).toBe(0.8);
  });
});
