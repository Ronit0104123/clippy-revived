import type { PageType } from '../shared/messages';
import type { Signal } from '../core/signals';
import { createCodeTracker } from '../core/code-health';
import { readEditor, RUN_FAILURE_RE, RUN_PASS_RE } from '../core/extract';
import { ACTIVE_WINDOW_MS } from '../core/leetcode';
import { parserFor } from './parsers';
import { EDITOR_SELECTOR } from './probes';

// Thin, dumb collectors: turn raw DOM events into Signals. All judgement lives in the
// detector. They read behaviour (keys pressed, scroll position, video time) and a few
// short status strings. On coding pages they also look at the code in the editor, only to judge
// whether it is off track. Nothing here is stored or leaves the tab.

export type Collectors = {
  tick(now: number): void;
  stop(): void;
  lastActivity(): number;
  /** What is wrong with the code right now, if anything (coding pages). */
  codeFinding(): ReturnType<ReturnType<typeof createCodeTracker>['finding']>;
  /** The code as it was when Run or Submit was last pressed, so a result can be matched to it. */
  judgedCode(): string | null;
};
type Emit = (s: Signal) => void;

const CODE_CHECK_MS = 2_000;

/** The editor's text, to tell whether the code changed. */
export const codeNow = (doc: Document = document): string | null =>
  readEditor(doc)
    ?.lines.map((l) => l.text)
    .join('\n') ?? null;

/** Which button was pressed: LeetCode's test ids first, then the button's own text. */
function runAction(target: EventTarget | null): 'run' | 'submit' | null {
  const b = target instanceof Element ? target.closest('button, [role="button"]') : null;
  if (!b) return null;
  const id = b.getAttribute('data-e2e-locator') ?? '';
  if (/submit/.test(id)) return 'submit';
  if (/run/.test(id)) return 'run';
  const text = b.textContent?.trim().toLowerCase();
  return text === 'submit' || text === 'run' ? text : null;
}

