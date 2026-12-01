import { CONTEXT_CSS, TOKENS, TOKENS_DARK } from '../ui/tokens';

export const POPUP_CSS = `
:root { ${TOKENS} color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { ${TOKENS_DARK} } }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { width: 360px; max-height: 480px; background: var(--surface); color: var(--text); font: 14px/1.5 var(--font); }
p { margin: 0; }
${CONTEXT_CSS}

.app { display: flex; flex-direction: column; max-height: 480px; }

/* ---------- header ---------- */
header { display: flex; align-items: center; gap: 12px; padding: 12px var(--s3); background: var(--bg); }
.logo {
  width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; flex: none;
  background: var(--accent-soft); color: var(--accent-strong);
}
.brand { flex: 1; min-width: 0; }
h1 { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -.01em; line-height: 1.3; }
.pill { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
.pill-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--border-strong); flex: none; }
[data-tone="on"] .pill-dot { background: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
[data-tone="warn"] .pill-dot { background: var(--warn); box-shadow: 0 0 0 3px var(--warn-soft); }

/* ---------- switch ---------- */
.switch { position: relative; display: inline-flex; align-items: center; cursor: pointer; flex: none; }
.switch input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.switch .track { width: 44px; height: 26px; border-radius: 13px; background: var(--border-strong); position: relative; transition: background var(--t); }
.switch .thumb {
  position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform var(--t);
}
.switch input:checked + .track { background: var(--accent); }
.switch input:checked + .track .thumb { transform: translateX(18px); }
.switch input:focus-visible + .track { outline: 2px solid var(--focus); outline-offset: 2px; }
.switch input:disabled + .track { opacity: .45; }
.switch input:disabled { cursor: not-allowed; }
.switch.small .track { width: 36px; height: 22px; border-radius: 11px; }
.switch.small .thumb { width: 16px; height: 16px; }
.switch.small input:checked + .track .thumb { transform: translateX(14px); }

/* ---------- tabs (segmented) ---------- */
[role="tablist"] {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; margin: 0 var(--s3) 0;
  padding: 3px; border-radius: 10px; background: var(--surface-2);
}
.tabs-wrap { background: var(--bg); padding-bottom: 12px; border-bottom: 1px solid var(--border); }
[role="tab"] {
  font: 500 12.5px/1 var(--font); color: var(--muted); background: transparent; border: none; cursor: pointer;
  padding: 8px 6px; border-radius: 7px; transition: color var(--t), background var(--t), box-shadow var(--t);
}
[role="tab"]:hover { color: var(--text); }
[role="tab"][aria-selected="true"] { color: var(--text); background: var(--bg); box-shadow: 0 1px 2px rgba(0,0,0,.08), 0 0 0 1px var(--border); }
[role="tab"]:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }

/* ---------- panels & cards ---------- */
.panel {
  padding: 12px var(--s3) var(--s3); overflow: auto; display: grid; gap: 12px; align-content: start;
  scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;
}
.panel[hidden] { display: none; }
.panel:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.card { background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 14px; display: grid; gap: 10px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.title { margin: 0; font-weight: 600; font-size: 13.5px; }
.hint { color: var(--muted); font-size: 12.5px; line-height: 1.45; }
.hint.center { text-align: center; }
.host { color: var(--muted); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
h2 { margin: 0; font-size: 11.5px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
.section-head { display: flex; align-items: center; gap: 8px; color: var(--muted); }

/* hero status */
.hero {
  display: flex; align-items: center; gap: 12px; padding: 14px; border-radius: var(--radius-lg);
  background: var(--bg); border: 1px solid var(--border);
}
.hero-icon { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; flex: none; background: var(--surface-2); color: var(--muted); }
.hero[data-tone="on"] .hero-icon { background: var(--accent-soft); color: var(--accent-strong); }
.hero[data-tone="warn"] .hero-icon { background: var(--warn-soft); color: var(--warn); }
.hero-text { min-width: 0; display: grid; gap: 2px; }
.big { font-size: 15px; font-weight: 650; letter-spacing: -.01em; }
.hero[data-tone="on"] .big { color: var(--accent-strong); }

/* grouped list */
.group { background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-lg); overflow: hidden; }
.item { display: flex; align-items: center; gap: 12px; padding: 12px 14px; }
.item + .item { border-top: 1px solid var(--border); }
.item.flat { padding: 0; }
.item-text { flex: 1; min-width: 0; display: grid; gap: 1px; }
.avatar {
  width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center; flex: none;
  background: var(--surface-2); color: var(--text); font: 650 14px/1 var(--font);
}
.avatar.small { width: 24px; height: 24px; border-radius: 6px; font-size: 12px; }
.item-icon { width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center; flex: none; background: var(--surface-2); color: var(--muted); }

/* meter */
.meter .bar { position: relative; height: 8px; border-radius: 4px; background: var(--surface-2); }
.meter .fill { height: 100%; border-radius: 4px; background: var(--accent); transition: width 300ms ease; }
.meter .fill.hot { background: var(--warn); }
.meter .mark { position: absolute; top: -4px; width: 2px; height: 16px; border-radius: 1px; background: var(--text); opacity: .55; }
.meter .nums { font: 12px var(--mono); color: var(--muted); }
.scale { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); margin-top: -4px; }
.tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.tags li { font-size: 12px; padding: 2px 8px; border-radius: 99px; background: var(--surface); border: 1px solid var(--border); color: var(--muted); }

/* buttons */
button.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  font: 500 13px/1 var(--font); cursor: pointer; border-radius: var(--radius); padding: 0 12px; height: 32px;
  background: var(--bg); color: var(--text); border: 1px solid var(--border-strong);
  transition: background var(--t), border-color var(--t), transform var(--t);
}
button.btn:hover { background: var(--surface); }
button.btn:active { transform: translateY(1px); }
button.btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
button.btn.primary:hover { background: var(--accent-strong); border-color: var(--accent-strong); }
button.btn.danger { color: var(--danger); }
button.btn.danger:hover { background: var(--danger-soft); border-color: var(--danger); }
button.btn.small { height: 28px; padding: 0 10px; font-size: 12.5px; }
button.btn.wide { width: 100%; height: 36px; }
button.btn:disabled { opacity: .5; cursor: not-allowed; transform: none; }
.actions { display: flex; gap: var(--s2); flex-wrap: wrap; }

/* segmented radio */
.segmented { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 3px; border-radius: 10px; background: var(--surface-2); }
.segmented label { position: relative; cursor: pointer; }
.segmented input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.segmented span {
  display: block; text-align: center; padding: 7px 4px; border-radius: 7px; font: 500 12.5px/1.2 var(--font);
  color: var(--muted); transition: background var(--t), color var(--t);
}
.segmented input:checked + span { background: var(--bg); color: var(--text); box-shadow: 0 1px 2px rgba(0,0,0,.08), 0 0 0 1px var(--border); }
.segmented input:focus-visible + span { outline: 2px solid var(--focus); outline-offset: 1px; }

/* problem */
.problem-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.difficulty { flex: none; font: 600 12px/1 var(--font); padding: 4px 8px; border-radius: 99px; background: var(--surface-2); color: var(--muted); }
.difficulty.easy { background: #e3f5ec; color: #0b6b3a; }
.difficulty.medium { background: #fdf1dc; color: #8a5300; }
.difficulty.hard { background: #fde8e7; color: #b42318; }
@media (prefers-color-scheme: dark) {
  .difficulty.easy { background: #12301f; color: #6ee7a8; }
  .difficulty.medium { background: #33270f; color: #fdb022; }
  .difficulty.hard { background: #3a1d1b; color: #f97066; }
}
.budget { display: grid; gap: 6px; }
.budget .bar { position: relative; height: 6px; border-radius: 3px; background: var(--surface-2); }
.budget .fill { height: 100%; border-radius: 3px; background: var(--accent); transition: width 300ms ease; }
.budget .fill.hot { background: var(--warn); }
.nums { font: 12px var(--mono); color: var(--muted); }
.solved { display: flex; gap: 8px; align-items: center; color: var(--accent-strong); font-size: 13px; font-weight: 500; }
.segmented.two { grid-template-columns: 1fr 1fr; }

/* sent */
.chip-label { font-size: 12px; font-weight: 500; padding: 2px 8px; border-radius: 99px; background: var(--accent-soft); color: var(--accent-strong); }
dl.meta { margin: 0; display: grid; grid-template-columns: 56px 1fr; gap: 4px 12px; font-size: 13px; }
dl.meta dt { color: var(--muted); }
dl.meta dd { margin: 0; overflow-wrap: anywhere; }
details summary { cursor: pointer; font-size: 12.5px; color: var(--muted); padding: 2px 0; }
details summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
pre.raw {
  margin: 8px 0 0; max-height: 140px; overflow: auto; padding: 8px 12px; border-radius: var(--radius);
  background: var(--code-bg); border: 1px solid var(--border); font: 11.5px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere;
}
.note { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; color: var(--muted); }
.note svg { flex: none; margin-top: 1px; color: var(--accent); }

.empty { text-align: center; padding: var(--s4) var(--s3); display: grid; gap: 6px; justify-items: center; }
.empty-icon { width: 48px; height: 48px; border-radius: 14px; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent-strong); margin-bottom: 6px; }
.banner { padding: 12px; border-radius: var(--radius); border: 1px solid var(--border); background: var(--bg); font-size: 13px; }
.banner.error { border-color: var(--danger); color: var(--danger); background: var(--danger-soft); }
.skeleton { height: 12px; border-radius: 6px; background: var(--surface-2); }

ul.sites { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
ul.sites li { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.site-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-line { display: flex; align-items: center; gap: 8px; font-size: 13px; }

footer {
  display: flex; align-items: center; gap: 6px; padding: 10px var(--s3); border-top: 1px solid var(--border);
  font-size: 11.5px; color: var(--muted); background: var(--bg);
}
footer .version { margin-left: auto; opacity: .8; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`;
