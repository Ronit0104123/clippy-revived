import { blockedReason } from '../core/prefs';
import type { LastSent, Message, Result, Sensitivity, Status, TabState } from '../shared/messages';
import { isBuiltInSite } from '../shared/sites';
import { el } from '../ui/dom';
import { mascot } from '../ui/mascot';

// The popup, as a mountable component. All Chrome access goes through PopupApi so
// the UI can be tested in jsdom with a fake.

export type PopupApi = {
  send: (m: Message) => Promise<Result>;
  activeTab: () => Promise<{ id?: number; url?: string }>;
  tabState: (tabId: number) => Promise<TabState | null>;
  hasOrigin: (origin: string) => Promise<boolean>;
  requestOrigin: (origin: string) => Promise<boolean>;
  reloadTab: (tabId: number) => Promise<void>;
  now: () => number;
  version: string;
};

type Tab = 'home' | 'sent' | 'settings';
type SiteKind = 'unsupported' | 'builtin' | 'optin' | 'available';
type Load<T> =
  { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; value: T };
type ProxyCheck =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'done'; reachable: boolean; configured: boolean; url: string };

const SENSITIVITY = ['Less often', 'Balanced', 'More often'] as const;
const MODE_LABEL = {
  first: 'First hint',
  bigger: 'Bigger hint',
  reply: 'Answer to a question',
} as const;
const PAGE_LABEL = {
  coding: 'Coding problem',
  article: 'Article',
  video: 'Video',
  generic: 'Web page',
} as const;

