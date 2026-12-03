import { blockedReason } from '../core/prefs';
import type { PracticeMode } from '../core/leetcode';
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
  now: () => number;
  version: string;
};

type Tab = 'home' | 'sent' | 'settings';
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
const PRACTICE: Array<[PracticeMode, string, string]> = [
  [
    'practice',
    'Practice',
    'Learning a pattern: 20 / 35 / 50 min for Easy / Medium / Hard before Clippy steps in.',
  ],
  [
    'interview',
    'Interview pace',
    'Timed like a real interview: 15 / 25 / 40 min, with shorter, Socratic hints.',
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
  snoozed: 'Clippy is snoozed. Resume it below.',
  suppressed: 'Help is off for this site. Turn it back on below.',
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
  let current: Tab = 'home';
  let renderedView: Tab | null = null;
  let sent: Load<LastSent | null> = { state: 'loading' };
  let proxy: ProxyCheck = { state: 'idle' };
  let notice: string | null = null;
  let asking = false;
  let askNote: string | null = null;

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
    askNote = r.ok ? 'Opened. Look at the page for the chat.' : ASK_NOTE[r.reason];
    render();
  }

  async function askClippy() {
    if (tabId === undefined || asking) return;
    asking = true;
    askNote = null;
    render();
    const r = await api.askNow(tabId);
    asking = false;
    askNote = r.ok ? "Asked. Look at the page for Clippy's card." : ASK_NOTE[r.reason];
    render();
  }

  function askCard() {
    const b = btn(
      asking ? 'Asking Clippy…' : 'Ask Clippy for a hint',
      () => void askClippy(),
      'btn primary wide',
      'ask',
      'bulb',
    );
    b.disabled = asking;
    // Chat is for coding problems only.
    const chat =
      tab?.pageType === 'coding'
        ? btn('Chat with Clippy', () => void openChat(), 'btn wide', 'chat', 'chat')
        : null;
    if (chat) chat.disabled = asking;
    return el('div', { class: 'card' }, [
      el('p', {
        class: 'hint',
        text: 'Stuck now? Skip the wait. The hint uses your code and this page.',
      }),
      b,
      chat,
      askNote ? el('p', { class: 'hint', text: askNote, attrs: { role: 'status' } }) : null,
    ]);
  }

  // ---------- small builders ----------
  const btn = (text: string, onClick: () => void, cls = 'btn', id?: string, ic?: IconName) => {
    const b = el('button', {
      class: cls,
      attrs: { type: 'button', ...(id ? { 'data-focus': id } : {}) },
      on: { click: onClick },
    });
    if (ic) b.append(icon(ic, 15));
    b.append(document.createTextNode(text));
    return b;
  };

  function toggle(opts: {
    id: string;
    label: string;
    checked: boolean;
    disabled?: boolean;
    small?: boolean;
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
    return el('label', { class: opts.small ? 'switch small' : 'switch' }, [
      input,
      el('span', { class: 'track' }, [el('span', { class: 'thumb' })]),
    ]);
  }

  const skeleton = () =>
    el('div', { class: 'card', attrs: { 'aria-busy': 'true', 'aria-label': 'Loading' } }, [
      el('div', { class: 'skeleton' }),
      el('div', { class: 'skeleton' }),
    ]);

  // ---------- header ----------
  function header(s: Status | null) {
    const [line, tone] = !s
      ? ['Loading…', '']
      : !s.enabled
        ? ['Paused everywhere', 'warn']
        : s.snoozedUntil
          ? [`Snoozed until ${time(s.snoozedUntil)}`, 'warn']
          : ['On', 'on'];
    return el('header', {}, [
      el('span', { class: 'logo' }, [mascot(24)]),
      el('div', { class: 'brand' }, [
        el('h1', { text: 'Clippy' }),
        el('p', { class: 'pill', attrs: { 'data-tone': tone } }, [
          el('span', { class: 'pill-dot' }),
          el('span', { text: line, attrs: { 'data-testid': 'global-status' } }),
        ]),
      ]),
      toggle({
        id: 'main-toggle',
        label: 'Clippy on or off',
        checked: s?.enabled ?? false,
        disabled: !s,
        onChange: (v) => void act({ type: 'setEnabled', enabled: v }),
      }),
    ]);
  }

  // ---------- tabs ----------
  function tabs() {
    const items: Array<[Tab, string]> = [
      ['home', 'Home'],
      ['sent', 'What was sent'],
      ['settings', 'Settings'],
    ];
    const list = el(
      'div',
      { attrs: { role: 'tablist', 'aria-label': 'Sections' } },
      items.map(([key, label]) =>
        el('button', {
          text: label,
          attrs: {
            role: 'tab',
            id: `tab-${key}`,
            'aria-controls': `panel-${key}`,
            'aria-selected': String(current === key),
            tabindex: current === key ? '0' : '-1',
            'data-focus': `tab-${key}`,
          },
          on: { click: () => select(key) },
        }),
      ),
    );
    list.addEventListener('keydown', (e) => {
      const k = (e as KeyboardEvent).key;
      const i = items.findIndex(([key]) => key === current);
      const next =
        k === 'ArrowRight'
          ? i + 1
          : k === 'ArrowLeft'
            ? i - 1
            : k === 'Home'
              ? 0
              : k === 'End'
                ? items.length - 1
                : null;
      if (next === null) return;
      e.preventDefault();
      const target = items[(next + items.length) % items.length];
      if (target) select(target[0], true);
    });
    return list;
  }

  function select(t: Tab, focus = false) {
    current = t;
    notice = null;
    if (t === 'sent') void loadSent();
    render();
    if (focus) container.querySelector<HTMLElement>(`#tab-${t}`)?.focus();
  }

  const panel = (key: Tab, children: Array<Node | null>) =>
    el(
      'section',
      {
        class: 'panel',
        attrs: {
          role: 'tabpanel',
          id: `panel-${key}`,
          'aria-labelledby': `tab-${key}`,
          tabindex: '0',
        },
      },
      children,
    );

  // ---------- Home ----------
  function home(s: Status) {
    const now = api.now();
    const reason = blockedReason(s, now);
    let big: string, sub: string, tone: string, ic: IconName;
    let reload = false;
    if (!s.enabled)
      [big, sub, tone, ic] = [
        'Paused',
        'Clippy is off everywhere. Nothing is being watched.',
        'muted',
        'pause',
      ];
    else if (tab && reason === 'snoozed')
      [big, sub, tone, ic] = [
        `Snoozed until ${time(s.snoozedUntil ?? now)}`,
        'Clippy will not ask until then.',
        'warn',
        'moon',
      ];
    else if (tab && reason === 'suppressed')
      [big, sub, tone, ic] = [
        'Not asking on this site',
        'Turn on Help on this site to start again.',
        'muted',
        'slash',
      ];
    else if (tab)
      [big, sub, tone, ic] = [
        'Watching this tab',
        `${tab.problem ? 'LeetCode problem' : tab.video ? 'YouTube video' : PAGE_LABEL[tab.pageType]} · detection runs on this device`,
        'on',
        'eye',
      ];
    else if (kind === 'unsupported')
      [big, sub, tone, ic] = [
        'Not available here',
        "Clippy can't run on browser pages.",
        'muted',
        'slash',
      ];
    else if (kind === 'builtin') {
      [big, sub, tone, ic] = [
        'Reload to start',
        'This page was open before Clippy started.',
        'warn',
        'refresh',
      ];
      reload = true;
    } else
      [big, sub, tone, ic] = [
        'Clippy works on LeetCode and YouTube',
        'Open a LeetCode problem or a YouTube video to get started.',
        'muted',
        'globe',
      ];

    const siteOn = kind === 'builtin' && !s.suppressed;
    const initial = (h: string | undefined) =>
      (h ?? '?')
        .replace(/^www\./, '')
        .charAt(0)
        .toUpperCase();

    return panel('home', [
      el('div', { class: 'hero', attrs: { 'data-tone': tone } }, [
        el('span', { class: 'hero-icon' }, [icon(ic, 20)]),
        el('div', { class: 'hero-text' }, [
          el('p', { class: 'big', text: big, attrs: { 'data-testid': 'tab-status' } }),
          el('p', { class: 'hint', text: sub }),
        ]),
      ]),
      reload && tabId !== undefined
        ? btn(
            'Reload page',
            () => void api.reloadTab(tabId!).then(() => window.close()),
            'btn primary wide',
            'reload',
            'refresh',
          )
        : null,
      tab?.problem ? problemCard(tab.problem) : null,
      tab?.video ? videoCard(tab.video) : null,
      tab && !reason && !tab.problem?.solved ? meterCard(tab) : null,
      tab && !reason ? askCard() : null,
      el('div', { class: 'group' }, [
        el('div', { class: 'item' }, [
          el('span', { class: 'avatar', text: initial(host) }),
          el('div', { class: 'item-text' }, [
            el('p', { class: 'title', text: 'Help on this site' }),
            el('p', { class: 'host', text: host ?? 'No site' }),
          ]),
          toggle({
            id: 'site-toggle',
            label: `Help on ${host ?? 'this site'}`,
            checked: siteOn,
            disabled: kind !== 'builtin' || !s.enabled,
            small: true,
            onChange: (v) => void setSite(v),
          }),
        ]),
        kind === 'builtin' && host
          ? el('div', { class: 'item' }, [
              el('span', { class: 'item-icon' }, [icon('bulb', 16)]),
              el('div', { class: 'item-text' }, [
                el('p', { class: 'title', text: 'Auto hints' }),
                el('p', {
                  class: 'host',
                  text: s.autoHints
                    ? 'Hints appear on their own when you are stuck'
                    : 'Off: Clippy asks before sending anything',
                }),
              ]),
              toggle({
                id: 'auto-toggle',
                label: `Auto hints on ${host}`,
                checked: s.autoHints,
                disabled: !siteOn,
                small: true,
                onChange: (v) => void (host && setAuto(host, v)),
              }),
            ])
          : null,
        s.enabled
          ? el('div', { class: 'item' }, [
              el('span', { class: 'item-icon' }, [icon(s.snoozedUntil ? 'moon' : 'clock', 16)]),
              el('div', { class: 'item-text' }, [
                el('p', { class: 'title', text: s.snoozedUntil ? 'Snoozed' : 'Need focus time?' }),
                el('p', {
                  class: 'host',
                  text: s.snoozedUntil
                    ? `Until ${time(s.snoozedUntil)} on all sites`
                    : 'Pause prompts for 30 minutes',
                }),
              ]),
              s.snoozedUntil
                ? btn(
                    'Resume',
                    () => void act({ type: 'setSnooze', on: false }),
                    'btn small',
                    'snooze',
                  )
                : btn(
                    'Snooze',
                    () => void act({ type: 'setSnooze', on: true }),
                    'btn small',
                    'snooze',
                  ),
            ])
          : null,
      ]),
    ]);
  }

  function problemCard(p: NonNullable<TabState['problem']>) {
    const mins = Math.floor(p.activeMs / 60_000);
    const budget = Math.round(p.budgetMs / 60_000);
    const ratio = p.budgetMs ? p.activeMs / p.budgetMs : 0;
    const fill = el('div', { class: ratio >= 1 ? 'fill hot' : 'fill' });
    fill.style.width = `${Math.min(100, ratio * 100)}%`;
    const name = p.slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
    return el('div', { class: 'card problem', attrs: { 'data-testid': 'problem' } }, [
      el('div', { class: 'row' }, [
        el('p', { class: 'title problem-name', text: name }),
        p.difficulty
          ? el('span', {
              class: `difficulty ${p.difficulty}`,
              text: DIFFICULTY_LABEL[p.difficulty],
            })
          : el('span', { class: 'difficulty', text: 'Difficulty unknown' }),
      ]),
      p.solved
        ? el('p', { class: 'solved' }, [
            icon('check', 16),
            el('span', { text: `Solved in ${mins} min. Clippy will stay quiet on this one.` }),
          ])
        : el('div', { class: 'budget' }, [
            el('div', { class: 'row' }, [
              el('span', { class: 'hint', text: 'Time on this problem' }),
              el('span', { class: 'nums', text: `${mins} / ${budget} min` }),
            ]),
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
            el('p', {
              class: 'hint',
              text: `${p.failedRuns} failed run${p.failedRuns === 1 ? '' : 's'} · budget for ${
                status.state === 'ready' && status.value.practiceMode === 'interview'
                  ? 'interview pace'
                  : 'practice'
              }`,
            }),
          ]),
    ]);
  }

  function videoCard(v: NonNullable<TabState['video']>) {
    return el('div', { class: 'card problem', attrs: { 'data-testid': 'video' } }, [
      el('div', { class: 'row' }, [
        el('p', { class: 'title problem-name', text: v.title || 'YouTube video' }),
        el('span', { class: 'difficulty', text: 'Video' }),
      ]),
      el('p', {
        class: 'hint',
        text: v.segment
          ? `Rewound to ${fmtClock(v.segment.start)}–${fmtClock(v.segment.end)} ${v.rewinds}× · Clippy asks after 4`
          : 'No rewinds yet. Clippy asks if you keep going back to the same part.',
      }),
      el('p', {
        class: 'hint',
        text: 'Tip: turn on captions (CC) so hints can cover what was said.',
      }),
    ]);
  }

  function meterCard(t: TabState) {
    const max = Math.max(t.threshold * 1.5, t.score, 1);
    const pct = (n: number) => `${Math.min(100, (n / max) * 100)}%`;
    const fill = el('div', { class: t.score >= t.threshold ? 'fill hot' : 'fill' });
    fill.style.width = pct(t.score);
    const mark = el('div', { class: 'mark', attrs: { title: 'Clippy asks here' } });
    mark.style.left = pct(t.threshold);
    return el('div', { class: 'card meter' }, [
      el('div', { class: 'row' }, [
        el('h2', { text: 'Right now' }),
        el('span', { class: 'nums', text: `${t.score.toFixed(1)} / ${t.threshold.toFixed(1)}` }),
      ]),
      el(
        'div',
        {
          class: 'bar',
          attrs: {
            role: 'meter',
            'aria-label': 'Struggle score',
            'aria-valuemin': '0',
            'aria-valuemax': String(Math.round(max * 10) / 10),
            'aria-valuenow': String(t.score),
          },
        },
        [fill, mark],
      ),
      el('div', { class: 'scale', attrs: { 'aria-hidden': 'true' } }, [
        el('span', { text: 'Calm' }),
        el('span', { text: 'Clippy asks' }),
        el('span', { text: 'Stuck' }),
      ]),
      t.evidence.length
        ? el(
            'ul',
            { class: 'tags' },
            t.evidence.map((e) => el('li', { text: e })),
          )
        : el('p', {
            class: 'hint',
            text: 'No signs of struggle yet. Clippy asks only when it is fairly sure.',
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
        el('div', { class: 'actions' }, [
          btn('Try again', () => void loadSent(), 'btn', 'retry', 'refresh'),
        ]),
      ]);
    const v = sent.value;
    if (!v)
      return panel('sent', [
        el('div', { class: 'empty', attrs: { 'data-testid': 'sent-empty' } }, [
          el('span', { class: 'empty-icon' }, [icon('shield', 24)]),
          el('p', { class: 'title', text: 'Nothing has been sent' }),
          el('p', {
            class: 'hint',
            text: 'Clippy only sends page text on sites where you turned on hints. The last request will show up here.',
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
      el('div', { class: 'card' }, [
        el('div', { class: 'row' }, [
          el('h2', { text: 'Last request' }),
          el('span', {
            class: 'chip-label',
            text: v.kind === 'chat' ? 'Chat' : LEVEL_LABEL[v.level ?? 1],
          }),
        ]),
        el('dl', { class: 'meta' }, [
          el('dt', { text: 'Sent' }),
          el('dd', { text: time(v.at) }),
          el('dt', { text: 'Site' }),
          el('dd', { text: v.host }),
          el('dt', { text: 'Page' }),
          el('dd', { text: PAGE_LABEL[v.pageType] }),
        ]),
      ]),
      contextView(shown, { testId: 'sent-text' }),
      el('details', {}, [
        el('summary', { text: 'Full request (exact bytes)' }),
        el('pre', { class: 'raw', text: v.body, attrs: { tabindex: '0' } }),
      ]),
      el('div', { class: 'note' }, [
        icon('shield', 16),
        el('span', {
          text: 'Kept only until you close the browser. The hint service keeps no copy.',
        }),
      ]),
      el('div', { class: 'actions' }, [
        btn('Clear data', () => void clearSent(), 'btn danger', 'clear', 'trash'),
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
    const debug = el('input', {
      attrs: { type: 'checkbox', role: 'switch', id: 'debug', 'data-focus': 'debug' },
    });
    debug.checked = s.debug;
    debug.addEventListener('change', () => void act({ type: 'setDebug', enabled: debug.checked }));

    const section = (ic: IconName, title: string, children: Array<Node | null>, titleId?: string) =>
      el('div', { class: 'card' }, [
        el('div', { class: 'section-head' }, [
          icon(ic, 16),
          el('h2', { text: title, attrs: titleId ? { id: titleId } : {} }),
        ]),
        ...children,
      ]);

    const proxyTone =
      proxy.state !== 'done' ? '' : proxy.reachable && proxy.configured ? 'on' : 'warn';
    const initial = (h: string) =>
      h
        .replace(/^www\./, '')
        .charAt(0)
        .toUpperCase();

    const practice = el(
      'div',
      {
        class: 'segmented two',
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

    return panel('settings', [
      section(
        'clock',
        'Practice style',
        [
          practice,
          el('p', { class: 'hint', text: PRACTICE.find(([v]) => v === s.practiceMode)?.[2] ?? '' }),
        ],
        'practice-label',
      ),
      section('code', 'Code mode', [
        el('div', { class: 'item flat' }, [
          el('div', { class: 'item-text' }, [
            el('label', {
              class: 'title',
              text: 'Let Clippy write the solution',
              attrs: { for: 'allow-code' },
            }),
            el('p', {
              class: 'host',
              text: 'Skips the learning step: a level 3 hint, and chat replies you ask for, include the full code.',
            }),
          ]),
          toggle({
            id: 'allow-code',
            label: 'Let Clippy write the solution',
            checked: s.allowCode,
            small: true,
            onChange: (v) => void act({ type: 'setAllowCode', allowed: v }),
          }),
        ]),
        el('p', {
          class: 'hint',
          text: s.allowCode
            ? 'On. Your code is still redacted before it is sent, and levels 1 and 2 stay hints.'
            : 'Off. Hints point the way and never include the solution.',
        }),
      ]),
      section(
        'sliders',
        'How often Clippy offers help',
        [
          seg,
          el('p', {
            class: 'hint',
            text: learned.length
              ? `Also adjusted from your answers: ${learned.map(([k, v]) => `${PAGE_LABEL[k]} ${v > 1 ? 'less' : 'more'} often`).join(', ')}.`
              : 'Clippy also adapts when you mark a hint helpful or too early.',
          }),
          learned.length
            ? el('div', { class: 'actions' }, [
                btn(
                  'Reset learning',
                  () => void act({ type: 'resetLearning' }),
                  'btn small',
                  'reset',
                  'refresh',
                ),
              ])
            : null,
        ],
        'sens-label',
      ),
      section('bulb', 'Auto hints', [
        s.autoHosts.length
          ? el(
              'ul',
              { class: 'sites' },
              s.autoHosts.map((h) =>
                el('li', {}, [
                  el('span', { class: 'avatar small', text: initial(h) }),
                  el('span', { class: 'site-name', text: h }),
                  btn('Turn off', () => void setAuto(h, false), 'btn small', `auto-${h}`),
                ]),
              ),
            )
          : el('p', {
              class: 'hint',
              text: 'No sites yet. Clippy asks once per site before it sends anything.',
            }),
      ]),
      section('slash', 'Blocked sites', [
        s.blockedHosts.length
          ? el(
              'ul',
              { class: 'sites' },
              s.blockedHosts.map((h) =>
                el('li', {}, [
                  el('span', { class: 'avatar small', text: initial(h) }),
                  el('span', { class: 'site-name', text: h }),
                  btn(
                    'Remove',
                    () => void act({ type: 'setSuppressed', host: h, suppressed: false }),
                    'btn small',
                    `rm-${h}`,
                  ),
                ]),
              ),
            )
          : el('p', {
              class: 'hint',
              text: 'No blocked sites. Choose "Don\'t ask on this site" on any prompt to add one.',
            }),
      ]),
      section('plug', 'Hint service', [
        el('p', { class: 'status-line', attrs: { 'data-tone': proxyTone } }, [
          el('span', { class: 'pill-dot' }),
          el('span', {
            text: describeProxy(proxy),
            attrs: { role: 'status', 'data-testid': 'proxy-status' },
          }),
        ]),
        el('div', { class: 'actions' }, [
          btn(
            proxy.state === 'checking' ? 'Checking…' : 'Test connection',
            () => void checkProxy(),
            'btn small',
            'proxy',
            'refresh',
          ),
        ]),
      ]),
      section('bug', 'Developer', [
        el('div', { class: 'item flat' }, [
          el('div', { class: 'item-text' }, [
            el('label', { class: 'title', text: 'Detection overlay', attrs: { for: 'debug' } }),
            el('p', { class: 'host', text: 'Show the live score on pages.' }),
          ]),
          el('label', { class: 'switch small' }, [
            debug,
            el('span', { class: 'track' }, [el('span', { class: 'thumb' })]),
          ]),
        ]),
      ]),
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
      body.push(el('div', { class: 'tabs-wrap' }, [tabs()]));
      if (current === 'home') body.push(home(s));
      if (current === 'sent') body.push(sentPanel());
      if (current === 'settings') body.push(settings(s));
      if (notice && current !== 'sent')
        body.push(el('p', { class: 'hint', text: notice, attrs: { role: 'status' } }));
    }
    body.push(
      el('footer', {}, [
        icon('lock', 13),
        el('span', { text: 'Detection runs on your device. Nothing is sent until you say yes.' }),
        el('span', { class: 'version', text: `v${api.version}` }),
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
