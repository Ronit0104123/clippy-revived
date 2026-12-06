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
  type ChatResponse,
  type HintError,
  type HintResponse,
  type LastSent,
  MessageSchema,
  type Result,
} from '../shared/messages';

// Pure message router: no chrome.* here. Sender facts, storage and network are
// injected so the trust-boundary logic is unit-testable.

export const HINT_COOLDOWN_MS = 4_000;
/** Chat has its own, shorter cooldown so a conversation never collides with the hint one. */
export const CHAT_COOLDOWN_MS = 1_000;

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
export type ChatOutcome = { ok: true; chat: ChatResponse } | { ok: false; error: HintError };

export type RouterDeps = {
  getPrefs: () => Promise<Prefs>;
  savePrefs: (prefs: Prefs) => Promise<void>;
  now: () => number;
  session: {
    getLastSent: () => Promise<LastSent | null>;
    setLastSent: (v: LastSent | null) => Promise<void>;
    getLastHintAt: () => Promise<number>;
    setLastHintAt: (t: number) => Promise<void>;
    getLastChatAt: () => Promise<number>;
    setLastChatAt: (t: number) => Promise<void>;
  };
  proxy: {
    /** POSTs exactly `body` to the proxy */
    send: (body: string) => Promise<HintOutcome>;
    /** POSTs exactly `body` to the proxy's /chat */
    chat: (body: string) => Promise<ChatOutcome>;
    check: () => Promise<{ url: string; reachable: boolean; configured: boolean }>;
  };
};

const fail = (error: string): Result => ({ ok: false, error });

/**
 * The checks a request that reaches the model must pass: it comes from the tab it names, the
 * extension is not paused, and the site was opted in. The opt-in lives in our storage, not in
 * the message, so a page can't fake it.
 */
function gate(prefs: Prefs, host: string | undefined, claimed: string, now: number): string | null {
  if (!host || claimed !== host) return 'host mismatch';
  if (blockedReason(statusFor(prefs, host, now), now)) return 'not allowed';
  if (!prefs.autoHosts.includes(host)) return 'no_consent';
  return null;
}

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
    case 'setDisplay':
      return save({ ...prefs, display: msg.display });
    case 'setNotes':
      return save({ ...prefs, notes: msg.on });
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
      const refused = gate(prefs, host, p.host, now);
      if (refused || !host) return fail(refused ?? 'host mismatch');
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

    case 'chatRequest': {
      const p = msg.payload;
      // Same gates as a hint: right tab and host, not paused, and the site must be opted in.
      const refused = gate(prefs, host, p.host, now);
      if (refused || !host) return fail(refused ?? 'host mismatch');
      if (now - (await deps.session.getLastChatAt()) < CHAT_COOLDOWN_MS) return fail('cooldown');
      await deps.session.setLastChatAt(now);

      // As for hints: the host is not forwarded, and allowCode comes from our own storage.
      // (ChatRequestSchema has no allowCode field, so a page that sends one is refused above.)
      const body = JSON.stringify({
        contextText: p.contextText,
        ...(p.code ? { code: p.code } : {}),
        ...(p.code && p.language ? { language: p.language } : {}),
        ...(p.runResult ? { runResult: p.runResult } : {}),
        ...(p.problem ? { problem: p.problem } : {}),
        messages: p.messages,
        allowCode: prefs.allowCode,
      });
      await deps.session.setLastSent({ at: now, host, pageType: p.pageType, kind: 'chat', body });
      const out = await deps.proxy.chat(body);
      if (!out.ok) return fail(out.error);
      // The proxy already drops `code` unless allowCode was on; drop it here too, so a reply can
      // only carry code while the user's own setting says so.
      const { code, ...plain } = out.chat;
      return { ok: true, chat: prefs.allowCode && code ? { ...plain, code } : plain };
    }
  }
}
