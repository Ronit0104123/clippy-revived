import { CONTEXT_CSS, TOKENS, TOKENS_DARK } from '../ui/tokens';

// Flat and quiet: one background, hairline dividers, one filled button per view.
export const POPUP_CSS = `
:root { ${TOKENS} color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { ${TOKENS_DARK} } }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { width: 340px; max-height: 520px; background: var(--bg); color: var(--text); font: 14px/1.5 var(--font); }
p { margin: 0; }
${CONTEXT_CSS}

.app { display: flex; flex-direction: column; max-height: 520px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* ---------- header ---------- */
header { display: flex; align-items: center; gap: var(--s2); padding: 14px 20px 10px; }
.logo { display: grid; flex: none; margin-left: -4px; }
.brand { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: var(--s2); }
h1 { margin: 0; font-size: 15px; font-weight: 600; }
.state { font-size: 12.5px; color: var(--muted); }

/* ---------- switch ---------- */
.switch { position: relative; display: inline-flex; align-items: center; cursor: pointer; flex: none; }
.switch input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.switch .track { width: 34px; height: 20px; border-radius: 10px; background: var(--track); position: relative; transition: background var(--t); }
.switch .thumb {
  position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%;
  background: #fff; transition: transform var(--t), background var(--t);
}
.switch input:checked + .track { background: var(--accent); }
.switch input:checked + .track .thumb { transform: translateX(14px); background: var(--on-accent); }
.switch input:focus-visible + .track { outline: 2px solid var(--focus); outline-offset: 2px; }
.switch input:disabled + .track { opacity: .4; }
.switch input:disabled { cursor: not-allowed; }

/* ---------- tabs ---------- */
[role="tablist"] { display: flex; gap: 20px; padding: 0 20px; border-bottom: 1px solid var(--border); }
[role="tab"] {
  font: 500 13px/1 var(--font); color: var(--muted); background: none; border: none; cursor: pointer;
  padding: 10px 0; margin-bottom: -1px; border-bottom: 1.5px solid transparent; transition: color var(--t);
}
[role="tab"]:hover { color: var(--text); }
[role="tab"][aria-selected="true"] { color: var(--text); border-bottom-color: var(--text); }
[role="tab"]:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }

/* ---------- panels ---------- */
.panel {
  padding: 20px; overflow: auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s3); align-content: start;
  scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;
}
.panel:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.block { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.block + .block { border-top: 1px solid var(--border); padding-top: var(--s3); }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.title { margin: 0; font-weight: 500; font-size: 14px; }
.hint { color: var(--muted); font-size: 13px; line-height: 1.45; }
.hint.center { text-align: center; }
.host { color: var(--muted); font-size: 12.5px; line-height: 1.4; }
h2 { margin: 0; font-size: 13px; font-weight: 500; }

/* status */
.status { display: grid; gap: 4px; }
.big { font-size: 17px; font-weight: 600; line-height: 1.3; letter-spacing: -.01em; }

/* list rows */
.list { border-top: 1px solid var(--border); margin-bottom: -10px; }
.item { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 10px 0; }
.item + .item { border-top: 1px solid var(--border); }
.item.flat { padding: 0; min-height: 0; }
.item-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }

/* progress */
.bar { height: 4px; border-radius: 2px; background: var(--surface-2); }
.fill { height: 100%; border-radius: 2px; background: var(--text); transition: width 300ms ease; }
.fill.hot { background: var(--warn); }
.problem { display: grid; gap: var(--s2); }
.problem-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.difficulty { flex: none; font-size: 12.5px; color: var(--muted); }
.nums { font-size: 12.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
.solved { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; color: var(--muted); }
.solved svg { flex: none; margin-top: 2px; color: var(--accent); }

/* buttons */
button.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  font: 500 13px/1 var(--font); cursor: pointer; border-radius: var(--radius); padding: 0 12px; height: 32px;
  background: transparent; color: var(--text); border: 1px solid var(--border); transition: background var(--t), opacity var(--t);
}
button.btn:hover { background: var(--surface); }
button.btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button.btn.primary { background: var(--text); border-color: var(--text); color: var(--bg); }
button.btn.primary:hover { opacity: .88; }
button.btn.danger { color: var(--danger); }
button.btn.small { height: 28px; padding: 0 10px; font-size: 12.5px; }
button.btn.wide { width: 100%; height: 38px; }
button.btn:disabled { opacity: .5; cursor: not-allowed; }
.actions { display: flex; gap: var(--s2); flex-wrap: wrap; }

/* segmented radio */
.segmented { display: grid; grid-template-columns: repeat(3, 1fr); padding: 2px; border-radius: var(--radius); background: var(--surface-2); }
.segmented.two { grid-template-columns: 1fr 1fr; }
.segmented label { position: relative; cursor: pointer; }
.segmented input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.segmented span {
  display: block; text-align: center; padding: 7px 4px; border-radius: 6px; font: 500 12.5px/1.2 var(--font);
  color: var(--muted); transition: background var(--t), color var(--t);
}
.segmented input:checked + span { background: var(--raised); color: var(--text); }
.segmented input:focus-visible + span { outline: 2px solid var(--focus); outline-offset: 1px; }

/* sent */
details summary { cursor: pointer; font-size: 13px; color: var(--muted); }
details summary:hover { color: var(--text); }
details summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
details.advanced[open] summary { margin-bottom: 12px; }
.stack { display: grid; gap: var(--s3); }
pre.raw {
  margin: 8px 0 0; max-height: 140px; overflow: auto; padding: 8px 12px; border-radius: var(--radius);
  background: var(--code-bg); font: 11.5px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere;
}
.empty { display: grid; gap: 4px; }
.banner { padding: 10px 12px; border-radius: var(--radius); background: var(--surface); font-size: 13px; }
.banner.error { color: var(--danger); background: var(--danger-soft); }
.notice { padding: 0 20px 14px; }
.skeleton { height: 10px; border-radius: 5px; background: var(--surface-2); }
.skeleton + .skeleton { width: 60%; }

ul.sites { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
ul.sites li { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.site-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

footer { padding: 0 20px 16px; font-size: 12px; color: var(--muted); }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`;
