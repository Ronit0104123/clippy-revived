import { classifyPage } from '../core/classifier';
import { CONFIGS, createDetector, type Detector } from '../core/detector';
import {
  buildVideoContext,
  defaultIsVisible,
  extractContext,
  findPassedRun,
} from '../core/extract';
import { CUSTOM_MINUTES, problemSlug } from '../core/leetcode';
import { blockedReason, effectiveScale } from '../core/prefs';
import type { Signal } from '../core/signals';
import { localTip, passedTip } from '../core/tips';
import { isBuiltInSite } from '../shared/sites';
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
import { codeNow, startCollectors, type Collectors } from './collectors';
import { createHud, HUD_CSS } from './hud';
import { noteEntry, problemInfo, recordHint, recordSolved } from './notes';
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

/** False once the extension is reloaded or updated: this copy can no longer reach it. */
const connected = () => {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
};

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

/** Set while a copy runs here, so the popup starting Clippy can't start a second one. */
const RUNNING = '__clippyRunning';
type Flag = { [RUNNING]?: boolean };

/** Only LeetCode problems and YouTube videos. Elsewhere on those sites Clippy stays silent. */
const helpsHere = () => isBuiltInSite(location.href);
const pageTypeHere = () => (helpsHere() ? classifyPage(location.href, probeDom()) : 'generic');

