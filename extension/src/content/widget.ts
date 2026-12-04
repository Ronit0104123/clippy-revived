import { type Extracted, extractedChars } from '../core/extract';
import type { Tip } from '../core/tips';
import {
  type ChatTurn,
  type FeedbackAction,
  type HintLevel,
  type HintResponse,
  MAX_CHAT_TEXT_CHARS,
  MAX_CHAT_TURNS,
} from '../shared/messages';
import type { Spot } from './spotlight';
import { splitReply } from '../shared/reply';
import { contextView } from '../ui/context-view';
import { el } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { mascot } from '../ui/mascot';
import { CONTEXT_CSS, TOKENS, TOKENS_DARK } from '../ui/tokens';
import { ERROR_COPY, FALLBACK_ERROR } from '../shared/errors';

export { ERROR_COPY };

// The on-page helper card.
//   Clippy noticed something: it only asks. A hint comes after the user says yes.
//   First time on a site: the consent card is that question.
//   Hints climb a ladder: nudge → approach → walkthrough.
// Every string from the page or the model is set with textContent.

export type HintCall = { ok: true; hint: HintResponse } | { ok: false; error: string };

/** What one hint request carries: the page text, plus the code and run result when there are any. */
export type HintReq = {
  level: HintLevel;
  contextText: string;
  code?: string;
  language?: string;
  runResult?: string;
  previous?: string[];
};

/** One chat message: the conversation, plus the page as it is right now. */
export type ChatReq = {
  messages: ChatTurn[];
  contextText: string;
  code?: string;
  language?: string;
  runResult?: string;
};
export type ChatCall = { ok: true; reply: string; code?: string } | { ok: false; error: string };

export type WidgetHandlers = {
  /** The side button was clicked: the user wants help now. */
  onAsk?: () => void;
  /** What to show on the consent card, or null when this site is already opted in. */
  consent?: () => { host: string; sends: string[] } | null;
  /** Light up what the hint is about, or clear it. */
  spot?: (spot: Spot | null) => void;
  onFeedback: (action: FeedbackAction) => void;
  /** Build the exact text that will be sent. */
  getPreview: () => Extracted;
  /** Send a request. The widget never talks to the network itself. */
  request: (req: HintReq) => Promise<HintCall>;
  /** Send one chat message. Like `request`, the widget never talks to the network itself. */
  chat: (req: ChatReq) => Promise<ChatCall>;
  /** Store the per-site opt-in. Resolves false if it could not be saved. */
  allow: () => Promise<boolean>;
};

/** A bit more than the background's gap between hint requests (HINT_COOLDOWN_MS). */
const COOLDOWN_RETRY_MS = 4_200;

export const LEVELS: Record<HintLevel, { name: string; next: string }> = {
  1: { name: 'Nudge', next: 'Show the approach' },
  2: { name: 'Approach', next: 'Walk me through it' },
  3: { name: 'Walkthrough', next: '' },
};

