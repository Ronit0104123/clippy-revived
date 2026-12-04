import { classifyPage } from '../core/classifier';
import { createDetector, type Detector } from '../core/detector';
import { buildVideoContext, extractContext } from '../core/extract';
import { problemSlug } from '../core/leetcode';
import { blockedReason, effectiveScale } from '../core/prefs';
import type { Signal } from '../core/signals';
import { localTip } from '../core/tips';
import {
  type AskNowResult,
  type ChatTurn,
  type HintLevel,
  type OpenChatResult,
  type PageType,
  type Status,
  TabMessageSchema,
  type TabState,
} from '../shared/messages';
import { send } from '../shared/send';
import { adoptCss, el } from '../ui/dom';
import { startCollectors, type Collectors } from './collectors';
import { createHud, HUD_CSS } from './hud';
import { createProblemTracker, pruneStaleProgress, type ProblemTracker } from './problem';
import { probeDom } from './probes';
import { createSpotlight, SPOTLIGHT_CSS } from './spotlight';
import { createVideoTracker, type VideoTracker } from './video';
import {
  type ChatCall,
  type ChatReq,
  createWidget,
  type HintCall,
  type HintReq,
  WIDGET_CSS,
} from './widget';

// Orchestrator: collectors → detector → widget. One instance per tab.
// Page text is read only when Clippy is about to help: to show the one-time
// consent preview, or (after opt-in) to build the hint request. The code in the editor is
// also checked on this device while Clippy is on, to notice when it is off track.

const TICK_MS = 1000;

const SENDS: Partial<Record<PageType, string[]>> = {
  coding: [
    'The problem statement',
    'Your code, with line numbers',
    'Your latest failing test result, time spent and failed runs',
    'If you chat with Clippy: your messages, and your current code each time',
    'Emails, keys and long numbers are removed first',
  ],
  video: [
    'Video title and channel',
    'Captions for the part you keep rewinding',
    'Never comments, history or the full URL',
  ],
};
const RECENT_MAX = 6;
/** A code problem must have lasted this long before it answers an explicit ask. */
const ASKED_TIP_MS = 8_000;
const CODE_MODE_NOTE =
  'Code mode is on: a level 3 hint, or a chat reply, can include the full code';