export function mountPopup(container: HTMLElement, api: PopupApi) {
  let status: Load<Status> = { state: 'loading' };
  let tab: TabState | null = null;
  let tabId: number | undefined;
  let url: string | undefined;
  let host: string | undefined;
  let origin: string | undefined;
  let kind: SiteKind = 'unsupported';
  let current: Tab = 'home';
  let sent: Load<LastSent | null> = { state: 'loading' };
  let proxy: ProxyCheck = { state: 'idle' };
  let notice: string | null = null;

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
    if (status.state !== 'ready' || !host || !origin) return;
    const s = status.value;
    notice = null;
    if (on) {
      if (s.suppressed) await act({ type: 'setSuppressed', host, suppressed: false });
      if (kind === 'available') {
        const granted = await api.requestOrigin(origin);
        if (!granted) {
          notice = 'Permission was not granted, so Clippy stays off on this site.';
          return render();
        }
        const r = await api.send({ type: 'enableSite', origin });
        if (!r.ok) {
          notice = "Couldn't turn on this site. Try again.";
          return render();
        }
        kind = 'optin';
        notice = 'Reload the page to start watching.';
      }
    } else if (kind === 'optin') {
      await api.send({ type: 'disableSite', origin });
      kind = 'available';
    } else {
      await act({ type: 'setSuppressed', host, suppressed: true });
    }
    render();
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

  // ---------- small builders ----------
  const btn = (text: string, onClick: () => void, cls = 'btn', id?: string) =>
    el('button', {
      class: cls,
      text,
      attrs: { type: 'button', ...(id ? { 'data-focus': id } : {}) },
      on: { click: onClick },
    });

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
      el('span', { class: 'mascot' }, [mascot(32)]),
      el('div', { class: 'brand' }, [
        el('h1', { text: 'Clippy' }),
        el('p', {
          class: 'status',
          text: line,
          attrs: { 'data-tone': tone, 'data-testid': 'global-status' },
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
    let big: string, sub: string, tone: string;
    let reload = false;
    if (!s.enabled)
      [big, sub, tone] = ['Paused', 'Clippy is off everywhere. Nothing is being watched.', 'muted'];
    else if (tab && reason === 'snoozed')
      [big, sub, tone] = [
        `Snoozed until ${time(s.snoozedUntil ?? now)}`,
        'Clippy will not ask until then.',
        'warn',
      ];
    else if (tab && reason === 'suppressed')
      [big, sub, tone] = [
        'Not asking on this site',
        'Turn on Help on this site to start again.',
        'muted',
      ];
    else if (tab)
      [big, sub, tone] = [
        'Watching this tab',
        `${PAGE_LABEL[tab.pageType]} · detection runs on this device`,
        'on',
      ];
    else if (kind === 'unsupported')
      [big, sub, tone] = ['Not available here', "Clippy can't run on browser pages.", 'muted'];
    else if (kind === 'builtin' || kind === 'optin') {
      [big, sub, tone] = ['Reload to start', 'This page was open before Clippy started.', 'warn'];
      reload = true;
    } else
      [big, sub, tone] = ['Not watching this site', 'Turn on Help on this site to start.', 'muted'];

    const siteOn = (kind === 'builtin' || kind === 'optin') && !s.suppressed;
    const meter = tab && !reason ? meterCard(tab) : null;

    return panel('home', [
      el('div', { class: 'card' }, [
        el('p', {
          class: 'big',
          text: big,
          attrs: { 'data-tone': tone, 'data-testid': 'tab-status' },
        }),
        el('p', { class: 'hint', text: sub }),
        reload && tabId !== undefined
          ? el('div', { class: 'actions' }, [
              btn(
                'Reload page',
                () => void api.reloadTab(tabId!).then(() => window.close()),
                'btn primary',
                'reload',
              ),
            ])
          : null,
      ]),
      el('div', { class: 'card' }, [
        el('div', { class: 'row' }, [
          el('div', { class: 'text' }, [
            el('p', { class: 'title', text: 'Help on this site' }),
            el('p', { class: 'host', text: host ?? 'No site' }),
          ]),
          toggle({
            id: 'site-toggle',
            label: `Help on ${host ?? 'this site'}`,
            checked: siteOn,
            disabled: kind === 'unsupported' || !s.enabled,
            small: true,
            onChange: (v) => void setSite(v),
          }),
        ]),
        s.enabled
          ? el('div', { class: 'actions' }, [
              s.snoozedUntil
                ? btn(
                    'Resume now',
                    () => void act({ type: 'setSnooze', on: false }),
                    'btn',
                    'snooze',
                  )
                : btn(
                    'Snooze 30 min',
                    () => void act({ type: 'setSnooze', on: true }),
                    'btn',
                    'snooze',
                  ),
            ])
          : null,
      ]),
      meter,
    ]);
  }

  function meterCard(t: TabState) {
    const max = Math.max(t.threshold * 1.6, t.score, 1);
    const pct = (n: number) => `${Math.min(100, (n / max) * 100)}%`;
    const fill = el('div', { class: t.score >= t.threshold ? 'fill hot' : 'fill' });
    fill.style.width = pct(t.score);
    const mark = el('div', { class: 'mark' });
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
      t.evidence.length
        ? el(
            'ul',
            { class: 'plain' },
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
        el('div', { class: 'actions' }, [btn('Try again', () => void loadSent())]),
      ]);
    const v = sent.value;
    if (!v)
      return panel('sent', [
        el('div', { class: 'empty', attrs: { 'data-testid': 'sent-empty' } }, [
          el('span', { class: 'mascot' }, [mascot(40)]),
          el('p', { class: 'title', text: 'Nothing has been sent' }),
          el('p', {
            class: 'hint',
            text: 'Clippy only sends page text after you say yes. The last request will show up here.',
          }),
        ]),
        notice ? el('p', { class: 'hint', text: notice, attrs: { role: 'status' } }) : null,
      ]);

    let parsed: { contextText?: unknown; reply?: unknown } = {};
    try {
      parsed = JSON.parse(v.body) as typeof parsed;
    } catch {
      /* shown raw below */
    }
    const text = typeof parsed.contextText === 'string' ? parsed.contextText : v.body;
    return panel('sent', [
      el('div', { class: 'card' }, [
        el('dl', { class: 'meta' }, [
          el('dt', { text: 'Sent' }),
          el('dd', { text: time(v.at) }),
          el('dt', { text: 'Site' }),
          el('dd', { text: v.host }),
          el('dt', { text: 'Page' }),
          el('dd', { text: PAGE_LABEL[v.pageType] }),
          el('dt', { text: 'Request' }),
          el('dd', { text: MODE_LABEL[v.mode] }),
        ]),
      ]),
      el('div', { class: 'card' }, [
        el('h2', { text: 'Page text sent' }),
        el('pre', { class: 'sent', text, attrs: { tabindex: '0', 'data-testid': 'sent-text' } }),
        typeof parsed.reply === 'string'
          ? el('div', {}, [
              el('h2', { text: 'Your answer' }),
              el('pre', { class: 'sent', text: parsed.reply }),
            ])
          : null,
        el('details', {}, [
          el('summary', { text: 'Full request (exact bytes)' }),
          el('pre', { class: 'sent', text: v.body, attrs: { tabindex: '0' } }),
        ]),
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
    const range = el('input', {
      attrs: {
        type: 'range',
        min: '0',
        max: '2',
        step: '1',
        id: 'sensitivity',
        'aria-valuetext': SENSITIVITY[s.sensitivity],
        'data-focus': 'sensitivity',
      },
    });
    range.value = String(s.sensitivity);
    range.addEventListener(
      'change',
      () => void act({ type: 'setSensitivity', level: Number(range.value) as Sensitivity }),
    );

    const learned = (Object.entries(s.scale) as Array<[keyof typeof PAGE_LABEL, number]>).filter(
      ([, v]) => v !== 1,
    );
    const debug = el('input', { attrs: { type: 'checkbox', id: 'debug', 'data-focus': 'debug' } });
    debug.checked = s.debug;
    debug.addEventListener('change', () => void act({ type: 'setDebug', enabled: debug.checked }));

    const proxyLine = describeProxy(proxy);

    return panel('settings', [
      el('div', { class: 'card' }, [
        el('label', {
          class: 'title',
          text: 'How often Clippy offers help',
          attrs: { for: 'sensitivity' },
        }),
        range,
        el(
          'div',
          { class: 'scale-labels', attrs: { 'aria-hidden': 'true' } },
          SENSITIVITY.map((t) => el('span', { text: t })),
        ),
        el('p', {
          class: 'hint',
          text: learned.length
            ? `Adjusted from your answers: ${learned.map(([k, v]) => `${PAGE_LABEL[k]} ${v > 1 ? 'less' : 'more'} often`).join(', ')}.`
            : 'Clippy also adapts a little each time you say yes or no.',
        }),
        learned.length
          ? el('div', { class: 'actions' }, [
              btn('Reset learning', () => void act({ type: 'resetLearning' }), 'btn', 'reset'),
            ])
          : null,
      ]),
      el('div', { class: 'card' }, [
        el('h2', { text: 'Blocked sites' }),
        s.blockedHosts.length
          ? el(
              'ul',
              { class: 'sites' },
              s.blockedHosts.map((h) =>
                el('li', {}, [
                  el('span', { text: h }),
                  btn(
                    'Remove',
                    () => void act({ type: 'setSuppressed', host: h, suppressed: false }),
                    'btn',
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
      el('div', { class: 'card' }, [
        el('h2', { text: 'Hint service' }),
        el('p', {
          class: 'hint',
          text: proxyLine,
          attrs: { role: 'status', 'data-testid': 'proxy-status' },
        }),
        el('div', { class: 'actions' }, [
          btn(
            proxy.state === 'checking' ? 'Checking…' : 'Test connection',
            () => void checkProxy(),
            'btn',
            'proxy',
          ),
        ]),
      ]),
      el('div', { class: 'card' }, [
        el('label', { class: 'check' }, [
          debug,
          el('span', { text: 'Show the detection overlay on pages' }),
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
      body.push(tabs());
      if (current === 'home') body.push(home(s));
      if (current === 'sent') body.push(sentPanel());
      if (current === 'settings') body.push(settings(s));
      if (notice && current !== 'sent')
        body.push(el('p', { class: 'hint', text: notice, attrs: { role: 'status' } }));
    }
    body.push(
      el('footer', {
        text: `Detection runs on your device. Nothing is sent until you say yes. · v${api.version}`,
      }),
    );
    container.replaceChildren(el('div', { class: 'app' }, body));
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
        origin = u.origin;
        kind = isBuiltInSite(u.href)
          ? 'builtin'
          : (await api.hasOrigin(origin))
            ? 'optin'
            : 'available';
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
