import { blockedReason } from '../core/prefs';
import { CUSTOM_MINUTES, type PracticeStyle } from '../core/leetcode';
import type {
  AskNowResult,
  ChatTurn,
  FeedbackAction,
  HintLevel,
  HintResponse,
  HintTurnResult,
  ChatTurnResult,
  OpenChatResult,
  LastSent,
  Message,
  Result,
  Sensitivity,
  Status,
  TabState,
} from '../shared/messages';
import { fmtClock } from '../core/extract';
import { ERROR_COPY, FALLBACK_ERROR } from '../shared/errors';
import { type ReplyPart, splitReply } from '../shared/reply';
import { MAX_CHAT_TEXT_CHARS, MAX_CHAT_TURNS } from '../shared/messages';
import { isBuiltInSite } from '../shared/sites';
import { contextView } from '../ui/context-view';
import { el } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { mascot } from '../ui/mascot';

// The popup, as a mountable component. All Chrome access goes through PopupApi so
// the UI can be tested in jsdom with a fake.

export type PopupApi = {
  send: (m: Message) => Promise<Result>;
  activeTab: () => Promise<{ id?: number; url?: string }>;
  tabState: (tabId: number) => Promise<TabState | null>;
  askNow: (tabId: number) => Promise<AskNowResult>;
  /** Open the chat card in that tab (coding pages only). */
  openChat: (tabId: number) => Promise<OpenChatResult>;
  /** One message of the side panel's own chat; the page re-reads the code and asks the helper. */
  chat?: (tabId: number, messages: ChatTurn[]) => Promise<ChatTurnResult>;
  /** One hint for the side panel's own hint view: the page re-reads itself and asks the helper. */
  hint?: (tabId: number, level: HintLevel, previous: string[]) => Promise<HintTurnResult>;
  /** "Got it", "Not helpful" and the like, passed on to the page. */
  hintFeedback?: (tabId: number, action: FeedbackAction) => Promise<void>;
  reloadTab: (tabId: number) => Promise<void>;
  /** Open the mistake notes page in a tab. */
  openNotes?: () => void;
  /** Add Clippy to a tab that has none yet. False if Chrome refused. */
  startTab: (tabId: number) => Promise<boolean>;
  now: () => number;
  version: string;
  /** 'side' = the Chrome side panel: it stays open and follows the active tab. */
  layout?: 'popup' | 'side';
};

/** One home screen. Everything else is one tap behind the gear, with a way back. */
type View = 'home' | 'settings' | 'sent' | 'chat' | 'hint';
const BACK = { settings: 'home', sent: 'settings', chat: 'home', hint: 'home' } as const;
const VIEW_TITLE = {
  settings: 'Settings',
  sent: 'What was sent',
  chat: 'Chat with Clippy',
  hint: 'Hint',
} as const;
const NEXT_LEVEL = { 1: 'Show the approach', 2: 'Walk me through it' } as const;
type SiteKind = 'unsupported' | 'builtin' | 'other';
type Load<T> =
  { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; value: T };
type ProxyCheck =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'done'; reachable: boolean; configured: boolean; url: string };

const SENSITIVITY = ['Less often', 'Balanced', 'More often'] as const;
const LEVEL_LABEL = { 1: 'Nudge', 2: 'Approach', 3: 'Walkthrough' } as const;
const DIFFICULTY_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;
const PRACTICE: Array<[PracticeStyle, string, string]> = [
  [
    'practice',
    'Practice',
    'Learning a pattern: 20 / 35 / 50 min for Easy / Medium / Hard before Clippy steps in.',
  ],
  [
    'interview',
    'Interview',
    'Timed like a real interview: 15 / 25 / 40 min, with shorter, Socratic hints.',
  ],
  [
    'custom',
    'Custom',
    'Clippy asks if you want help after this many minutes on any problem, whatever its difficulty. It asks sooner only if runs keep failing or the code is clearly broken.',
  ],
];
const DISPLAY: Array<['popup' | 'side', string]> = [
  ['popup', 'Popup'],
  ['side', 'Side panel'],
];
const PAGE_LABEL = {
  coding: 'Coding problem',
  article: 'Article',
  video: 'Video',
  generic: 'Web page',
} as const;
/** Why "Ask Clippy" did not run, in words the user can act on. */
const ASK_NOTE = {
  off: 'Clippy is paused. Turn it on first.',
  snoozed: 'Clippy is snoozed.',
  suppressed: 'Clippy is off for this site.',
  busy: 'Clippy is already showing a hint on this page.',
  no_page: 'Reload this page, then try again.',
} as const;

