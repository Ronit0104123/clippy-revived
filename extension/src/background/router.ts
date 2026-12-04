import {
  applyFeedback,
  blockedReason,
  DEFAULT_PREFS,
  type Prefs,
  setAutoHints,
  setSuppressed,
  SNOOZE_MS,
  statusFor,
} from '../core/prefs';
import {
  ALLOWED_SENDERS,
  type HintError,
  type HintResponse,
  type LastSent,
  MessageSchema,
  type Result,
} from '../shared/messages';

// Pure message router: no chrome.* here. Sender facts, storage and network are
// injected so the trust-boundary logic is unit-testable.

export const HINT_COOLDOWN_MS = 4_000;

export type SenderInfo = {
  /** true only when sender.id === chrome.runtime.id */
  fromThisExtension: boolean;
  /** 'content' when the message came from a tab, 'popup' for extension pages */
  context: 'popup' | 'content';
  incognito: boolean;
  /** hostname of the sending tab (content only), from Chrome, not from the message */
  tabHost?: string;
};

export type HintOutcome = { ok: true; hint: HintResponse } | { ok: false; error: HintError };

export type RouterDeps = {
  getPrefs: () => Promise<Prefs>;
  savePrefs: (prefs: Prefs) => Promise<void>;
  now: () => number;
  session: {
    getLastSent: () => Promise<LastSent | null>;
    setLastSent: (v: LastSent | null) => Promise<void>;
    getLastHintAt: () => Promise<number>;
    setLastHintAt: (t: number) => Promise<void>;
  };
  proxy: {
    /** POSTs exactly `body` to the proxy */
    send: (body: string) => Promise<HintOutcome>;
    check: () => Promise<{ url: string; reachable: boolean; configured: boolean }>;
  };
};

const fail = (error: string): Result => ({ ok: false, error });

export async function handleMessage(
  raw: unknown,
  sender: SenderInfo,
  deps: RouterDeps,
): Promise<Result> {
  if (!sender.fromThisExtension) return fail('unknown sender');
  if (sender.incognito) return fail('incognito not supported');

  const parsed = MessageSchema.safeParse(raw);
  if (!parsed.success) return fail('invalid message');
  const msg = parsed.data;

  if (!ALLOWED_SENDERS[msg.type].includes(sender.context)) return fail('sender not allowed');

  const now = deps.now();
  const prefs = await deps.getPrefs();
  // Content scripts can't claim another host: Chrome tells us which tab sent it.
  const host = sender.context === 'content' ? sender.tabHost : 'host' in msg ? msg.host : undefined;
  const save = async (next: Prefs): Promise<Result> => {
    await deps.savePrefs(next);
    return { ok: true, status: statusFor(next, host, now) };
  };

  switch (msg.type) {
    case 'getStatus':
      return { ok: true, status: statusFor(prefs, host, now) };
    case 'setEnabled':
      return save({ ...prefs, enabled: msg.enabled });
    case 'setDebug':
      return save({ ...prefs, debug: msg.enabled });
    case 'setSnooze':
      return save({ ...prefs, snoozedUntil: msg.on ? now + SNOOZE_MS : null });
    case 'setSuppressed':
      return save(setSuppressed(prefs, msg.host, msg.suppressed));
    case 'setSensitivity':
      return save({ ...prefs, sensitivity: msg.level });
    case 'setPracticeMode':
      return save({ ...prefs, practiceMode: msg.mode });
    case 'setShowTimer':
      return save({ ...prefs, showTimer: msg.on });
    case 'setCustomMinutes':
      return save({ ...prefs, customMinutes: msg.minutes });
    case 'setAllowCode':
      return save({ ...prefs, allowCode: msg.allowed });
    case 'setAutoHints':
      if (!host) return fail('no host');
      return save(setAutoHints(prefs, host, msg.allowed));
    case 'resetLearning':
      return save({ ...prefs, scale: { ...DEFAULT_PREFS.scale } });
    case 'feedback':
      if (!host) return fail('no host');
      return save(applyFeedback(prefs, msg.action, host, msg.pageType, now));
    case 'struggleDetected':
      return { ok: true };

    case 'getLastSent':
      return { ok: true, lastSent: await deps.session.getLastSent() };
    case 'clearData':
      await deps.session.setLastSent(null);
      return { ok: true, lastSent: null };
    case 'checkProxy':
      return { ok: true, proxy: await deps.proxy.check() };

    case 'hintRequest': {
      const p = msg.payload;
      if (!host || p.host !== host) return fail('host mismatch');
      if (blockedReason(statusFor(prefs, host, now), now)) return fail('not allowed');
      // The opt-in lives in our storage, not in the message: a page can't fake it.
      if (!prefs.autoHosts.includes(host)) return fail('no_consent');
      if (now - (await deps.session.getLastHintAt()) < HINT_COOLDOWN_MS) return fail('cooldown');
      await deps.session.setLastHintAt(now);

      // Host is deliberately not forwarded: the proxy only needs the text.
      // allowCode comes from our own storage, never from the message (the schema has no such
      // field, so a page that sends one is rejected above). Code mode is for coding pages only.
      const body = JSON.stringify({
        pageType: p.pageType,
        allowCode: prefs.allowCode && p.pageType === 'coding',
        contextText: p.contextText,
        ...(p.code ? { code: p.code } : {}),
        ...(p.code && p.language ? { language: p.language } : {}),
        ...(p.runResult ? { runResult: p.runResult } : {}),
        level: p.level,
        ...(p.problem ? { problem: p.problem } : {}),
        ...(p.previous?.length ? { previous: p.previous } : {}),
      });
      await deps.session.setLastSent({ at: now, host, pageType: p.pageType, level: p.level, body });
      const out = await deps.proxy.send(body);
      return out.ok ? { ok: true, hint: out.hint } : fail(out.error);
    }
  }
}