export const WIDGET_CSS = `
:host { all: initial; ${TOKENS} }
@media (prefers-color-scheme: dark) { :host { ${TOKENS_DARK} } }
* { box-sizing: border-box; }
${CONTEXT_CSS}
.card {
  position: fixed; right: var(--s4); bottom: var(--s4); z-index: 2147483647;
  width: 344px; max-height: min(600px, calc(100vh - 48px));
  display: flex; flex-direction: column;
  border-radius: var(--radius-xl); background: var(--bg); color: var(--text);
  border: 1px solid var(--border); box-shadow: var(--shadow);
  font: 14px/1.5 var(--font); overflow: hidden;
  animation: enter 180ms cubic-bezier(.2,.8,.2,1);
}
.card[hidden] { display: none; }
@keyframes enter { from { opacity: 0; transform: translateY(12px) scale(.98); } }
.scroll {
  overflow: auto; padding: 0 var(--s3) var(--s3); display: grid; gap: var(--s3);
  scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;
}
.head { display: flex; align-items: flex-start; gap: 12px; padding: var(--s3); cursor: grab; touch-action: none; user-select: none; }
.card.dragging .head { cursor: grabbing; }
.tool { cursor: pointer; }
.badge {
  flex: none; width: 24px; height: 24px; display: grid; place-items: center; color: var(--text);
}
.badge.danger { color: var(--danger); }
.titles { flex: 1; min-width: 0; padding-top: 1px; }
h2 { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.35; letter-spacing: -.005em; }
.sub { margin: 2px 0 0; color: var(--muted); font-size: 13px; line-height: 1.45; }
.tools { display: flex; gap: 2px; margin: -4px -6px 0 0; }

button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  font: 500 13px/1 var(--font); cursor: pointer; border-radius: var(--radius);
  padding: 0 16px; height: 38px; background: var(--bg); color: var(--text); border: 1px solid var(--border);
  transition: background var(--t), border-color var(--t), color var(--t), transform var(--t);
}
button:hover { background: var(--surface); }
button:active { transform: translateY(1px); }
button:focus-visible, input:focus-visible, summary:focus-visible {
  outline: 2px solid var(--focus); outline-offset: 2px;
}
button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
button.primary:hover { background: var(--accent); opacity: .9; }
button.quiet { border-color: transparent; background: transparent; color: var(--muted); padding: 0 8px; }
button.quiet:hover { color: var(--text); background: var(--surface); }
button.tool { width: 28px; height: 28px; padding: 0; border: none; background: transparent; color: var(--muted); }
button.tool:hover { background: var(--surface); color: var(--text); }
button:disabled { opacity: .45; cursor: not-allowed; transform: none; }
.actions { display: flex; flex-wrap: wrap; gap: var(--s2); align-items: center; }
.actions.end { justify-content: flex-end; }
.actions .grow { flex: 1; }
.footer { padding: 4px var(--s3) var(--s3); }


.meta { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; color: var(--muted); }

.label { display: flex; align-items: center; gap: 6px; margin: 0 0 var(--s2); font-size: 12px; font-weight: 600; color: var(--muted); }
.ladder { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 0 var(--s3) 12px; }
.ladder span { font-size: 11.5px; color: var(--muted); padding-top: 6px; border-top: 2px solid var(--border); }
.ladder .done { border-color: var(--text); }
.ladder .on { border-color: var(--text); color: var(--text); font-weight: 500; }
.msgs { display: grid; gap: 10px; min-height: 120px; align-content: start; }
.msg { display: grid; gap: 3px; }
.msg .who { margin: 0; font-size: 11.5px; font-weight: 600; color: var(--muted); }
.msg .bubble {
  margin: 0; padding: 8px 12px; border-radius: var(--radius); font-size: 13.5px; line-height: 1.5;
  white-space: pre-wrap; overflow-wrap: anywhere; background: var(--surface); border: 1px solid var(--border);
}
.msg.user .bubble { background: var(--accent-soft); border-color: transparent; }
.msg.user { justify-items: end; }
.msg.user .bubble { max-width: 92%; }
.msg.thinking .bubble { color: var(--muted); font-style: italic; }
.chat-empty { margin: 0; font-size: 13px; color: var(--muted); }
.chat-error {
  display: grid; gap: 2px; padding: 8px 12px; border-radius: var(--radius);
  background: var(--danger-soft); color: var(--danger); font-size: 13px;
}
.chat-error p { margin: 0; }
.composer { display: grid; gap: var(--s2); }
.composer textarea {
  width: 100%; resize: none; padding: 8px 10px; border-radius: var(--radius);
  border: 1px solid var(--border-strong); background: var(--bg); color: var(--text);
  font: 13.5px/1.45 var(--font);
}
.composer textarea:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.answer {
  margin: 0; padding: 10px 12px; max-height: 220px; overflow: auto; border-radius: var(--radius);
  border: 1px solid var(--border); background: var(--code-bg); color: var(--text);
  font: 12px/1.55 var(--mono); white-space: pre; tab-size: 4;
  scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;
}
.answer:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.copy-note { font-size: 12px; color: var(--muted); align-self: center; }
.hint-text {
  margin: 0; font-size: 15px; line-height: 1.55;
}
ul.sends { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
ul.sends li { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; }
ul.sends li svg { flex: none; margin-top: 2px; color: var(--muted); }
details.peek summary { cursor: pointer; font-size: 12.5px; color: var(--muted); }
details.peek[open] summary { margin-bottom: var(--s2); }
.actions.quiet-row { gap: 0; margin-top: 6px; }
.actions.quiet-row button { height: 28px; font-size: 12px; }
ol.steps { margin: 0; padding: 0 0 0 20px; display: grid; gap: 8px; font-size: 14px; }
ol.steps li { padding-left: 4px; }
ol.steps li::marker { color: var(--muted); }
.source { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; color: var(--muted); }

.skeleton { height: 12px; border-radius: 6px; background: var(--surface-2); animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .45; } }
.thinking .badge svg { animation: bob 1.4s ease-in-out infinite; }
@keyframes bob { 50% { transform: translateY(-2px) rotate(-4deg); } }

.mini {
  position: fixed; right: var(--s4); bottom: var(--s4); z-index: 2147483647;
  height: 40px; padding: 0 14px 0 10px; border-radius: 99px; gap: 8px;
  background: var(--bg); color: var(--text); border: 1px solid var(--border); box-shadow: var(--shadow);
  font: 500 13px/1 var(--font);
}
.mini[hidden] { display: none; }
.launcher {
  position: fixed; right: 0; top: 50%; margin-top: -22px; z-index: 2147483646;
  width: 34px; height: 44px; padding: 0; border-radius: 10px 0 0 10px; border-right: none;
  background: var(--bg); color: var(--text); opacity: .75;
  transition: opacity var(--t), width var(--t);
}
.launcher:hover, .launcher:focus-visible { opacity: 1; width: 42px; background: var(--bg); }
.launcher:active { transform: none; }
.launcher[hidden] { display: none; }
.launcher.timed { height: 58px; margin-top: -29px; flex-direction: column; gap: 3px; overflow: hidden; }
.launcher .time { display: none; font: 600 10px/1 var(--font); font-variant-numeric: tabular-nums; }
.launcher.timed .time { display: block; }
.launcher .fill { display: none; position: absolute; left: 0; bottom: 0; width: 3px; height: calc(var(--p, 0) * 100%); background: var(--accent); transition: height var(--t); }
.launcher.timed .fill { display: block; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .card, .skeleton, .thinking .badge svg { animation: none !important; }
  * { transition: none !important; }
}
`;

