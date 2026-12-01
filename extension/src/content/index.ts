import { classifyPage } from '../core/classifier';
import { createDetector, type Detector } from '../core/detector';
import { extractContext } from '../core/extract';
import { blockedReason, effectiveScale } from '../core/prefs';
import type { Signal } from '../core/signals';
import { type PageType, type Status, TabMessageSchema, type TabState } from '../shared/messages';
import { send } from '../shared/send';
import { adoptCss, el } from '../ui/dom';
import { startCollectors, type Collectors } from './collectors';
import { createHud, HUD_CSS } from './hud';
import { probeDom } from './probes';
import { createWidget, WIDGET_CSS } from './widget';

// Orchestrator: collectors → detector → widget. One instance per tab.
// Page text is read only after the user says yes, and only to build the preview.

const TICK_MS = 1000;
const RECENT_MAX = 6;

async function main() {
  if (chrome.extension.inIncognitoContext) return;

  let status: Status | null = null;
  let pageType: PageType = 'generic';
  let detector: Detector = createDetector(pageType);
  let collectors: Collectors | null = null;
  let url = location.href;
  let ticks = 0;
  let lastIdleMs = 0;
  const recent: Array<{ at: number; signal: Signal }> = [];

  const reason = () => (status ? blockedReason(status, Date.now()) : 'off');

  const emit = (signal: Signal) => {
    if (reason()) return; // off / snoozed / suppressed: collect nothing
    const now = Date.now();
    if (signal.kind === 'idle') lastIdleMs = signal.ms;
    detector.push(signal, now);
    if (signal.kind !== 'idle' && signal.kind !== 'dwell' && signal.kind !== 'edit') {
      recent.unshift({ at: now, signal });
      recent.length = Math.min(recent.length, RECENT_MAX);
    }
  };

  const applyScale = () => status && detector.setScale(effectiveScale(status, pageType));

  const setup = (type: PageType) => {
    collectors?.stop();
    pageType = type;
    detector = createDetector(type);
    applyScale();
    recent.length = 0;
    collectors = startCollectors(type, emit);
  };

  // One closed shadow root holds both the card and the debug overlay.
  const host = el('div', { attrs: { 'data-clippy': '' } });
  const root = host.attachShadow({ mode: 'closed' });
  adoptCss(root, WIDGET_CSS + HUD_CSS);
  document.documentElement.append(host);

  const widget = createWidget(root, {
    onFeedback: (action) => void send({ type: 'feedback', action, pageType }).then(refreshStatus),
    getPreview: () => extractContext(document, pageType),
    request: async ({ mode, contextText, reply, previous }) => {
      const r = await send({
        type: 'hintRequest',
        payload: {
          consent: true,
          host: location.hostname,
          pageType,
          contextText,
          mode,
          ...(reply ? { reply } : {}),
          ...(previous ? { previous } : {}),
        },
      });
      if (r.ok && r.hint) return { ok: true, hint: r.hint };
      return { ok: false, error: r.ok ? 'bad_response' : r.error };
    },
  });

  const renderHud = createHud(root, {
    forcePrompt: () => widget.showPrompt(detector.evaluate(Date.now()).score.evidence),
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
  setup(classifyPage(location.href, probeDom()));

  // Settings changes from the popup apply immediately, no reload needed.
  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area === 'local') void refreshStatus();
  });

  // The popup asks "what's happening in this tab?"
  chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || !TabMessageSchema.safeParse(raw).success) return false;
    const ev = detector.evaluate(Date.now());
    const state: TabState = {
      pageType,
      watching: reason() === null,
      reason: reason(),
      score: ev.score.score,
      threshold: ev.threshold,
      kinds: ev.kinds,
      minKinds: ev.minKinds,
      evidence: ev.score.evidence,
    };
    sendResponse(state);
    return false;
  });

  setInterval(() => {
    const now = Date.now();
    ticks++;

    // SPA navigation (LeetCode, YouTube) or a late-loading editor: re-classify.
    const type = classifyPage(location.href, probeDom());
    if (location.href !== url || (ticks % 5 === 0 && type !== pageType)) {
      url = location.href;
      setup(type);
    }

    collectors?.tick(now);
    const blocked = reason();
    if (!blocked && !widget.isOpen() && detector.shouldPrompt(now)) {
      const ev = detector.evaluate(now);
      detector.markPrompted(now);
      widget.showPrompt(ev.score.evidence);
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
