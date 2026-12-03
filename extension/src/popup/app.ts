import { blockedReason } from '../core/prefs';
import type { PracticeMode } from '../core/leetcode';
import type {
  AskNowResult,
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
import { icon } from '../ui/icons';
import { mascot } from '../ui/mascot';

// The popup, as a mountable component. All Chrome access goes through PopupApi so
// the UI can be tested in jsdom with a fake.

export type PopupApi = {
  send: (m: Message) => Promise<Result>;
  activeTab: () => Promise<{ id?: number; url?: string }>;
  tabState: (tabId: number) => Promise<TabState | null>;
  askNow: (tabId: number) => Promise<AskNowResult>;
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
  let advancedOpen = false;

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
      asking ? 'Asking Clippy…' : 'Ask Clippy',
      () => void askClippy(),
      'btn primary wide',
      'ask',
    );
    b.disabled = asking;
    return el('div', { class: 'block' }, [
      b,
      askNote ? el('p', { class: 'hint', text: askNote, attrs: { role: 'status' } }) : null,
    ]);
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

  // ---------- header ----------
  function header(s: Status | null) {
    const on = !!s?.enabled && !s.snoozedUntil;
    const line = !s
      ? 'Loading…'
      : !s.enabled
        ? 'Paused everywhere'
        : s.snoozedUntil
          ? `Snoozed until ${time(s.snoozedUntil)}`
          : 'On';
    return el('header', {}, [
      el('span', { class: 'logo' }, [mascot(24)]),
      el('div', { class: 'brand' }, [
        el('h1', { text: 'Clippy' }),
        // The switch already shows "on", so that word is for screen readers only.
        el('span', {
          class: on ? 'sr' : 'state',
          text: line,
          attrs: { 'data-testid': 'global-status' },
        }),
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
      ['sent', 'Sent'],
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
    let big: string, sub: string;
    let reload = false;
    if (!s.enabled) [big, sub] = ['Paused', 'Nothing is being watched.'];
    else if (tab && reason === 'snoozed')
      [big, sub] = [`Snoozed until ${time(s.snoozedUntil ?? now)}`, "Clippy won't ask until then."];
    else if (tab && reason === 'suppressed')
      [big, sub] = ['Off for this site', 'Turn it back on below.'];
    else if (tab?.problem?.solved) [big, sub] = ['Solved', 'Clippy will stay quiet on this one.'];
    else if (tab)
      [big, sub] = [
        'Watching this tab',
        tab.evidence.length
          ? `Noticed: ${tab.evidence.slice(0, 2).join(', ')}`
          : 'No signs that you are stuck.',
      ];
    else if (kind === 'unsupported')
      [big, sub] = ['Not available here', "Clippy can't run on browser pages."];
    else if (kind === 'builtin') {
      [big, sub] = ['Reload to start', 'This page was open before Clippy started.'];
      reload = true;
    } else
      [big, sub] = ['Clippy works on LeetCode and YouTube', 'Open a problem or a video to start.'];

    const siteOn = kind === 'builtin' && !s.suppressed;
    const site = host?.replace(/^www\./, '') ?? 'this site';
    const item = (title: string, control: Node, sub?: string) =>
      el('div', { class: 'item' }, [
        el('div', { class: 'item-text' }, [
          el('p', { class: 'title', text: title }),
          sub ? el('p', { class: 'host', text: sub }) : null,
        ]),
        control,
      ]);

    return panel('home', [
      el('div', { class: 'status' }, [
        el('p', { class: 'big', text: big, attrs: { 'data-testid': 'tab-status' } }),
        el('p', { class: 'hint', text: sub }),
      ]),
      reload && tabId !== undefined
        ? btn(
            'Reload page',
            () => void api.reloadTab(tabId!).then(() => window.close()),
            'btn primary wide',
            'reload',
          )
        : null,
      tab?.problem ? problemCard(tab.problem) : null,
      tab?.video ? videoCard(tab.video) : null,
      tab && !reason ? askCard() : null,
      // Nothing to switch on sites Clippy never runs on, so no dead toggle there.
      kind === 'builtin' || s.enabled
        ? el('div', { class: 'list' }, [
            kind === 'builtin'
              ? item(
                  `Help on ${site}`,
                  toggle({
                    id: 'site-toggle',
                    label: `Help on ${site}`,
                    checked: siteOn,
                    disabled: !s.enabled,
                    onChange: (v) => void setSite(v),
                  }),
                )
              : null,
            kind === 'builtin' && host
              ? item(
                  'Auto hints',
                  toggle({
                    id: 'auto-toggle',
                    label: `Auto hints on ${site}`,
                    checked: s.autoHints,
                    disabled: !siteOn,
                    onChange: (v) => void (host && setAuto(host, v)),
                  }),
                  s.autoHints
                    ? "Appear on their own when you're stuck"
                    : 'Off: Clippy asks before sending anything',
                )
              : null,
            s.enabled
              ? s.snoozedUntil
                ? item(
                    'Snoozed on all sites',
                    btn(
                      'Resume',
                      () => void act({ type: 'setSnooze', on: false }),
                      'btn small',
                      'snooze',
                    ),
                  )
                : item(
                    'Snooze',
                    btn(
                      '30 min',
                      () => void act({ type: 'setSnooze', on: true }),
                      'btn small',
                      'snooze',
                    ),
                  )
              : null,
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
          ? `Rewound to ${fmtClock(v.segment.start)}–${fmtClock(v.segment.end)} ${v.rewinds}× · Clippy asks after 4`
          : 'Clippy asks if you keep replaying the same part.',
      }),
      el('p', { class: 'hint', text: 'Turn on captions (CC) for better hints.' }),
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
    };
    return panel('sent', [
      el('div', { class: 'status' }, [
        el('p', { class: 'big', text: 'Last request' }),
        el('p', {
          class: 'hint',
          text: `${time(v.at)} · ${v.host} · ${PAGE_LABEL[v.pageType]} · ${LEVEL_LABEL[v.level]}`,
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
          el('p', { class: 'hint', text: PRACTICE.find(([v]) => v === s.practiceMode)?.[2] ?? '' }),
        ],
        'practice-label',
      ),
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
            ? 'Level 3 hints include the full code; levels 1 and 2 stay hints. Your code is still redacted before it is sent.'
            : 'Skips the learning step. When off, hints never include the solution.',
        }),
      ]),
    ];
    // LeetCode-only settings would just confuse someone on YouTube.
    const onYouTube = /(^|\.)youtube\.com$/.test(host ?? '');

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
      s.autoHosts.length
        ? section('Auto hints', [
            hostList(s.autoHosts, 'Turn off', 'auto', (h) => void setAuto(h, false)),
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
      body.push(tabs());
      if (current === 'home') body.push(home(s));
      if (current === 'sent') body.push(sentPanel());
      if (current === 'settings') body.push(settings(s));
      if (notice && current !== 'sent')
        body.push(el('p', { class: 'hint notice', text: notice, attrs: { role: 'status' } }));
    }
    if (current === 'home') body.push(el('footer', { text: 'Nothing is sent until you say yes.' }));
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
