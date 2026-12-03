import { classifyPage } from '../core/classifier';
import { createDetector, type Detector } from '../core/detector';
import { buildVideoContext, extractContext } from '../core/extract';
import { problemSlug } from '../core/leetcode';
import { blockedReason, effectiveScale } from '../core/prefs';
import type { Signal } from '../core/signals';
import {
  type AskNowResult,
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
import { createVideoTracker, type VideoTracker } from './video';
import { createWidget, WIDGET_CSS } from './widget';

// Orchestrator: collectors → detector → widget. One instance per tab.
// Page text is read only when Clippy is about to help: to show the one-time
// consent preview, or (after opt-in) to build the hint request.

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
    if (!['idle', 'dwell', 'edit', 'timeOnTask'].includes(signal.kind)) {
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
    collectors = startCollectors(type, emit);
  };

  // One closed shadow root holds both the card and the debug overlay.
  const host = el('div', { attrs: { 'data-clippy': '' } });
  const root = host.attachShadow({ mode: 'closed' });
  adoptCss(root, WIDGET_CSS + HUD_CSS);
  document.documentElement.append(host);

  const widget = createWidget(root, {
    onFeedback: (action) => void send({ type: 'feedback', action, pageType }).then(refreshStatus),
    getPreview: () =>
      video ? buildVideoContext(video.info()) : extractContext(document, pageType),
    chat: async ({ messages, contextText, code, language, runResult }) => {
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
    },
    allow: async () => {
      const r = await send({ type: 'setAutoHints', allowed: true });
      if (r.ok && r.status) status = r.status;
      return r.ok;
    },
    request: async ({ level, contextText, code, language, runResult, previous }) => {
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
    },
  });

  /** Stuck: hint straight away if this site is opted in, else ask once. */
  const help = (evidence: string[]) => {
    if (status?.autoHints) void widget.deliver(evidence);
    else
      widget.offer({
        evidence,
        host: location.hostname.replace(/^www\./, ''),
        sends: [
          ...(SENDS[pageType] ?? ['Visible text from this page, with sensitive bits removed']),
          ...(status?.allowCode && pageType === 'coding' ? [CODE_MODE_NOTE] : []),
        ],
      });
  };

  /**
   * "Ask Clippy" in the popup: the same path as a detected struggle, on demand.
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
    help(ev.score.evidence.length ? ev.score.evidence : ['You asked Clippy for a hint']);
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

  const renderHud = createHud(root, {
    forcePrompt: () => help(detector.evaluate(Date.now()).score.evidence),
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
    const ev = detector.evaluate(Date.now());
    const p = problem?.get();
    const state: TabState = {
      pageType,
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
            budgetMs: problem?.budget(mode()) ?? 0,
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
      if (slugChanged || type !== pageType) {
        busy = true;
        void setup(type).finally(() => (busy = false));
        return;
      }
    }

    collectors?.tick(now);
    const blocked = reason();
    if (!blocked) video?.tick();
    if (problem && !blocked && collectors) {
      const p = problem.tick(
        now,
        document.visibilityState === 'visible',
        collectors.lastActivity(),
      );
      emit({ kind: 'timeOnTask', ms: p.activeMs, budgetMs: problem.budget(mode()) });
    }

    const solved = problem?.get().solved ?? false;
    if (!blocked && !solved && !widget.isOpen() && detector.shouldPrompt(now)) {
      const ev = detector.evaluate(now);
      detector.markPrompted(now);
      help(ev.score.evidence);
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