async function main() {
  if (chrome.extension.inIncognitoContext) return;
  const flag = globalThis as Flag;
  if (flag[RUNNING]) return;
  flag[RUNNING] = true;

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
  /** When Clippy will ask at the latest: the custom time, or the budget's "well past" point. */
  const sideTimer = (pr: ProblemTracker) => {
    const t = time(pr);
    const over =
      (CONFIGS.coding.time?.overRatio ?? 1) * (status ? effectiveScale(status, 'coding') : 1);
    return {
      spentMs: pr.get().activeMs,
      askAtMs: t.exact ? t.budgetMs : t.budgetMs * over,
      exact: t.exact,
    };
  };
  const time = (pr: ProblemTracker) =>
    pr.timing(mode(), status?.customMinutes ?? CUSTOM_MINUTES.default);

  const emit = (signal: Signal) => {
    if (reason()) return; // off / snoozed / suppressed: collect nothing
    const now = Date.now();
    if (signal.kind === 'idle') lastIdleMs = signal.ms;
    const wasSolved = problem?.get().solved ?? true;
    problem?.onSignal(signal);
    // Accepted after a hint: the mistake note says it was solved.
    if (problem && !wasSolved && problem.get().solved) recordSolved(problem.get().slug, now);
    video?.onSignal(signal);
    detector.push(signal, now);
    if (!['idle', 'dwell', 'edit', 'timeOnTask', 'offTrack'].includes(signal.kind)) {
      recent.unshift({ at: now, signal });
      recent.length = Math.min(recent.length, RECENT_MAX);
    }
  };

  const applyScale = () => status && detector.setScale(effectiveScale(status, pageType));

  const setup = async (type: PageType) => {
    collectors?.stop();
    pageType = type;
    detector = createDetector(type);
    applyScale();
    recent.length = 0;
    const slug = type === 'coding' ? problemSlug(location.href) : null;
    problem = slug ? await createProblemTracker(slug) : null;
    video = type === 'video' ? createVideoTracker() : null;
    collectors = helpsHere() ? startCollectors(type, emit) : null;
  };

  // One closed shadow root holds both the card and the debug overlay.
  const host = el('div', { attrs: { 'data-clippy': '' } });
  const root = host.attachShadow({ mode: 'closed' });
  adoptCss(root, WIDGET_CSS + HUD_CSS + SPOTLIGHT_CSS);
  document.documentElement.append(host);

  const spotlight = createSpotlight(root);
  /** The hint service only hears practice or interview; a custom time is a practice style. */
  const hintMode = () => (mode() === 'interview' ? 'interview' : 'practice');

  /** What would be read from the page right now: the exact text a hint or chat message carries. */
  const preview = () =>
    video
      ? buildVideoContext(video.info())
      : extractContext(document, pageType, { skipPass: passedEarlier() });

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
                practiceMode: hintMode(),
              },
            }
          : {}),
        ...(previous?.length ? { previous } : {}),
      },
    });
    if (r.ok && r.hint) {
      // A mistake worth revising: keep a note of it, on this device only.
      if (p && pageType === 'coding' && status?.notes !== false)
        recordHint(
          problemInfo(p, document.title, language),
          noteEntry(r.hint, level, { code, runResult }, Date.now()),
        );
      return { ok: true, hint: r.hint };
    }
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
                practiceMode: hintMode(),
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
    getPreview: preview,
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

  /** LeetCode's result says the code passed, and the code is still what it judged. */
  const passed = () => {
    if (pageType !== 'coding') return null;
    const run = findPassedRun(document, defaultIsVisible);
    return run && !passedEarlier() ? run : null;
  };
  /** The result on screen is for code that has changed since. */
  function passedEarlier() {
    const judged = collectors?.judgedCode() ?? null;
    return judged !== null && judged !== codeNow();
  }

  /**
   * The user wants help: a ready-made tip if the code itself shows the problem (nothing is sent),
   * else a hint if this site is opted in, else the consent card. `code` says whether a tip fits.
   */
  const help = (evidence: string[], asked = false, code = false) => {
    // Already accepted: say so and point at LeetCode's own result. No AI needed.
    const pass = code ? passed() : null;
    if (pass) {
      const label = pass.total ? 'All tests passed' : 'Examples passed';
      return widget.tip(passedTip(pass), evidence, { mark: { el: pass.status, label } });
    }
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
    if (!helpsHere()) return { ok: false, reason: 'no_page' };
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
    const ex = preview();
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
    const ex = preview();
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
      applyScale();
    }
  }

  await refreshStatus();
  await setup(pageTypeHere());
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
            budgetMs: problem ? time(problem).budgetMs : 0,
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
  const timer = setInterval(() => {
    // After a reload the new copy takes over. This old one removes itself and stops quietly.
    if (!connected()) {
      clearInterval(timer);
      collectors?.stop();
      spotlight.hide();
      host.remove();
      flag[RUNNING] = false;
      return;
    }
    if (busy) return; // a setup() is still loading progress
    const now = Date.now();
    ticks++;

    // SPA navigation (LeetCode switches problems without reloading) or a
    // late-loading editor: re-classify and start fresh for the new problem.
    const type = pageTypeHere();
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

    const blocked = reason() ?? (helpsHere() ? null : 'off');
    if (!blocked) collectors?.tick(now); // off or snoozed: don't even look
    if (!blocked) video?.tick();
    if (problem && !blocked && collectors) {
      const p = problem.tick(
        now,
        document.visibilityState === 'visible',
        collectors.lastActivity(),
      );
      const t = time(problem);
      emit({ kind: 'timeOnTask', ms: p.activeMs, budgetMs: t.budgetMs, exact: t.exact });
    }

    widget.setLauncher(!blocked && (pageType === 'coding' || pageType === 'video'));
    const solved = problem?.get().solved ?? false;
    widget.setTimer(
      !blocked && !solved && problem && status?.showTimer !== false ? sideTimer(problem) : null,
    );
    if (widget.isAsking() && (blocked || solved)) widget.close();
    if (!blocked && !solved && !widget.isOpen() && detector.shouldPrompt(now)) {
      const ev = detector.evaluate(now);
      detector.markPrompted(now);
      // Only when the code is why we are here: someone failing runs needs a real hint.
      suggest(ev.score.evidence, ev.offTrack);
      void send({ type: 'struggleDetected', score: ev.score });
    }

    renderHud(
      status?.debug && helpsHere()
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