async function main() {
  if (chrome.extension.inIncognitoContext) return;

  let status: Status | null = null;
  let pageType: PageType = 'generic';
  let detector: Detector = createDetector(pageType);
  let collectors: Collectors | null = null;
  let problem: ProblemTracker | null = null;
  let video: VideoTracker | null = null;
  let url = location.href;
  let ticks = 0;
  let lastIdleMs = 0;
  const recent: Array<{ at: number; signal: Signal }> = [];

  const reason = () => (status ? blockedReason(status, Date.now()) : 'off');
  const mode = () => status?.practiceMode ?? 'practice';

  const emit = (signal: Signal) => {
    if (reason()) return; // off / snoozed / suppressed: collect nothing
    const now = Date.now();
    if (signal.kind === 'idle') lastIdleMs = signal.ms;
    problem?.onSignal(signal);
    video?.onSignal(signal);
    detector.push(signal, now);
    if (!['idle', 'dwell', 'edit', 'timeOnTask', 'offTrack'].includes(signal.kind)) {
      recent.unshift({ at: now, signal });
      recent.length = Math.min(recent.length, RECENT_MAX);
    }
  };

  /** Minutes the user chose to wait before being offered help, in ms; null = from difficulty. */
  const chosenWaitMs = () => (status?.waitMinutes ? status.waitMinutes * 60_000 : null);
  const budget = () => chosenWaitMs() ?? problem?.budget(mode()) ?? 0;

  const applySettings = () => {
    if (!status) return;
    detector.setScale(effectiveScale(status, pageType));
    detector.setWait(chosenWaitMs());
  };

  const setup = async (type: PageType) => {
    collectors?.stop();
    pageType = type;
    detector = createDetector(type);
    applySettings();
    recent.length = 0;
    const slug = type === 'coding' ? problemSlug(location.href) : null;
    problem = slug ? await createProblemTracker(slug) : null;
    video = type === 'video' ? createVideoTracker() : null;
    collectors = startCollectors(type, emit);
  };

  // One closed shadow root holds both the card and the debug overlay.
  const host = el('div', { attrs: { 'data-clippy': '' } });
  const root = host.attachShadow({ mode: 'closed' });
  adoptCss(root, WIDGET_CSS + HUD_CSS + SPOTLIGHT_CSS);
  document.documentElement.append(host);

  const spotlight = createSpotlight(root);
  async function hintCall({
    level,
    contextText,
    code,
    language,
    runResult,
    previous,
  }: HintReq): Promise<HintCall> {
    const p = problem?.get();
    const r = await send({
      type: 'hintRequest',
      payload: {
        host: location.hostname,
        pageType,
        contextText,
        ...(code ? { code } : {}),
        ...(code && language ? { language } : {}),
        ...(runResult ? { runResult } : {}),
        level,
        ...(p
          ? {
              problem: {
                difficulty: p.difficulty,
                minutes: Math.floor(p.activeMs / 60_000),
                failedRuns: p.failedRuns,
                practiceMode: mode(),
              },
            }
          : {}),
        ...(previous?.length ? { previous } : {}),
      },
    });
    if (r.ok && r.hint) return { ok: true, hint: r.hint };
    return { ok: false, error: r.ok ? 'bad_response' : r.error };
  }

  async function chatCall({
    messages,
    contextText,
    code,
    language,
    runResult,
  }: ChatReq): Promise<ChatCall> {
    const p = problem?.get();
    const r = await send({
      type: 'chatRequest',
      payload: {
        host: location.hostname,
        pageType: 'coding',
        contextText,
        ...(code ? { code } : {}),
        ...(code && language ? { language } : {}),
        ...(runResult ? { runResult } : {}),
        ...(p
          ? {
              problem: {
                difficulty: p.difficulty,
                minutes: Math.floor(p.activeMs / 60_000),
                failedRuns: p.failedRuns,
                practiceMode: mode(),
              },
            }
          : {}),
        messages,
      },
    });
    if (r.ok && r.chat)
      return { ok: true, reply: r.chat.reply, ...(r.chat.code ? { code: r.chat.code } : {}) };
    return { ok: false, error: r.ok ? 'bad_response' : r.error };
  }

  const widget = createWidget(root, {
    spot: (s) => spotlight.show(pageType === 'coding' ? s : null),
    onAsk: () => askNow(),
    consent: () => (status?.autoHints ? null : consentInfo()),
    onFeedback: (action) => void send({ type: 'feedback', action, pageType }).then(refreshStatus),
    getPreview: () =>
      video ? buildVideoContext(video.info()) : extractContext(document, pageType),
    chat: chatCall,
    allow: async () => {
      const r = await send({ type: 'setAutoHints', allowed: true });
      if (r.ok && r.status) status = r.status;
      return r.ok;
    },
    request: hintCall,
  });

  const consentInfo = () => ({
    host: location.hostname.replace(/^www\./, ''),
    sends: [
      ...(SENDS[pageType] ?? ['Visible text from this page, with sensitive bits removed']),
      ...(status?.allowCode && pageType === 'coding' ? [CODE_MODE_NOTE] : []),
    ],
  });

  /**
   * The user wants help: a ready-made tip if the code itself shows the problem (nothing is sent),
   * else a hint if this site is opted in, else the consent card. `code` says whether a tip fits.
   */
  const help = (evidence: string[], asked = false, code = false) => {
    const found = code ? collectors?.codeFinding() : null;
    // Someone who asked while half way through a line wants a real hint, not a typo check.
    const half = asked && found?.finding.issue !== 'gibberish' && (found?.ms ?? 0) < ASKED_TIP_MS;
    if (found && !half) return widget.tip(localTip(found.finding, found.language), evidence);
    if (status?.autoHints) void widget.deliver(evidence, true);
    else widget.offer({ evidence, ...consentInfo() });
  };

  /** Clippy noticed something: ask, and help only after a yes. The consent card is a question too. */
  const suggest = (evidence: string[], code: boolean) => {
    const tip = code && collectors?.codeFinding();
    if (!tip && !status?.autoHints) return widget.offer({ evidence, ...consentInfo() });
    widget.ask(evidence, () => {
      widget.close();
      help(evidence, false, code);
    });
  };

  /**
   * The side button, or "Ask Clippy" in the popup: the same path as a detected struggle, on demand.
   * It skips the timing rules (budget, hold, cooldown) but never the off, snooze or
   * per-site switches. A new site still gets the consent card first.
   */
  function askNow(): AskNowResult {
    const blocked = reason();
    if (blocked) return { ok: false, reason: blocked };
    if (widget.isOpen()) return { ok: false, reason: 'busy' };
    const now = Date.now();
    const ev = detector.evaluate(now);
    detector.markPrompted(now);
    help(
      ev.score.evidence.length ? ev.score.evidence : ['You asked Clippy for a hint'],
      true,
      true,
    );
    return { ok: true };
  }

  /**
   * "Chat with Clippy" in the popup. Coding pages only. Off, snooze and the per-site switch
   * still win, and a site that has not been turned on gets the consent card first.
   */
  function openChat(): OpenChatResult {
    const blocked = reason();
    if (blocked) return { ok: false, reason: blocked };
    if (pageType !== 'coding') return { ok: false, reason: 'no_page' };
    if (widget.isPending()) return { ok: false, reason: 'busy' };
    if (!status?.autoHints) {
      help(['You asked to chat with Clippy']);
      return { ok: true };
    }
    widget.openChat();
    return { ok: true };
  }

  /**
   * One message from the side panel's chat. Same rules as the chat card: off, snooze and the
   * per-site switch win, and the site must be turned on. The code is read again every time.
   */
  async function chatForPanel(messages: ChatTurn[]): Promise<ChatCall> {
    if (reason()) return { ok: false, error: 'not allowed' };
    if (pageType !== 'coding') return { ok: false, error: 'bad_response' };
    if (!status?.autoHints) return { ok: false, error: 'no_consent' };
    const ex = extractContext(document, pageType);
    return chatCall({
      messages,
      contextText: ex.text,
      ...(ex.code ? { code: ex.code } : {}),
      ...(ex.code && ex.language ? { language: ex.language } : {}),
      ...(ex.runResult ? { runResult: ex.runResult } : {}),
    });
  }

  /**
   * One hint for the side panel. Same rules as the hint card: off, snooze and the per-site switch
   * win, and the site must be turned on. The page is read again, and what it points at lights up.
   */
  async function hintForPanel(level: HintLevel, previous: string[]): Promise<HintCall> {
    if (reason()) return { ok: false, error: 'not allowed' };
    if (!status?.autoHints) return { ok: false, error: 'no_consent' };
    const ex = video ? buildVideoContext(video.info()) : extractContext(document, pageType);
    const res = await hintCall({
      level,
      contextText: ex.text,
      ...(ex.code ? { code: ex.code } : {}),
      ...(ex.code && ex.language ? { language: ex.language } : {}),
      ...(ex.runResult ? { runResult: ex.runResult } : {}),
      ...(previous.length ? { previous } : {}),
    });
    if (res.ok) {
      detector.markPrompted(Date.now()); // they have their hint, so no second prompt right behind it
      const line = res.hint.line ?? Number(/\bline (\d{1,4})\b/i.exec(res.hint.hint)?.[1] ?? 0);
      spotlight.show(
        pageType === 'coding'
          ? { ...(line ? { line } : {}), ...(res.hint.quote ? { quote: res.hint.quote } : {}) }
          : null,
      );
    }
    return res;
  }

  const renderHud = createHud(root, {
    forcePrompt: () => suggest(detector.evaluate(Date.now()).score.evidence, false),
    reset: () => {
      detector.reset();
      recent.length = 0;
    },
  });

  async function refreshStatus() {
    const r = await send({ type: 'getStatus' });
    if (r.ok && r.status) {
      status = r.status;
      applySettings();
    }
  }

  await refreshStatus();
  await setup(classifyPage(location.href, probeDom()));
  void pruneStaleProgress();

  // Settings changes from the popup apply immediately, no reload needed.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'prefs' in changes) void refreshStatus();
  });

  // The popup asks "what's happening in this tab?", or "ask Clippy for a hint now".
  chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    const msg = TabMessageSchema.safeParse(raw);
    if (sender.id !== chrome.runtime.id || !msg.success) return false;
    if (msg.data.type === 'askNow') {
      sendResponse(askNow());
      return false;
    }
    if (msg.data.type === 'openChat') {
      sendResponse(openChat());
      return false;
    }
    if (msg.data.type === 'hintTurn') {
      void hintForPanel(msg.data.level, msg.data.previous ?? []).then(sendResponse);
      return true;
    }
    if (msg.data.type === 'hintFeedback') {
      const { action } = msg.data;
      void send({ type: 'feedback', action, pageType }).then(refreshStatus);
      sendResponse({ ok: true });
      return false;
    }
    if (msg.data.type === 'chatTurn') {
      void chatForPanel(msg.data.messages).then(sendResponse);
      return true; // the answer comes later
    }
    const ev = detector.evaluate(Date.now());
    const p = problem?.get();
    const state: TabState = {
      pageType,
      href: location.origin + location.pathname,
      watching: reason() === null,
      reason: reason(),
      score: ev.score.score,
      threshold: ev.threshold,
      kinds: ev.kinds,
      minKinds: ev.minKinds,
      evidence: ev.score.evidence,
      problem: p
        ? {
            slug: p.slug,
            difficulty: p.difficulty,
            activeMs: p.activeMs,
            budgetMs: budget(),
            failedRuns: p.failedRuns,
            solved: p.solved,
          }
        : null,
      video: video
        ? {
            title: video.info().title.slice(0, 200),
            rewinds: video.rewindCount(),
            segment: video.segment(),
          }
        : null,
    };
    sendResponse(state);
    return false;
  });

  let busy = false;
  setInterval(() => {
    if (busy) return; // a setup() is still loading progress
    const now = Date.now();
    ticks++;

    // SPA navigation (LeetCode switches problems without reloading) or a
    // late-loading editor: re-classify and start fresh for the new problem.
    const type = classifyPage(location.href, probeDom());
    if (location.href !== url || (ticks % 5 === 0 && type !== pageType)) {
      const slugChanged = problemSlug(location.href) !== problemSlug(url);
      url = location.href;
      spotlight.hide();
      if (slugChanged || type !== pageType) {
        busy = true;
        if (widget.isAsking()) widget.close(); // the question was about the old page
        void setup(type).finally(() => (busy = false));
        return;
      }
    }

    const blocked = reason();
    if (!blocked) collectors?.tick(now); // off or snoozed: don't even look
    if (!blocked) video?.tick();
    if (problem && !blocked && collectors) {
      const p = problem.tick(
        now,
        document.visibilityState === 'visible',
        collectors.lastActivity(),
      );
      emit({ kind: 'timeOnTask', ms: p.activeMs, budgetMs: budget() });
    }

    widget.setLauncher(!blocked && (pageType === 'coding' || pageType === 'video'));
    const solved = problem?.get().solved ?? false;
    if (widget.isAsking() && (blocked || solved)) widget.close();
    if (!blocked && !solved && !widget.isOpen() && detector.shouldPrompt(now)) {
      const ev = detector.evaluate(now);
      detector.markPrompted(now);
      // Only when the code is why we are here: someone failing runs needs a real hint.
      suggest(ev.score.evidence, ev.offTrack);
      void send({ type: 'struggleDetected', score: ev.score });
    }

    renderHud(
      status?.debug
        ? {
            pageType,
            reason: blocked,
            ev: detector.evaluate(now),
            recent,
            idleMs: blocked ? 0 : lastIdleMs,
          }
        : null,
    );
  }, TICK_MS);
}

void main();
