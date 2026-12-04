import { blockedReason } from '../core/prefs';
import { CUSTOM_MINUTES, type PracticeStyle } from '../core/leetcode';
import type {
  AskNowResult,
  OpenChatResult,
  LastSent,
  Message,
  Result,
  Sensitivity,
  Status,
  TabState,
} from '../shared/messages';
import { fmtClock } from '../core/extract';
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
  reloadTab: (tabId: number) => Promise<void>;
  /** Add Clippy to a tab that has none yet. False if Chrome refused. */
  startTab: (tabId: number) => Promise<boolean>;
  now: () => number;
  version: string;
};

/** One home screen. Everything else is one tap behind the gear, with a way back. */
type View = 'home' | 'settings' | 'sent';
const BACK = { settings: 'home', sent: 'settings' } as const;
const VIEW_TITLE = { settings: 'Settings', sent: 'What was sent' } as const;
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
  let starting: 'no' | 'trying' | 'failed' = 'no';

  const time = (ms: number) =>
    new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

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
    asking = true;
    askNote = null;
    render();
    const r = await api.openChat(tabId);
    asking = false;
    askNote = r.ok ? null : ASK_NOTE[r.reason];
    render();
    if (r.ok) window.close(); // the chat is on the page, so get out of the way
  }

  async function askClippy() {
    if (tabId === undefined || asking) return;
    asking = true;
    askNote = null;
    render();
    const r = await api.askNow(tabId);
    asking = false;
    askNote = r.ok ? null : ASK_NOTE[r.reason];
    render();
    if (r.ok) window.close(); // the hint is on the page, so get out of the way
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
    const id = to === 'home' ? 'settings' : to === 'settings' && from === 'sent' ? 'sent' : 'back';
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
            : main(
                'Reload page',
                'reload',
                () => void api.reloadTab(tabId!).then(() => window.close()),
              ),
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
      ...(onYouTube ? [] : leetcode),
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
      if (notice && current !== 'sent')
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
    if (pageScroll > 0 && document.scrollingElement)
      document.scrollingElement.scrollTop = pageScroll;
    if (focusId)
      container.querySelector<HTMLElement>(`[data-focus="${focusId.replace(/"/g, '')}"]`)?.focus();
  }

  // ---------- boot ----------
  let lastTabSig = '';
  async function poll() {
    if (tabId === undefined) return;
    tab = await api.tabState(tabId);
    const sig = JSON.stringify(tab);
    if (sig !== lastTabSig && current === 'home') {
      lastTabSig = sig;
      render();
    }
  }

  async function init() {
    render();
    const t = await api.activeTab();
    tabId = t.id;
    url = t.url;
    try {
      const u = url ? new URL(url) : null;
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
    tab = tabId !== undefined ? await api.tabState(tabId) : null;
    lastTabSig = JSON.stringify(tab);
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