export function mountPopup(container: HTMLElement, api: PopupApi) {
  let status: Load<Status> = { state: 'loading' };
  let tab: TabState | null = null;
  let tabId: number | undefined;
  let url: string | undefined;
  let host: string | undefined;
  let kind: SiteKind = 'unsupported';
  let current: View = 'home';
  let renderedView: View | null = null;
  let sent: Load<LastSent | null> = { state: 'loading' };
  let proxy: ProxyCheck = { state: 'idle' };
  let notice: string | null = null;
  let asking = false;
  let askNote: string | null = null;
  let advancedOpen = false;
  // The side panel's chat. Memory only: gone when the panel closes or the tab changes.
  let chatTurns: ChatTurn[] = [];
  const chatCode = new WeakMap<ChatTurn, string>();
  let chatBusy = false;
  let chatError: string | null = null;
  let chatDraft = '';
  let chatSession = 0;
  // The side panel's hint, the same way. Memory only, and gone when the tab changes.
  let hintLevel: HintLevel = 1;
  let hintShown: HintResponse | null = null;
  let hintBusy = false;
  let hintError: string | null = null;
  let hintGiven: string[] = [];
  let hintSession = 0;
  let starting: 'no' | 'trying' | 'failed' = 'no';

  const time = (ms: number) =>
    new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  // A popup gets out of the way once it has asked; a side panel stays open.
  const closeIfPopup = () => {
    if (api.layout !== 'side') window.close();
  };

  // ---------- actions ----------
  async function act(m: Message) {
    const r = await api.send(m);
    if (r.ok && r.status) status = { state: 'ready', value: r.status };
    else if (!r.ok) notice = `Couldn't save that change (${r.error}).`;
    render();
    return r;
  }

  async function setSite(on: boolean) {
    if (status.state !== 'ready' || !host) return;
    notice = null;
    await act({ type: 'setSuppressed', host, suppressed: !on });
  }

  async function setAuto(h: string, on: boolean) {
    notice = null;
    await act({ type: 'setAutoHints', host: h, allowed: on });
  }

  async function loadSent() {
    sent = { state: 'loading' };
    render();
    const r = await api.send({ type: 'getLastSent' });
    sent = r.ok
      ? { state: 'ready', value: r.lastSent ?? null }
      : { state: 'error', message: r.error };
    render();
  }

  async function clearSent() {
    const r = await api.send({ type: 'clearData' });
    sent = r.ok ? { state: 'ready', value: null } : { state: 'error', message: r.error };
    notice = r.ok ? 'Cleared.' : null;
    render();
  }

  async function checkProxy() {
    proxy = { state: 'checking' };
    render();
    const r = await api.send({ type: 'checkProxy' });
    proxy =
      r.ok && r.proxy
        ? { state: 'done', ...r.proxy }
        : { state: 'done', reachable: false, configured: false, url: '' };
    render();
  }

  // ---------- ask on demand ----------
  async function openChat() {
    if (tabId === undefined || asking) return;
    // In the side panel the chat lives right here. A site that is not turned on yet still
    // gets the page's one-time card first, so the user sees exactly what would be sent.
    if (api.layout === 'side' && api.chat && status.state === 'ready' && status.value.autoHints) {
      go('chat');
      return;
    }
    asking = true;
    askNote = null;
    render();
    const r = await api.openChat(tabId);
    asking = false;
    askNote = r.ok ? null : ASK_NOTE[r.reason];
    render();
    if (r.ok) closeIfPopup(); // the chat is on the page, so get out of the way
  }

  async function askClippy() {
    if (tabId === undefined || asking) return;
    // In the side panel the hint appears right here. A site that is not turned on yet still
    // gets the page's one-time card first, so the user sees exactly what would be sent.
    if (api.layout === 'side' && api.hint && status.state === 'ready' && status.value.autoHints) {
      hintGiven = [];
      hintShown = null;
      go('hint');
      void getHint(1);
      return;
    }
    asking = true;
    askNote = null;
    render();
    const r = await api.askNow(tabId);
    asking = false;
    askNote = r.ok ? null : ASK_NOTE[r.reason];
    render();
    if (r.ok) closeIfPopup(); // the hint is on the page, so get out of the way
  }

  // ---------- hint (side panel) ----------
  async function getHint(level: HintLevel) {
    if (tabId === undefined || !api.hint || hintBusy) return;
    const session = hintSession;
    hintLevel = level;
    hintBusy = true;
    hintError = null;
    render();
    const res = await api.hint(tabId, level, hintGiven);
    if (session !== hintSession) return; // the tab changed meanwhile
    hintBusy = false;
    if (res.ok) {
      hintShown = res.hint;
      hintGiven = [...hintGiven, res.hint.hint].slice(-2);
    } else {
      hintError = res.error;
    }
    render();
  }

  /** Tell the page how the hint went (it adjusts how often Clippy speaks up), then leave the hint. */
  function rate(action: FeedbackAction, leave: boolean) {
    if (tabId !== undefined) void api.hintFeedback?.(tabId, action);
    if (leave) go('home');
  }

  function hintView(): Node {
    const copy = hintError ? (ERROR_COPY[hintError] ?? FALLBACK_ERROR) : null;
    if (hintBusy)
      return panel('hint', [
        el('p', { class: 'hint', text: `Getting the ${LEVEL_LABEL[hintLevel].toLowerCase()}…` }),
        skeleton(),
      ]);
    if (copy)
      return panel('hint', [
        el('div', { class: 'banner error', attrs: { role: 'alert' } }, [
          el('p', { text: copy.title }),
          el('p', { text: copy.body }),
        ]),
        copy.retry ? btn('Try again', () => void getHint(hintLevel), 'btn primary', 'retry') : null,
      ]);
    if (!hintShown) return panel('hint', [skeleton()]);
    // Two things to try are enough for a nudge; later levels are asked for, so show them all.
    const steps = (hintLevel === 1 ? hintShown.steps.slice(0, 2) : hintShown.steps).map((t) =>
      el('li', { text: t }),
    );
    const next = hintLevel < 3 ? ((hintLevel + 1) as 2 | 3) : null;
    return panel('hint', [
      el('p', { class: 'who', text: `${LEVEL_LABEL[hintLevel]} · AI hint` }),
      el('p', { class: 'hint-text', text: hintShown.hint, attrs: { 'data-testid': 'hint' } }),
      el('div', { class: 'block' }, [
        el('p', { class: 'who', text: 'Try this' }),
        el('ol', { class: 'steps' }, steps),
      ]),
      hintShown.code ? codeBlock(hintShown.code, 'Suggested code') : null,
      el('div', { class: 'block' }, [
        next
          ? btn(
              NEXT_LEVEL[hintLevel as 1 | 2],
              () => {
                rate('biggerHint', false);
                void getHint(next);
              },
              'btn primary',
              'next-hint',
            )
          : null,
        btn('Got it', () => rate('helpful', true), next ? 'btn' : 'btn primary', 'got-it'),
        btn('Chat with Clippy', () => go('chat'), 'btn quiet', 'chat'),
        btn('Not helpful', () => rate('notHelpful', true), 'btn quiet', 'not-helpful'),
      ]),
    ]);
  }

  // ---------- chat (side panel) ----------
  /** The last turns that fit a request, starting with the user's (a conversation can't open with a reply). */
  function sendableTurns(): ChatTurn[] {
    const recent = chatTurns
      .slice(-MAX_CHAT_TURNS)
      .map((t) => ({ role: t.role, text: t.text.slice(0, MAX_CHAT_TEXT_CHARS) }));
    while (recent[0]?.role === 'assistant') recent.shift();
    return recent;
  }

  async function sendChat() {
    const text = chatDraft.trim();
    if (!text || chatBusy || tabId === undefined || !api.chat) return;
    const session = chatSession;
    const turn: ChatTurn = { role: 'user', text };
    chatTurns.push(turn);
    chatDraft = '';
    chatError = null;
    chatBusy = true;
    render();
    const res = await api.chat(tabId, sendableTurns());
    if (session !== chatSession) return; // the tab changed meanwhile
    chatBusy = false;
    if (res.ok) {
      const answer: ChatTurn = { role: 'assistant', text: res.reply };
      if (res.code) chatCode.set(answer, res.code);
      chatTurns.push(answer);
    } else {
      // Take the message back so it can be sent again, and say what went wrong.
      chatTurns.pop();
      chatDraft = text;
      chatError = res.error;
    }
    render();
  }

  async function copyCode(code: string, note: HTMLElement) {
    try {
      await navigator.clipboard.writeText(code);
      note.textContent = 'Copied';
    } catch {
      note.textContent = 'Select the code and press Ctrl+C (⌘C on Mac)';
    }
  }

  function codeBlock(code: string, label: string) {
    const note = el('span', { class: 'hint', attrs: { role: 'status' } });
    return el('div', { class: 'code-block', attrs: { 'data-testid': 'code' } }, [
      el('p', { class: 'who', text: label }),
      el('pre', { attrs: { tabindex: '0', 'aria-label': label } }, [el('code', { text: code })]),
      el('div', { class: 'row' }, [
        btn('Copy', () => void copyCode(code, note), 'btn small', 'copy-code'),
        note,
      ]),
    ]);
  }

  function chatMessage(turn: ChatTurn) {
    const code = chatCode.get(turn);
    // Clippy's reply may hold one block of pseudocode: show it as a block, not as prose.
    const parts: ReplyPart[] =
      turn.role === 'assistant' ? splitReply(turn.text) : [{ kind: 'text', text: turn.text }];
    return el('div', { class: `msg ${turn.role}` }, [
      el('p', { class: 'who', text: turn.role === 'user' ? 'You' : 'Clippy' }),
      ...parts.map((p) =>
        p.kind === 'pseudocode'
          ? codeBlock(p.text, 'Pseudocode')
          : el('p', { class: 'bubble', text: p.text }),
      ),
      code ? codeBlock(code, 'Suggested code') : null,
    ]);
  }

  /** The conversation (scrolls) and the box to type in (pinned underneath). */
  function chatView(): Node[] {
    const copy = chatError ? (ERROR_COPY[chatError] ?? FALLBACK_ERROR) : null;
    const msgs = el(
      'div',
      {
        class: 'msgs',
        attrs: { role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' },
      },
      [
        chatTurns.length
          ? null
          : el('p', {
              class: 'hint',
              text: 'Ask me anything about this problem. I can see your current code, so I can point at lines.',
            }),
        ...chatTurns.map(chatMessage),
        chatBusy
          ? el('div', { class: 'msg assistant', attrs: { 'aria-busy': 'true' } }, [
              el('p', { class: 'who', text: 'Clippy' }),
              el('p', { class: 'bubble', text: 'Looking at your code…' }),
            ])
          : null,
        copy
          ? el('div', { class: 'banner error', attrs: { role: 'alert' } }, [
              el('p', { text: copy.title }),
              el('p', { text: copy.body }),
            ])
          : null,
      ],
    );
    const input = el('textarea', {
      attrs: {
        rows: '2',
        maxlength: String(MAX_CHAT_TEXT_CHARS),
        placeholder: 'Ask about your code, e.g. "what is wrong with my loop?"',
        'aria-label': 'Message to Clippy',
        'data-focus': 'chat-input',
      },
    });
    input.value = chatDraft;
    input.addEventListener('input', () => (chatDraft = input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void sendChat();
      }
    });
    const send = btn(chatBusy ? 'Thinking…' : 'Send', () => void sendChat(), 'btn primary', 'send');
    send.disabled = chatBusy;
    return [
      panel('chat', [msgs]),
      el('div', { class: 'composer' }, [input, el('div', { class: 'row end' }, [send])]),
    ];
  }

  // ---------- small builders ----------
  const btn = (text: string, onClick: () => void, cls = 'btn', id?: string) => {
    return el('button', {
      class: cls,
      text,
      attrs: { type: 'button', ...(id ? { 'data-focus': id } : {}) },
      on: { click: onClick },
    });
  };

  function toggle(opts: {
    id: string;
    label: string;
    checked: boolean;
    disabled?: boolean;
    onChange: (v: boolean) => void;
  }) {
    const input = el('input', {
      attrs: {
        type: 'checkbox',
        role: 'switch',
        'aria-label': opts.label,
        'data-focus': opts.id,
        id: opts.id,
      },
    });
    input.checked = opts.checked;
    input.disabled = !!opts.disabled;
    input.addEventListener('change', () => opts.onChange(input.checked));
    return el('label', { class: 'switch' }, [
      input,
      el('span', { class: 'track' }, [el('span', { class: 'thumb' })]),
    ]);
  }

  const skeleton = () =>
    el('div', { class: 'block', attrs: { 'aria-busy': 'true', 'aria-label': 'Loading' } }, [
      el('div', { class: 'skeleton' }),
      el('div', { class: 'skeleton' }),
    ]);

  const iconBtn = (name: IconName, label: string, id: string, onClick: () => void) =>
    el(
      'button',
      {
        class: 'icon-btn',
        attrs: { type: 'button', 'aria-label': label, title: label, 'data-focus': id },
        on: { click: onClick },
      },
      [icon(name, 18)],
    );

  // ---------- header ----------
  function header(s: Status | null) {
    if (current !== 'home') {
      const view = current;
      return el('header', {}, [
        iconBtn('back', 'Back', 'back', () => go(BACK[view])),
        el('h1', { text: VIEW_TITLE[view] }),
      ]);
    }
    return el('header', {}, [
      el('h1', { text: 'Clippy' }),
      el('span', { class: 'grow' }),
      iconBtn('gear', 'Settings', 'settings', () => go('settings')),
      toggle({
        id: 'main-toggle',
        label: 'Clippy on or off',
        checked: s?.enabled ?? false,
        disabled: !s,
        onChange: (v) => void act({ type: 'setEnabled', enabled: v }),
      }),
    ]);
  }

  function go(to: View) {
    const from = current;
    current = to;
    notice = null;
    if (to === 'sent') void loadSent();
    render();
    // Land on the way back, or on what was pressed to get here.
    const id =
      to === 'chat'
        ? 'chat-input'
        : to === 'home'
          ? from === 'chat'
            ? 'chat'
            : 'settings'
          : to === 'settings' && from === 'sent'
            ? 'sent'
            : 'back';
    container.querySelector<HTMLElement>(`[data-focus="${id}"]`)?.focus();
  }

  const panel = (key: View, children: Array<Node | null>) =>
    el('section', { class: 'panel', attrs: { id: `panel-${key}` } }, children);

  const item = (title: string, control: Node, sub?: string) =>
    el('div', { class: 'item' }, [
      el('div', { class: 'item-text' }, [
        el('p', { class: 'title', text: title }),
        sub ? el('p', { class: 'host', text: sub }) : null,
      ]),
      control,
    ]);

  // ---------- Home ----------
  type Hero = { title: string; sub?: string; action?: Node | null; asleep?: boolean };

  /** What to say, and the one thing to do about it. */
  function hero(s: Status, site: string): Hero {
    const reason = blockedReason(s, api.now());
    const main = (text: string, id: string, onClick: () => void) =>
      btn(text, onClick, 'btn primary', id);
    if (!s.enabled)
      return {
        title: 'Clippy is off',
        asleep: true,
        action: main('Turn on', 'turn-on', () => void act({ type: 'setEnabled', enabled: true })),
      };
    if (kind === 'unsupported') return { title: "Clippy can't run on this page", asleep: true };
    if (kind === 'other') {
      if (/(^|\.)youtube\.com$/.test(host ?? ''))
        return { title: 'Open a video to start', sub: 'Clippy helps when you keep rewinding.' };
      if (/(^|\.)leetcode\.com$/.test(host ?? ''))
        return { title: 'Open a problem to start', sub: 'Clippy helps when you get stuck.' };
      return {
        title: 'Clippy helps when you get stuck',
        sub: 'It works on LeetCode problems and YouTube videos.',
        action: el('a', {
          class: 'btn primary',
          text: 'Open LeetCode',
          attrs: {
            href: 'https://leetcode.com/problemset/',
            target: '_blank',
            rel: 'noreferrer',
            'data-focus': 'open',
          },
        }),
      };
    }
    if (reason === 'snoozed')
      return {
        title: `Asleep until ${time(s.snoozedUntil ?? api.now())}`,
        asleep: true,
        action: main('Wake up', 'wake', () => void act({ type: 'setSnooze', on: false })),
      };
    if (reason === 'suppressed')
      return {
        title: `Off for ${site}`,
        asleep: true,
        action: main('Turn on here', 'turn-on-here', () => void setSite(true)),
      };
    if (!tab && starting === 'trying') return { title: 'Starting Clippy on this page…' };
    if (!tab)
      return {
        title: 'Reload to start',
        sub: 'This page was open before Clippy.',
        action:
          tabId === undefined
            ? null
            : main('Reload page', 'reload', () => void api.reloadTab(tabId!).then(closeIfPopup)),
      };
    const ask = main(asking ? 'One moment…' : 'Get a hint', 'ask', () => void askClippy());
    ask.disabled = asking;
    if (tab.problem?.solved) return { title: 'Solved. Nice work!', action: ask };
    return tab.evidence.length
      ? { title: 'Want a hint?', sub: tab.evidence.slice(0, 2).join(', '), action: ask }
      : { title: "I'm here if you get stuck", action: ask };
  }

  function chatButton() {
    const b = btn('Chat with Clippy', () => void openChat(), 'btn wide', 'chat');
    b.disabled = asking;
    return b;
  }

  function home(s: Status) {
    const reason = blockedReason(s, api.now());
    const site = host?.replace(/^www\./, '') ?? 'this site';
    const h = hero(s, site);
    return panel('home', [
      el('div', { class: h.asleep ? 'hero asleep' : 'hero' }, [
        el('span', { class: 'face' }, [mascot(36)]),
        el('p', { class: 'big', text: h.title, attrs: { 'data-testid': 'tab-status' } }),
        h.sub ? el('p', { class: 'hint', text: h.sub }) : null,
        h.action ?? null,
        // Chat is for coding problems only, and only where Clippy can run.
        !reason && tab?.pageType === 'coding' && !tab.problem?.solved ? chatButton() : null,
        askNote ? el('p', { class: 'hint', text: askNote, attrs: { role: 'status' } }) : null,
      ]),
      !reason && tab?.problem ? problemCard(tab.problem) : null,
      !reason && tab?.video ? videoCard(tab.video) : null,
      // Only where Clippy can run, and only while it is on: no dead switches.
      kind === 'builtin' && !reason
        ? el('div', { class: 'quick' }, [
            btn('Snooze 30 min', () => void act({ type: 'setSnooze', on: true }), 'link', 'snooze'),
            btn(`Turn off for ${site}`, () => void setSite(false), 'link', 'site-off'),
          ])
        : null,
    ]);
  }

  function problemCard(p: NonNullable<TabState['problem']>) {
    const mins = Math.floor(p.activeMs / 60_000);
    const budget = Math.round(p.budgetMs / 60_000);
    const ratio = p.budgetMs ? p.activeMs / p.budgetMs : 0;
    const fill = el('div', { class: ratio >= 1 ? 'fill hot' : 'fill' });
    fill.style.width = `${Math.min(100, ratio * 100)}%`;
    const name = p.slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
    return el('div', { class: 'problem', attrs: { 'data-testid': 'problem' } }, [
      el('div', { class: 'row' }, [
        el('p', { class: 'title problem-name', text: name }),
        p.difficulty
          ? el('span', { class: 'difficulty', text: DIFFICULTY_LABEL[p.difficulty] })
          : null,
      ]),
      p.solved
        ? el('p', { class: 'solved' }, [
            icon('check', 16),
            el('span', { text: `Solved in ${mins} min` }),
          ])
        : el('div', { class: 'block' }, [
            el(
              'div',
              {
                class: 'bar',
                attrs: {
                  role: 'progressbar',
                  'aria-label': 'Time on this problem',
                  'aria-valuemin': '0',
                  'aria-valuemax': String(budget),
                  'aria-valuenow': String(mins),
                },
              },
              [fill],
            ),
            el('div', { class: 'row' }, [
              el('span', { class: 'nums', text: `${mins} / ${budget} min` }),
              el('span', {
                class: 'nums',
                text: `${p.failedRuns} failed run${p.failedRuns === 1 ? '' : 's'}`,
              }),
            ]),
          ]),
    ]);
  }

  function videoCard(v: NonNullable<TabState['video']>) {
    return el('div', { class: 'problem', attrs: { 'data-testid': 'video' } }, [
      el('p', { class: 'title problem-name', text: v.title || 'YouTube video' }),
      el('p', {
        class: 'hint',
        text: v.segment
          ? `Rewound to ${fmtClock(v.segment.start)}–${fmtClock(v.segment.end)} ${v.rewinds}×`
          : 'Turn on captions (CC) for better hints.',
      }),
    ]);
  }

  // ---------- What was sent ----------
  function sentPanel() {
    if (sent.state === 'loading') return panel('sent', [skeleton()]);
    if (sent.state === 'error')
      return panel('sent', [
        el('div', {
          class: 'banner error',
          attrs: { role: 'alert' },
          text: "Couldn't load the last request.",
        }),
        el('div', { class: 'actions' }, [btn('Try again', () => void loadSent(), 'btn', 'retry')]),
      ]);
    const v = sent.value;
    if (!v)
      return panel('sent', [
        el('div', { class: 'empty', attrs: { 'data-testid': 'sent-empty' } }, [
          el('p', { class: 'big', text: 'Nothing has been sent' }),
          el('p', {
            class: 'hint',
            text: 'When Clippy sends something, you will see exactly what it was here.',
          }),
        ]),
        notice ? el('p', { class: 'hint center', text: notice, attrs: { role: 'status' } }) : null,
      ]);

    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(v.body) as typeof parsed;
    } catch {
      /* shown raw below */
    }
    const str = (k: string) => (typeof parsed[k] === 'string' ? (parsed[k] as string) : undefined);
    const shown = {
      contextText: str('contextText') ?? v.body,
      code: str('code'),
      language: str('language'),
      runResult: str('runResult'),
      allowCode: parsed.allowCode === true,
      chat: Array.isArray(parsed.messages)
        ? (parsed.messages as unknown[]).flatMap((m) => {
            const t = m as { role?: unknown; text?: unknown };
            return typeof t.role === 'string' && typeof t.text === 'string'
              ? [{ role: t.role, text: t.text }]
              : [];
          })
        : undefined,
    };
    return panel('sent', [
      el('div', { class: 'status' }, [
        el('p', {
          class: 'hint',
          text: `${time(v.at)} · ${v.host} · ${PAGE_LABEL[v.pageType]} · ${v.kind === 'chat' ? 'Chat' : LEVEL_LABEL[v.level ?? 1]}`,
        }),
      ]),
      contextView(shown, { testId: 'sent-text' }),
      el('details', {}, [
        el('summary', { text: 'Full request (exact bytes)' }),
        el('pre', { class: 'raw', text: v.body, attrs: { tabindex: '0' } }),
      ]),
      el('p', {
        class: 'hint',
        text: 'Kept only until you close the browser. The hint service keeps no copy.',
      }),
      el('div', { class: 'actions' }, [
        btn('Clear data', () => void clearSent(), 'btn danger', 'clear'),
      ]),
    ]);
  }

  // ---------- Settings ----------
  function settings(s: Status) {
    const seg = el(
      'div',
      { class: 'segmented', attrs: { role: 'radiogroup', 'aria-labelledby': 'sens-label' } },
      SENSITIVITY.map((label, i) => {
        const input = el('input', {
          attrs: {
            type: 'radio',
            name: 'sensitivity',
            id: `sens-${i}`,
            value: String(i),
            'data-focus': `sens-${i}`,
          },
        });
        input.checked = s.sensitivity === i;
        input.addEventListener(
          'change',
          () => void act({ type: 'setSensitivity', level: i as Sensitivity }),
        );
        return el('label', { attrs: { for: `sens-${i}` } }, [input, el('span', { text: label })]);
      }),
    );

    const learned = (Object.entries(s.scale) as Array<[keyof typeof PAGE_LABEL, number]>).filter(
      ([, v]) => v !== 1,
    );
    const section = (title: string | null, children: Array<Node | null>, titleId?: string) =>
      el('div', { class: 'block' }, [
        title ? el('h2', { text: title, attrs: titleId ? { id: titleId } : {} }) : null,
        ...children,
      ]);
    const hostList = (hosts: string[], label: string, id: string, off: (h: string) => void) =>
      el(
        'ul',
        { class: 'sites' },
        hosts.map((h) =>
          el('li', {}, [
            el('span', { class: 'site-name', text: h }),
            btn(label, () => off(h), 'btn small', `${id}-${h}`),
          ]),
        ),
      );

    const practice = el(
      'div',
      {
        class: 'segmented',
        attrs: { role: 'radiogroup', 'aria-labelledby': 'practice-label' },
      },
      PRACTICE.map(([value, label]) => {
        const input = el('input', {
          attrs: {
            type: 'radio',
            name: 'practice',
            id: `practice-${value}`,
            value,
            'data-focus': `practice-${value}`,
          },
        });
        input.checked = s.practiceMode === value;
        input.addEventListener('change', () => void act({ type: 'setPracticeMode', mode: value }));
        return el('label', { attrs: { for: `practice-${value}` } }, [
          input,
          el('span', { text: label }),
        ]);
      }),
    );

    const radios = <T extends string | number | null>(
      name: string,
      labelId: string,
      options: Array<[T, string]>,
      selected: T,
      onPick: (v: T) => void,
      cls: string,
    ) =>
      el(
        'div',
        { class: `segmented ${cls}`, attrs: { role: 'radiogroup', 'aria-labelledby': labelId } },
        options.map(([value, label]) => {
          const id = `${name}-${value}`;
          const input = el('input', {
            attrs: { type: 'radio', name, id, value: String(value), 'data-focus': id },
          });
          input.checked = selected === value;
          input.addEventListener('change', () => onPick(value));
          return el('label', { attrs: { for: id } }, [input, el('span', { text: label })]);
        }),
      );
    const display = radios(
      'display',
      'display-label',
      DISPLAY,
      s.display,
      (d) => void act({ type: 'setDisplay', display: d }),
      'two',
    );
    const minutes = el('input', {
      attrs: {
        type: 'number',
        id: 'custom-minutes',
        min: String(CUSTOM_MINUTES.min),
        max: String(CUSTOM_MINUTES.max),
        step: '5',
        inputmode: 'numeric',
        value: String(s.customMinutes),
        'data-focus': 'custom-minutes',
      },
    });
    minutes.addEventListener('change', () => {
      const n = Math.round(Number(minutes.value));
      if (!Number.isFinite(n) || minutes.value.trim() === '') {
        minutes.value = String(s.customMinutes);
        return;
      }
      const clamped = Math.min(CUSTOM_MINUTES.max, Math.max(CUSTOM_MINUTES.min, n));
      minutes.value = String(clamped);
      void act({ type: 'setCustomMinutes', minutes: clamped });
    });
    const custom =
      s.practiceMode === 'custom'
        ? el('div', { class: 'minutes' }, [
            el('label', { text: 'Ask after', attrs: { for: 'custom-minutes' } }),
            minutes,
            el('span', { text: 'min' }),
          ])
        : null;

    const advanced = el('details', { class: 'advanced' }, [
      el('summary', { text: 'Advanced', attrs: { 'data-focus': 'advanced' } }),
      el('div', { class: 'stack' }, [
        el('div', { class: 'item flat' }, [
          el('div', { class: 'item-text' }, [
            el('p', { class: 'title', text: 'Hint service' }),
            el('p', {
              class: 'host',
              text: describeProxy(proxy),
              attrs: { role: 'status', 'data-testid': 'proxy-status' },
            }),
          ]),
          btn(
            proxy.state === 'checking' ? 'Checking…' : 'Test',
            () => void checkProxy(),
            'btn small',
            'proxy',
          ),
        ]),
        el('div', { class: 'item flat' }, [
          el('div', { class: 'item-text' }, [
            el('label', { class: 'title', text: 'Detection overlay', attrs: { for: 'debug' } }),
            el('p', { class: 'host', text: 'Show the live score on pages.' }),
          ]),
          toggle({
            id: 'debug',
            label: 'Detection overlay',
            checked: s.debug,
            onChange: (v) => void act({ type: 'setDebug', enabled: v }),
          }),
        ]),
        el('p', { class: 'host', text: `Version ${api.version}` }),
      ]),
    ]);
    // Re-renders replace the element, so remember whether it was open.
    advanced.open = advancedOpen;
    advanced.addEventListener('toggle', () => {
      if (advanced.isConnected) advancedOpen = advanced.open;
    });

    const leetcode = [
      section(
        'LeetCode practice style',
        [
          practice,
          custom,
          el('p', { class: 'hint', text: PRACTICE.find(([v]) => v === s.practiceMode)?.[2] ?? '' }),
        ],
        'practice-label',
      ),
      section(null, [
        el('div', { class: 'item flat' }, [
          el('div', { class: 'item-text' }, [
            el('label', {
              class: 'title',
              text: 'Show time on the side button',
              attrs: { for: 'show-timer' },
            }),
          ]),
          toggle({
            id: 'show-timer',
            label: 'Show time on the side button',
            checked: s.showTimer,
            onChange: (v) => void act({ type: 'setShowTimer', on: v }),
          }),
        ]),
        el('p', {
          class: 'hint',
          text: 'Minutes spent, and a bar that fills up until Clippy asks. Hover it for details.',
        }),
      ]),
      section(null, [
        el('div', { class: 'item flat' }, [
          el('div', { class: 'item-text' }, [
            el('label', {
              class: 'title',
              text: 'Let Clippy write the solution',
              attrs: { for: 'allow-code' },
            }),
          ]),
          toggle({
            id: 'allow-code',
            label: 'Let Clippy write the solution',
            checked: s.allowCode,
            onChange: (v) => void act({ type: 'setAllowCode', allowed: v }),
          }),
        ]),
        el('p', {
          class: 'hint',
          text: s.allowCode
            ? 'Level 3 hints and chat replies you ask for include the full code; levels 1 and 2 stay hints. Your code is still redacted before it is sent.'
            : 'Skips the learning step. When off, hints never include the solution.',
        }),
      ]),
    ];
    // LeetCode-only settings would just confuse someone on YouTube.
    const onYouTube = /(^|\.)youtube\.com$/.test(host ?? '');

    // The site in this tab has its own switch.
    const others = s.autoHosts.filter((h) => kind !== 'builtin' || h !== host);

    return panel('settings', [
      section(
        'How often Clippy offers help',
        [
          seg,
          learned.length
            ? el('p', {
                class: 'hint',
                text: `Adjusted from your answers: ${learned.map(([k, v]) => `${PAGE_LABEL[k]} ${v > 1 ? 'less' : 'more'} often`).join(', ')}.`,
              })
            : null,
          learned.length
            ? el('div', { class: 'actions' }, [
                btn(
                  'Reset learning',
                  () => void act({ type: 'resetLearning' }),
                  'btn small',
                  'reset',
                ),
              ])
            : null,
        ],
        'sens-label',
      ),
      section(
        'Open Clippy as',
        [
          display,
          el('p', {
            class: 'hint',
            text: 'Takes effect the next time you click the toolbar icon.',
          }),
        ],
        'display-label',
      ),
      ...(onYouTube ? [] : leetcode),
      section(
        'Mistake notes',
        [
          item(
            'Keep mistake notes',
            toggle({
              id: 'notes-toggle',
              label: 'Keep mistake notes',
              checked: s.notes,
              onChange: (v) => void act({ type: 'setNotes', on: v }),
            }),
            'Each LeetCode hint becomes a revision note, kept on this computer only.',
          ),
          api.openNotes
            ? el(
                'button',
                {
                  class: 'nav',
                  attrs: { type: 'button', 'data-focus': 'notes' },
                  on: { click: () => api.openNotes?.() },
                },
                [el('span', { text: 'Open notes' }), icon('chevron', 16)],
              )
            : null,
        ],
        'notes-label',
      ),
      kind === 'builtin' && host
        ? section(null, [
            item(
              `AI hints on ${host.replace(/^www\./, '')}`,
              toggle({
                id: 'auto-toggle',
                label: `AI hints on ${host.replace(/^www\./, '')}`,
                checked: s.autoHints,
                disabled: s.suppressed,
                onChange: (v) => void (host && setAuto(host, v)),
              }),
              s.autoHints
                ? 'On. Clippy still asks before each hint.'
                : 'Off. Nothing from this site is sent.',
            ),
          ])
        : null,
      others.length
        ? section('AI hints on other sites', [
            hostList(others, 'Turn off', 'auto', (h) => void setAuto(h, false)),
          ])
        : null,
      s.blockedHosts.length
        ? section('Blocked sites', [
            hostList(
              s.blockedHosts,
              'Remove',
              'rm',
              (h) => void act({ type: 'setSuppressed', host: h, suppressed: false }),
            ),
          ])
        : null,
      el(
        'button',
        {
          class: 'nav',
          attrs: { type: 'button', 'data-focus': 'sent' },
          on: { click: () => go('sent') },
        },
        [el('span', { text: 'What was sent' }), icon('chevron', 16)],
      ),
      section(null, [advanced]),
    ]);
  }

  // ---------- render ----------
  function render() {
    const focusId = (document.activeElement as HTMLElement | null)?.dataset?.focus;
    const s = status.state === 'ready' ? status.value : null;
    const body: Array<Node | null> = [header(s)];
    if (status.state === 'error') {
      body.push(
        el('div', { class: 'panel' }, [
          el('div', {
            class: 'banner error',
            attrs: { role: 'alert' },
            text: "Clippy's background service isn't responding. Close and reopen this popup.",
          }),
        ]),
      );
    } else if (!s) {
      body.push(el('div', { class: 'panel' }, [skeleton()]));
    } else {
      if (current === 'home') body.push(home(s));
      if (current === 'sent') body.push(sentPanel());
      if (current === 'settings') body.push(settings(s));
      if (current === 'chat') body.push(...chatView());
      if (current === 'hint') body.push(hintView());
      if (notice && current !== 'sent' && current !== 'chat' && current !== 'hint')
        body.push(el('p', { class: 'hint notice', text: notice, attrs: { role: 'status' } }));
    }
    if (current === 'home')
      body.push(
        el('footer', {}, [
          icon('lock', 13),
          el('span', { text: 'Nothing is sent until you say yes' }),
        ]),
      );
    // Re-rendering swaps out the scrolling panel, which would jump back to the top
    // (the 1 s poll re-renders whenever the page state changes). Keep the scroll
    // position while the same view stays open; a different view starts at the top.
    const keepScroll = renderedView === current;
    const scrollTop = keepScroll ? (container.querySelector('.panel')?.scrollTop ?? 0) : 0;
    const pageScroll = keepScroll ? (document.scrollingElement?.scrollTop ?? 0) : 0;
    container.replaceChildren(el('div', { class: 'app' }, body));
    renderedView = current;
    if (scrollTop > 0) {
      const panel = container.querySelector('.panel');
      if (panel) panel.scrollTop = scrollTop;
    }
    if (current === 'chat') {
      const msgs = container.querySelector('.panel');
      if (msgs) msgs.scrollTop = msgs.scrollHeight;
    }
    if (pageScroll > 0 && document.scrollingElement)
      document.scrollingElement.scrollTop = pageScroll;
    if (focusId)
      container.querySelector<HTMLElement>(`[data-focus="${focusId.replace(/"/g, '')}"]`)?.focus();
  }

  // ---------- boot ----------
  /** Read the active tab: where it is, Clippy's status for its host, and what the page says. */
  async function loadTab() {
    const t = await api.activeTab();
    tabId = t.id;
    url = t.url;
    askNote = null;
    tab = tabId !== undefined ? await api.tabState(tabId) : null;
    // Chrome only shows a tab's address to the popup that was just opened on it. A side panel
    // that stays open does not get it, so the page itself says where it is.
    const where = url ?? tab?.href;
    knownHref = tab?.href;
    host = undefined;
    kind = 'unsupported';
    try {
      const u = where ? new URL(where) : null;
      if (u && (u.protocol === 'http:' || u.protocol === 'https:')) {
        host = u.hostname;
        kind = isBuiltInSite(u.href) ? 'builtin' : 'other';
      }
    } catch {
      /* unsupported */
    }
    const r = await api.send(host ? { type: 'getStatus', host } : { type: 'getStatus' });
    status =
      r.ok && r.status
        ? { state: 'ready', value: r.status }
        : { state: 'error', message: r.ok ? 'no status' : r.error };
    lastTabSig = JSON.stringify(tab);
  }

  /** A different page: the chat was about the other page's code, so start fresh. */
  async function newPage() {
    chatTurns = [];
    chatBusy = false;
    chatError = null;
    chatDraft = '';
    chatSession++;
    hintShown = null;
    hintBusy = false;
    hintError = null;
    hintGiven = [];
    hintSession++;
    if (current === 'chat' || current === 'hint') current = 'home';
    await loadTab();
    render();
  }

  let knownHref: string | undefined;
  let lastTabSig = '';
  async function poll() {
    // A side panel stays open while the user switches tabs, so follow the active one.
    if (api.layout === 'side') {
      const t = await api.activeTab();
      if (t.id !== tabId || t.url !== url) return newPage();
    }
    if (tabId === undefined) return;
    tab = await api.tabState(tabId);
    // The same tab can move to another problem without a reload.
    if (api.layout === 'side' && tab?.href !== knownHref) return newPage();
    const sig = JSON.stringify(tab);
    if (sig !== lastTabSig && current === 'home') {
      lastTabSig = sig;
      render();
    }
  }

  async function init() {
    render();
    await loadTab();
    render();
    if (!tab && kind === 'builtin' && tabId !== undefined) await start(tabId);
  }

  /** The page was open before Clippy: add it now instead of asking for a reload. */
  async function start(id: number) {
    starting = 'trying';
    render();
    if (await api.startTab(id)) {
      for (let i = 0; i < 20 && !tab; i++) {
        await new Promise((r) => setTimeout(r, 150));
        tab = await api.tabState(id);
      }
    }
    starting = tab ? 'no' : 'failed';
    lastTabSig = JSON.stringify(tab);
    render();
  }

  return { init, poll, render };
}

function describeProxy(p: ProxyCheck): string {
  if (p.state === 'idle') return 'Not checked yet.';
  if (p.state === 'checking') return 'Checking…';
  if (!p.url) return 'No hint service configured for this build.';
  if (!p.reachable) return `Can't reach ${p.url}.`;
  if (!p.configured) return 'Connected, but the service has no API key set.';
  return 'Connected.';
}
