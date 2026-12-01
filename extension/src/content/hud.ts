import type { Evaluation } from '../core/detector';
import type { Signal } from '../core/signals';
import type { PageType } from '../shared/messages';
import { el } from '../ui/dom';

// Developer overlay (toggle in Settings). Shows the detector's live state.

export const HUD_CSS = `
.hud {
  position: fixed; left: 16px; bottom: 16px; width: 288px; z-index: 2147483646;
  background: rgba(24,25,27,.94); color: #ececea; border-radius: 12px; padding: 12px;
  box-shadow: 0 8px 24px rgba(0,0,0,.3); font: 12px/1.5 system-ui, -apple-system, sans-serif;
}
.hud .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.hud .top { display: flex; justify-content: space-between; font-weight: 600; margin-bottom: 8px; }
.hud .pill { padding: 0 8px; border-radius: 99px; background: #34363a; font-weight: 500; }
.hud .pill.on { background: #115e59; } .hud .pill.warn { background: #7a4f00; }
.hud .bar { position: relative; height: 8px; background: #34363a; border-radius: 4px; margin: 8px 0; }
.hud .fill { height: 100%; border-radius: 4px; background: #2dd4bf; transition: width 150ms; }
.hud .fill.hot { background: #f97066; }
.hud .mark { position: absolute; top: -3px; width: 2px; height: 14px; background: #fdb022; }
.hud ul { margin: 4px 0; padding-left: 16px; }
.hud .muted { color: #a6a6a0; }
.hud .row { display: flex; gap: 8px; margin-top: 8px; }
.hud button { font: 500 12px system-ui; padding: 4px 8px; border-radius: 6px; border: 1px solid #4a4c50; background: #2a2b2e; color: #ececea; cursor: pointer; }
.hud button:hover { background: #34363a; }
.hud button:focus-visible { outline: 2px solid #2dd4bf; outline-offset: 2px; }
`;

export type HudState = {
  pageType: PageType;
  reason: 'off' | 'snoozed' | 'suppressed' | null;
  ev: Evaluation;
  recent: Array<{ at: number; signal: Signal }>;
  idleMs: number;
};

export function createHud(
  root: ShadowRoot | HTMLElement,
  actions: { forcePrompt: () => void; reset: () => void },
) {
  let refs: ReturnType<typeof build> | null = null;

  function build() {
    const title = el('span');
    const pill = el('span', { class: 'pill' });
    const line = el('div', { class: 'mono' });
    const fill = el('div', { class: 'fill' });
    const mark = el('div', { class: 'mark' });
    const timers = el('div', { class: 'mono muted' });
    const evidence = el('ul');
    const signals = el('ul', { class: 'mono' });
    const node = el('div', { class: 'hud', attrs: { 'aria-hidden': 'true' } }, [
      el('div', { class: 'top' }, [title, pill]),
      line,
      el('div', { class: 'bar' }, [fill, mark]),
      timers,
      el('div', { class: 'muted', text: 'Evidence' }),
      evidence,
      el('div', { class: 'muted', text: 'Recent signals' }),
      signals,
      el('div', { class: 'row' }, [
        el('button', {
          text: 'Force prompt',
          attrs: { type: 'button' },
          on: { click: actions.forcePrompt },
        }),
        el('button', {
          text: 'Reset score',
          attrs: { type: 'button' },
          on: { click: actions.reset },
        }),
      ]),
    ]);
    root.append(node);
    return { node, title, pill, line, fill, mark, timers, evidence, signals };
  }

  const list = (ul: HTMLElement, items: string[]) =>
    ul.replaceChildren(
      ...(items.length ? items : ['none yet']).map((t) =>
        el('li', { text: t, class: items.length ? '' : 'muted' }),
      ),
    );

  return function render(s: HudState | null) {
    if (!s) {
      refs?.node.remove();
      refs = null;
      return;
    }
    const r = (refs ??= build());
    const { ev } = s;
    const max = Math.max(ev.threshold * 1.6, ev.score.score, 1);
    const pct = (n: number) => `${Math.min(100, (n / max) * 100)}%`;
    const secs = (ms: number) => `${Math.ceil(ms / 1000)}s`;
    r.title.textContent = `Clippy debug · ${s.pageType}`;
    r.pill.textContent = s.reason ?? (ev.struggling ? 'struggling' : 'watching');
    r.pill.className = s.reason || ev.struggling ? 'pill warn' : 'pill on';
    r.line.textContent = `score ${ev.score.score.toFixed(2)} / ${ev.threshold.toFixed(2)}   kinds ${ev.kinds}/${ev.minKinds}`;
    r.fill.className = ev.struggling ? 'fill hot' : 'fill';
    r.fill.style.width = pct(ev.score.score);
    r.mark.style.left = pct(ev.threshold);
    r.timers.textContent = `idle ${secs(s.idleMs)} · hold ${ev.holdLeftMs ? secs(ev.holdLeftMs) : '–'} · cooldown ${ev.cooldownLeftMs ? secs(ev.cooldownLeftMs) : '–'}`;
    list(r.evidence, ev.score.evidence);
    list(
      r.signals,
      s.recent.map((x) => `${new Date(x.at).toLocaleTimeString()} ${describe(x.signal)}`),
    );
  };
}

function describe(s: Signal): string {
  if (s.kind === 'rewind')
    return `rewind ${Math.round(s.segmentEnd)}s → ${Math.round(s.segmentStart)}s`;
  if (s.kind === 'sectionReturn') return `back to section ${s.index}`;
  return s.kind;
}