export function startCollectors(pageType: PageType, emit: Emit): Collectors {
  const cleanups: Array<() => void> = [];
  const listen = <K extends keyof DocumentEventMap>(
    target: Document | Window | HTMLElement,
    type: K,
    fn: (e: DocumentEventMap[K]) => void,
  ) => {
    const opts = { capture: true, passive: true };
    target.addEventListener(type, fn as EventListener, opts);
    cleanups.push(() => target.removeEventListener(type, fn as EventListener, opts));
  };

  // ---- activity / idle (all page types) ----
  let lastActivity = Date.now();
  const active = () => (lastActivity = Date.now());
  for (const t of ['keydown', 'pointerdown', 'wheel', 'scroll', 'mousemove'] as const)
    listen(document, t, active);

  // ---- editor keystrokes + reverts (coding) ----
  let edits = 0;
  let lastRevert = 0;
  let lastEdit = 0;
  let lastCheck = 0;
  let lastAction: 'run' | 'submit' | null = null;
  let judged: string | null = null;
  const judge = (action: 'run' | 'submit' | null) => {
    if (!action) return;
    lastAction = action;
    judged = codeNow();
  };
  const code = pageType === 'coding' ? createCodeTracker() : null;
  if (pageType === 'coding') {
    listen(document, 'click', (e) => {
      judge(runAction(e.target));
    });
    listen(document, 'keydown', (e) => {
      // LeetCode shortcuts: Ctrl/Cmd+Enter submits, Ctrl/Cmd+' runs the samples.
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') judge('submit');
      if ((e.metaKey || e.ctrlKey) && e.key === "'") judge('run');
      const inEditor = e.target instanceof Element && e.target.closest(EDITOR_SELECTOR);
      if (!inEditor) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (Date.now() - lastRevert > 1500) emit({ kind: 'revert' });
        lastRevert = Date.now();
      } else if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter') {
        edits++;
        lastEdit = Date.now();
      }
    });

    // Run results: short status strings like "Wrong Answer" / "Accepted" appearing.
    let lastResult = 0;
    const mo = new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes) {
          const text = n.textContent?.trim() ?? '';
          if (!text || text.length > 80 || Date.now() - lastResult < 1200) continue;
          const fail = RUN_FAILURE_RE.exec(text);
          if (fail) emit({ kind: 'failedRun', error: fail[1] });
          else if (RUN_PASS_RE.test(text))
            emit({ kind: 'progress', submitted: lastAction === 'submit' });
          else continue;
          lastResult = Date.now();
        }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    cleanups.push(() => mo.disconnect());
  }

  // ---- sections: re-reading / scroll jitter (article + generic) ----
  const sections = pageType === 'article' || pageType === 'generic' ? sectionTracker(emit) : null;

  // ---- video rewinds ----
  let video: HTMLVideoElement | null = null;
  let lastTime = 0;
  let seekFrom: number | null = null;
  // Browsers fire timeupdate *before* seeked, so remember where a seek started on
  // 'seeking' and ignore timeupdates until it finishes.
  const onTime = () => {
    if (video && seekFrom === null) lastTime = video.currentTime;
  };
  const onSeeking = () => {
    if (seekFrom === null) seekFrom = lastTime;
  };
  const onSeek = () => {
    if (!video) return;
    const from = seekFrom ?? lastTime;
    const to = video.currentTime;
    if (to < from - 3) emit({ kind: 'rewind', segmentStart: to, segmentEnd: from });
    lastTime = to;
    seekFrom = null;
  };
  const listeners: Array<[string, () => void]> = [
    ['timeupdate', onTime],
    ['seeking', onSeeking],
    ['seeked', onSeek],
  ];
  const attachVideo = () => {
    if (pageType !== 'video' || (video && video.isConnected)) return;
    for (const [t, f] of listeners) video?.removeEventListener(t, f);
    video =
      [...document.querySelectorAll('video')].sort((a, b) => b.offsetWidth - a.offsetWidth)[0] ??
      null;
    for (const [t, f] of listeners) video?.addEventListener(t, f);
    lastTime = video?.currentTime ?? 0;
    seekFrom = null;
  };
  cleanups.push(() => {
    for (const [t, f] of listeners) video?.removeEventListener(t, f);
  });

  return {
    tick(now) {
      // Idle only counts while the tab is visible; hidden tab = paused, not stuck.
      emit({ kind: 'idle', ms: document.visibilityState === 'visible' ? now - lastActivity : 0 });
      if (edits) emit({ kind: 'edit', count: edits });
      edits = 0;
      sections?.tick(now);
      if (code && now - lastCheck >= CODE_CHECK_MS) {
        lastCheck = now;
        const editor = readEditor(document);
        const active =
          document.visibilityState === 'visible' && now - lastActivity <= ACTIVE_WINDOW_MS;
        if (editor)
          code
            .update({ ...editor, parser: parserFor(editor.language), now, lastEdit, active })
            .forEach(emit);
      }
      attachVideo();
    },
    stop() {
      cleanups.forEach((f) => f());
    },
    lastActivity: () => lastActivity,
    codeFinding: () => code?.finding() ?? null,
    judgedCode: () => judged,
  };
}

/** Which section is the reader on? Headings if the page has them, else screen-sized chunks. */
function sectionTracker(emit: Emit) {
  const STABLE_MS = 1500; // ignore boundary jitter
  let current = -1;
  let candidate = -1;
  let candidateSince = 0;
  let currentSince = 0;
  const visited = new Set<number>();

  const indexNow = (): number => {
    const root =
      document.querySelector('article') ?? document.querySelector('main') ?? document.body;
    const heads = [...root.querySelectorAll('h1, h2, h3')];
    const line = window.innerHeight * 0.35;
    if (heads.length >= 3) {
      let idx = 0;
      heads.forEach((h, i) => {
        if (h.getBoundingClientRect().top < line) idx = i;
      });
      return idx;
    }
    return Math.floor((window.scrollY + line) / (window.innerHeight * 0.8));
  };

  return {
    tick(now: number) {
      if (document.visibilityState !== 'visible') return;
      const idx = indexNow();
      if (idx !== candidate) {
        candidate = idx;
        candidateSince = now;
      }
      if (candidate !== current && now - candidateSince >= STABLE_MS) {
        if (visited.has(candidate)) emit({ kind: 'sectionReturn', index: candidate });
        if (current >= 0) visited.add(current);
        visited.add(candidate);
        current = candidate;
        currentSince = now;
      }
      if (current >= 0) emit({ kind: 'dwell', ms: now - currentSince, regionIndex: current });
    },
  };
}