const FIX_STEPS = [
  'Fix this line first. Later errors often go away with it.',
  'Run the code again.',
];

/** "Ask Clippy. 5 of 15 min on this problem. Clippy asks by 15 min." */
export function timerLabel(t: { spentMs: number; askAtMs: number; exact: boolean }): string {
  const spent = Math.floor(t.spentMs / 60_000);
  const at = Math.round(t.askAtMs / 60_000);
  return `Ask Clippy. ${spent} of ${at} min on this problem. Clippy asks ${t.exact ? 'at' : 'by'} ${at} min.`;
}

export function createWidget(root: ShadowRoot | HTMLElement, h: WidgetHandlers) {
  const live = el('div', { class: 'sr', attrs: { 'aria-live': 'polite' } });
  const miniLabel = el('span');
  const mini = el(
    'button',
    { class: 'mini', attrs: { type: 'button', hidden: '', 'aria-label': 'Reopen Clippy' } },
    [el('span', { class: 'badge' }, [mascot(18)]), miniLabel],
  );
  const launcher = el(
    'button',
    {
      class: 'launcher',
      attrs: { type: 'button', hidden: '', 'aria-label': 'Ask Clippy', title: 'Ask Clippy' },
      on: { click: () => h.onAsk?.() },
    },
    [mascot(20), el('span', { class: 'time' }), el('span', { class: 'fill' })],
  );
  const timeText = launcher.querySelector<HTMLElement>('.time')!;
  const fill = launcher.querySelector<HTMLElement>('.fill')!;
  root.append(live, mini, launcher);

  let card: HTMLElement | null = null;
  let pending = false;
  let launcherOn = false;
  let asking = false;
  /** The side button steps aside while a card (or its minimized pill) is up. */
  const syncLauncher = () => {
    launcher.hidden = !launcherOn || card !== null || pending;
  };
  /** The page, code and run result as they were when this hint started. */
  let sending: Pick<HintReq, 'contextText' | 'code' | 'language' | 'runResult'> = {
    contextText: '',
  };
  let reason = '';
  let given: string[] = [];
  let current: HintResponse | undefined;
  let lastReq: HintReq | null = null;
  let hintLevel: HintLevel = 1;
  // Chat history lives in this closure only: never stored, dropped when the card closes.
  let chatTurns: ChatTurn[] = [];
  // Code a reply came with (code mode), kept beside its turn so re-opening the chat still shows it.
  const chatCode = new WeakMap<ChatTurn, string>();
  let chatBusy = false;
  // Where the user dragged the card to. Kept in memory so the next card opens in the same spot.
  let dragged: { left: number; top: number } | null = null;
  let chatSession = 0;

  const announce = (s: string) => (live.textContent = s);

  const btn = (text: string, onClick: () => void, cls = '', ic?: IconName, iconAfter = false) => {
    const b = el('button', { class: cls, attrs: { type: 'button' }, on: { click: onClick } });
    if (ic && !iconAfter) b.append(icon(ic, 15));
    b.append(document.createTextNode(text));
    if (ic && iconAfter) b.append(icon(ic, 15));
    return b;
  };

  function ladder(level: HintLevel) {
    return el(
      'div',
      { class: 'ladder', attrs: { 'aria-label': `Hint ${level} of 3: ${LEVELS[level].name}` } },
      ([1, 2, 3] as const).map((n) =>
        el('span', {
          class: n === level ? 'on' : n < level ? 'done' : '',
          text: LEVELS[n].name,
        }),
      ),
    );
  }

  function frame(o: {
    title: string;
    sub?: string;
    level?: HintLevel;
    body: Array<Node | null>;
    footer?: Node;
    onClose: () => void;
    badge?: Node;
    tone?: 'danger';
    mini: string;
  }): HTMLElement {
    const id = `clippy-title-${Math.random().toString(36).slice(2)}`;
    const node = el(
      'section',
      { class: 'card', attrs: { role: 'dialog', 'aria-labelledby': id } },
      [
        el('div', { class: 'head' }, [
          el('span', { class: o.tone === 'danger' ? 'badge danger' : 'badge' }, [
            o.badge ?? mascot(22),
          ]),
          el('div', { class: 'titles' }, [
            el('h2', { text: o.title, attrs: { id } }),
            o.sub ? el('p', { class: 'sub', text: o.sub }) : null,
          ]),
          el('div', { class: 'tools' }, [
            el(
              'button',
              {
                class: 'tool',
                attrs: { type: 'button', 'aria-label': 'Minimize' },
                on: { click: () => minimize(o.mini) },
              },
              [icon('minus', 16)],
            ),
            el(
              'button',
              {
                class: 'tool',
                attrs: { type: 'button', 'aria-label': 'Close' },
                on: { click: o.onClose },
              },
              [icon('x', 16)],
            ),
          ]),
        ]),
        o.level ? ladder(o.level) : null,
        o.body.length ? el('div', { class: 'scroll' }, o.body) : null,
        o.footer ? el('div', { class: 'footer' }, [o.footer]) : null,
      ],
    );
    node.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape') o.onClose();
    });
    const head = node.querySelector<HTMLElement>('.head');
    if (head) makeDraggable(node, head);
    return node;
  }

  /** Put the card where the user left it, kept inside the window. */
  function place(node: HTMLElement) {
    if (!dragged) return;
    const r = node.getBoundingClientRect();
    const left = Math.min(Math.max(0, dragged.left), Math.max(0, window.innerWidth - r.width));
    const top = Math.min(Math.max(0, dragged.top), Math.max(0, window.innerHeight - r.height));
    dragged = { left, top };
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    node.style.right = 'auto';
    node.style.bottom = 'auto';
  }

  /** Drag the card by its header. The buttons in it still just click. */
  function makeDraggable(node: HTMLElement, head: HTMLElement) {
    let from: { x: number; y: number; left: number; top: number } | null = null;
    head.addEventListener('pointerdown', (e) => {
      const p = e as PointerEvent;
      if (p.button > 0 || (p.target as Element).closest('button')) return;
      const r = node.getBoundingClientRect();
      from = { x: p.clientX, y: p.clientY, left: r.left, top: r.top };
      head.setPointerCapture?.(p.pointerId);
      node.classList.add('dragging');
    });
    head.addEventListener('pointermove', (e) => {
      if (!from) return;
      const p = e as PointerEvent;
      dragged = { left: from.left + p.clientX - from.x, top: from.top + p.clientY - from.y };
      place(node);
    });
    const stop = () => {
      from = null;
      node.classList.remove('dragging');
    };
    head.addEventListener('pointerup', stop);
    head.addEventListener('pointercancel', stop);
  }
  // A smaller window must not leave the card off screen.
  window.addEventListener('resize', () => {
    if (card) place(card);
  });

  function show(next: HTMLElement, focus: string | null = 'button.primary, button') {
    asking = false;
    h.spot?.(null);
    mini.hidden = true;
    if (card) card.replaceWith(next);
    else root.append(next);
    card = next;
    place(next);
    syncLauncher();
    if (!focus) return;
    // First selector that matches wins (a selector list would pick DOM order instead).
    for (const sel of focus.split(',')) {
      const target = next.querySelector<HTMLElement>(sel.trim());
      if (target) {
        target.focus();
        break;
      }
    }
  }

  function minimize(label: string) {
    if (!card) return;
    card.hidden = true;
    miniLabel.textContent = label;
    mini.hidden = false;
    mini.focus();
  }
  mini.addEventListener('click', () => {
    if (!card) return;
    card.hidden = false;
    mini.hidden = true;
    card.querySelector<HTMLElement>('button.primary, button')?.focus();
  });

  function close() {
    card?.remove();
    h.spot?.(null);
    card = null;
    asking = false;
    mini.hidden = true;
    syncLauncher();
    chatTurns = [];
    chatBusy = false;
    chatSession++; // an answer still in flight is dropped
  }

  const fb =
    (action: FeedbackAction, then = close) =>
    () => {
      h.onFeedback(action);
      then();
    };

  /** Read the page again: the user may have edited their code or run it since the last hint. */
  function snapshot() {
    const ex = h.getPreview();
    sending = {
      contextText: ex.text,
      ...(ex.code ? { code: ex.code } : {}),
      ...(ex.code && ex.language ? { language: ex.language } : {}),
      ...(ex.runResult ? { runResult: ex.runResult } : {}),
    };
    return ex;
  }

  function start(evidence: string[]) {
    const ex = snapshot();
    reason = evidence.slice(0, 2).join(' · ');
    given = [];
    current = undefined;
    return ex;
  }

  // ---- Clippy noticed something: ask first. Nothing is shown or sent until they say yes. ----
  function ask(evidence: string[], yes: () => void) {
    show(
      frame({
        title: 'Stuck? Want a hint?',
        sub: evidence.slice(0, 2).join(' · ') || undefined,
        mini: 'Want a hint?',
        onClose: fb('notNow'),
        body: [],
        footer: el('div', { class: 'actions' }, [
          btn('Yes, a small hint', yes, 'primary'),
          btn('Not now', fb('notNow')),
          el('span', { class: 'grow' }),
          btn('Snooze', fb('snooze'), 'quiet'),
        ]),
      }),
      null, // they may be typing: a stray Enter must not count as a yes
    );
    asking = true;
    announce('Clippy can give you a hint.');
  }

  // ---- First time on a site: one consent card ----
  type Want = { level: HintLevel; previous?: string[] };
  function offer(
    o: { evidence: string[]; host: string; sends: string[] },
    want: Want = { level: 1 },
  ) {
    const ex = start(o.evidence);
    given = want.previous ?? [];
    const notes = [
      `${extractedChars(ex).toLocaleString()} characters`,
      ex.redactions
        ? `${ex.redactions} item${ex.redactions > 1 ? 's' : ''} removed`
        : 'nothing sensitive found',
    ].join(' · ');
    const allow = async () => {
      if (!(await h.allow())) return showError('network');
      h.onFeedback('helpful');
      await run({ ...want, ...sending }, true);
    };
    show(
      frame({
        title: 'Stuck? Clippy can jump in',
        sub: `Turn on once for ${o.host}. After that, Clippy asks before each hint.`,
        mini: 'Hints for this site?',
        onClose: fb('notNow'),
        body: [
          reason ? el('p', { class: 'meta', text: `Why now: ${reason}` }) : null,
          el('div', {}, [
            el('p', { class: 'label' }, [
              icon('lock', 14),
              document.createTextNode('What gets sent'),
            ]),
            el(
              'ul',
              { class: 'sends' },
              o.sends.map((t) => el('li', {}, [icon('check', 14), el('span', { text: t })])),
            ),
          ]),
          el('details', { class: 'peek' }, [
            el('summary', { text: `See the exact text (${notes})` }),
            contextView(
              {
                contextText: ex.text,
                code: ex.code,
                language: ex.language,
                runResult: ex.runResult,
              },
              { testId: 'preview' },
            ),
          ]),
        ],
        footer: el('div', {}, [
          el('div', { class: 'actions' }, [
            btn('Turn on and show hint', () => void allow(), 'primary', 'bulb'),
            btn('Not now', fb('notNow')),
          ]),
          el('div', { class: 'actions quiet-row' }, [
            btn("Don't ask on this site", fb('neverThisSite'), 'quiet', 'slash'),
          ]),
        ]),
      }),
    );
    announce('Clippy can give hints on this site.');
  }

  // ---- Already opted in: fetch first, then show the hint ----
  // When the user asked for it, show the loading card so the click has a visible effect.
  async function deliver(evidence: string[], asked = false) {
    start(evidence);
    pending = true;
    syncLauncher();
    try {
      await run({ level: 1, ...sending }, asked);
    } finally {
      pending = false;
      syncLauncher();
    }
  }

  // ---- A problem Clippy can see by itself: no request, so no consent needed ----
  /** A ready-made card. `spot` marks something on the page in place of the hint's own line. */
  function tip(t: Tip, evidence: string[], spot?: Spot) {
    reason = evidence.slice(0, 2).join(' · ');
    given = [];
    showHint(t, 1, t, spot);
  }

  /** From a tip to a real hint. This is the first thing that leaves the browser. */
  function more(level: HintLevel) {
    const want = { level, previous: given };
    const ask = h.consent?.();
    if (ask) return offer({ evidence: reason ? [reason] : [], ...ask }, want);
    snapshot();
    void run({ ...want, ...sending }, true);
  }

  function showLoading(level: HintLevel) {
    const bars = [0, 1, 2].map(() => el('div', { class: 'skeleton' }));
    const node = frame({
      title: `Getting the ${LEVELS[level].name.toLowerCase()}…`,
      sub: 'Usually a few seconds.',
      level,
      mini: 'Thinking…',
      onClose: close,
      body: [el('div', { attrs: { 'aria-busy': 'true' } }, bars)],
    });
    node.classList.add('thinking');
    show(node, '.tool');
    bars.forEach((b, i) => {
      b.style.width = ['92%', '78%', '64%'][i] ?? '80%';
      b.style.marginTop = i ? '10px' : '0';
    });
    announce('Getting a hint');
  }

  async function run(req: HintReq, visible: boolean) {
    lastReq = req;
    if (visible) showLoading(req.level);
    let res = await h.request(req);
    // Asked again within the background's few-second gap (say, "Try again" right after an
    // error): wait it out once instead of showing an error about waiting.
    if (!res.ok && res.error === 'cooldown') {
      await new Promise((r) => setTimeout(r, COOLDOWN_RETRY_MS));
      res = await h.request(req);
    }
    if (res.ok) showHint(res.hint, req.level);
    else showError(res.error);
  }

  // ---- Code mode: the reply carries code. Text nodes only, plus a Copy button. ----
  function codeBlock(code: string, label = 'Code') {
    const codeEl = el('code', { text: code });
    const note = el('span', { class: 'copy-note', attrs: { role: 'status' } });
    const copy = async () => {
      try {
        if (!navigator.clipboard?.writeText) throw new Error('no clipboard access');
        await navigator.clipboard.writeText(code);
        note.textContent = 'Copied';
      } catch {
        // Not allowed here: select the code so the user can copy it themselves.
        try {
          window.getSelection()?.selectAllChildren(codeEl);
        } catch {
          /* selecting is best effort */
        }
        note.textContent = 'Press Ctrl+C (⌘C on Mac) to copy';
      }
    };
    return el('div', { class: 'code-block', attrs: { 'data-testid': 'code' } }, [
      el('p', { class: 'label' }, [icon('code', 14), document.createTextNode(label)]),
      el('pre', { class: 'answer', attrs: { tabindex: '0', 'aria-label': 'Suggested code' } }, [
        codeEl,
      ]),
      el('div', { class: 'actions' }, [btn('Copy', () => void copy(), '', 'copy'), note]),
    ]);
  }

  // ---- Chat: a conversation about the current problem ----
  /** The last turns that fit the request, starting with the user's (a conversation can't open with a reply). */
  function sendableTurns(): ChatTurn[] {
    const recent = chatTurns
      .slice(-MAX_CHAT_TURNS)
      .map((t) => ({ role: t.role, text: t.text.slice(0, MAX_CHAT_TEXT_CHARS) }));
    while (recent[0]?.role === 'assistant') recent.shift();
    return recent;
  }

  function openChat() {
    const list = el('div', {
      class: 'msgs',
      attrs: { role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' },
    });
    const input = el('textarea', {
      attrs: {
        rows: '2',
        maxlength: String(MAX_CHAT_TEXT_CHARS),
        placeholder: 'Ask about your code, e.g. "what is wrong with my loop?"',
        'aria-label': 'Message to Clippy',
      },
    });
    const sendBtn = btn('Send', () => void submit(), 'primary', 'send', true);
    let scroller: HTMLElement | null = null;

    const message = (turn: ChatTurn, code = chatCode.get(turn)) =>
      el('div', { class: `msg ${turn.role}` }, [
        el('p', { class: 'who', text: turn.role === 'user' ? 'You' : 'Clippy' }),
        // Clippy's reply may hold one block of pseudocode: show it as a block, not as prose.
        ...(turn.role === 'assistant'
          ? splitReply(turn.text)
          : [{ kind: 'text', text: turn.text }]
        ).map((p) =>
          p.kind === 'pseudocode'
            ? codeBlock(p.text, 'Pseudocode')
            : el('p', { class: 'bubble', text: p.text }),
        ),
        code ? codeBlock(code) : null,
      ]);
    const toEnd = () => {
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    };
    // Going back to the hint swaps the card, so wait for the answer that is on its way.
    const backBtn = current
      ? btn('Back to hint', () => showHint(current as HintResponse, hintLevel), 'quiet')
      : null;
    const setBusy = (on: boolean) => {
      chatBusy = on;
      sendBtn.disabled = on;
      if (backBtn) backBtn.disabled = on;
    };

    // Re-showing the card (from a minimised hint, say) keeps the conversation so far.
    if (chatTurns.length) for (const t of chatTurns) list.append(message(t));
    else
      list.append(
        el('p', {
          class: 'chat-empty',
          text: 'Ask me anything about this problem. I can see your current code, so I can point at lines.',
        }),
      );

    async function submit() {
      const text = input.value.trim();
      if (!text || chatBusy) return;
      const session = chatSession;
      list.querySelector('.chat-empty, .chat-error')?.remove();
      const turn: ChatTurn = { role: 'user', text };
      chatTurns.push(turn);
      const mine = message(turn);
      const wait = el('div', { class: 'msg assistant thinking', attrs: { 'aria-busy': 'true' } }, [
        el('p', { class: 'who', text: 'Clippy' }),
        el('p', { class: 'bubble', text: 'Looking at your code…' }),
      ]);
      list.append(mine, wait);
      input.value = '';
      setBusy(true);
      toEnd();

      // Read the page again for every message, so Clippy always sees the latest code.
      const ex = h.getPreview();
      const res = await h.chat({
        messages: sendableTurns(),
        contextText: ex.text,
        ...(ex.code ? { code: ex.code } : {}),
        ...(ex.code && ex.language ? { language: ex.language } : {}),
        ...(ex.runResult ? { runResult: ex.runResult } : {}),
      });
      if (session !== chatSession) return; // the card was closed meanwhile
      wait.remove();
      setBusy(false);
      if (res.ok) {
        const answer: ChatTurn = { role: 'assistant', text: res.reply };
        if (res.code) chatCode.set(answer, res.code);
        chatTurns.push(answer);
        list.append(message(answer));
        announce(
          `Clippy: ${splitReply(res.reply)
            .map((p) => p.text)
            .join(' ')}`,
        );
      } else {
        // Take the message back so the user can send it again, and say what went wrong.
        chatTurns.pop();
        mine.remove();
        input.value = text;
        const copy = ERROR_COPY[res.error] ?? FALLBACK_ERROR;
        list.append(
          el('div', { class: 'chat-error', attrs: { role: 'alert' } }, [
            el('p', { text: copy.title }),
            el('p', { text: copy.body }),
          ]),
        );
      }
      toEnd();
      input.focus();
    }

    input.addEventListener('keydown', (e) => {
      // Keep the page's own shortcuts (the editor, the site) from seeing what is being typed.
      e.stopPropagation();
      if (e.key === 'Escape') return close(); // stopped above, so the card never hears it
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void submit();
      }
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    input.addEventListener('keypress', (e) => e.stopPropagation());

    const node = frame({
      title: 'Chat with Clippy',
      sub: 'About the code on this page',
      mini: 'Chat',
      onClose: close,
      body: [list],
      footer: el('div', { class: 'composer' }, [
        input,
        el('div', { class: 'actions' }, [backBtn, el('span', { class: 'grow' }), sendBtn]),
      ]),
    });
    show(node, 'textarea');
    scroller = node.querySelector<HTMLElement>('.scroll');
    toEnd();
    announce('Chat with Clippy');
  }

  // ---- The hint ----
  function showHint(hint: HintResponse, level: HintLevel, local?: Tip, spot?: Spot) {
    current = hint;
    hintLevel = level;
    given = [...given, hint.hint].slice(-2);
    // Two things to try are enough for a nudge; later levels are asked for, so show them all.
    const steps = (level === 1 ? hint.steps.slice(0, 2) : hint.steps).map((text) =>
      el('li', { text }),
    );
    const next = local ? local.next.level : level < 3 ? ((level + 1) as HintLevel) : null;
    const answer = hint.code ? codeBlock(hint.code) : null;

    show(
      frame({
        title:
          local?.title ??
          (LEVELS[level].name === 'Nudge' ? "Here's what to look at" : LEVELS[level].name),
        sub: reason || undefined,
        ...(local ? {} : { level }),
        mini: 'Hint ready',
        onClose: close,
        body: [
          el('p', { class: 'source', attrs: { 'data-testid': 'source' } }, [
            icon(local ? 'lock' : 'bulb', 13),
            document.createTextNode(local ? 'No AI used. Nothing was sent.' : 'AI hint'),
          ]),
          el('p', { class: 'hint-text', text: hint.hint, attrs: { 'data-testid': 'hint' } }),
          el('div', {}, [
            el('p', { class: 'label', text: 'Try this' }),
            el('ol', { class: 'steps' }, steps),
          ]),
          answer,
        ],
        footer: el('div', {}, [
          el(
            'div',
            { class: 'actions' },
            [
              local?.fix ? btn('Show the fix', () => showFix(local)) : null,
              next
                ? btn(
                    local ? local.next.label : LEVELS[level].next,
                    () => {
                      h.onFeedback('biggerHint');
                      more(next);
                    },
                    local?.fix ? '' : 'primary',
                    'bulb',
                  )
                : null,
              btn('Got it', fb('helpful'), next && !local?.fix ? '' : 'primary'),
            ].filter(Boolean) as Node[],
          ),
          el('div', { class: 'actions quiet-row' }, [
            btn('Chat with Clippy', openChat, 'quiet', 'chat'),
            btn('Not helpful', fb('notHelpful'), 'quiet'),
          ]),
        ]),
      }),
    );
    const line = hint.line ?? Number(/\bline (\d{1,4})\b/i.exec(hint.hint)?.[1] ?? 0);
    h.spot?.(spot ?? { ...(line ? { line } : {}), ...(hint.quote ? { quote: hint.quote } : {}) });
    announce(`Hint: ${hint.hint}`);
  }

  /** The second step of a tip, only after they ask for it. */
  function showFix({ fix, ...t }: Tip) {
    const answer = { ...t, hint: fix ?? t.hint, steps: FIX_STEPS };
    showHint(answer, 1, answer);
  }

  // ---- Error ----
  function showError(code: string) {
    const copy = ERROR_COPY[code] ?? FALLBACK_ERROR;
    const node = frame({
      title: copy.title,
      sub: copy.body,
      tone: 'danger',
      badge: icon(
        code === 'not_configured'
          ? 'plug'
          : code === 'rate_limited' || code === 'daily_limit' || code === 'cooldown'
            ? 'clock'
            : 'refresh',
        20,
      ),
      mini: copy.title,
      onClose: close,
      body: [],
      footer: el(
        'div',
        { class: 'actions end' },
        [
          btn('Close', close),
          copy.retry && lastReq
            ? btn('Try again', () => lastReq && void run(lastReq, true), 'primary', 'refresh')
            : null,
        ].filter(Boolean) as Node[],
      ),
    });
    node.setAttribute('role', 'alertdialog');
    show(node);
    announce(copy.title);
  }

  return {
    offer,
    deliver,
    tip,
    /** Open the chat card (the user asked for it). */
    openChat,
    close,
    ask,
    /** Showing the question, with no answer yet. */
    isAsking: () => asking,
    isOpen: () => card !== null || pending,
    setLauncher(on: boolean) {
      launcherOn = on;
      syncLauncher();
    },
    /** A hint is being fetched and nothing is on screen yet. */
    isPending: () => pending,
    /** Time on this problem on the side button, filling up until Clippy asks. Null hides it. */
    setTimer(t: { spentMs: number; askAtMs: number; exact: boolean } | null) {
      launcher.classList.toggle('timed', t !== null);
      const label = t ? timerLabel(t) : 'Ask Clippy';
      if (launcher.title !== label) {
        launcher.title = label;
        launcher.setAttribute('aria-label', label);
      }
      const minutes = t ? `${Math.floor(t.spentMs / 60_000)}m` : '';
      if (timeText.textContent !== minutes) timeText.textContent = minutes;
      const p = t && t.askAtMs > 0 ? Math.min(1, t.spentMs / t.askAtMs).toFixed(3) : '0';
      if (fill.style.getPropertyValue('--p') !== p) fill.style.setProperty('--p', p);
    },
    /** for tests */
    current: () => current,
  };
}
