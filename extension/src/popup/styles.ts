import { TOKENS, TOKENS_DARK } from '../ui/tokens';

export const POPUP_CSS = `
:root { ${TOKENS} color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { ${TOKENS_DARK} } }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { width: 360px; max-height: 480px; background: var(--bg); color: var(--text); font: 14px/1.5 var(--font); }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }

.app { display: flex; flex-direction: column; max-height: 480px; }
header { display: flex; align-items: center; gap: 12px; padding: var(--s3); border-bottom: 1px solid var(--border); }
header .mascot { color: var(--muted); display: flex; }
header .brand { flex: 1; min-width: 0; }
h1 { margin: 0; font-size: 15px; font-weight: 600; }
.status { margin: 0; font-size: 13px; color: var(--muted); }
.status[data-tone="on"] { color: var(--accent); }
.status[data-tone="warn"] { color: var(--warn); }

/* Switch: a real checkbox with role=switch, styled */
.switch { position: relative; display: inline-flex; align-items: center; cursor: pointer; }
.switch input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.switch .track {
  width: 44px; height: 24px; border-radius: 12px; background: var(--border); position: relative;
  transition: background var(--t);
}
.switch .thumb {
  position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform var(--t);
}
.switch input:checked + .track { background: var(--accent); }
.switch input:checked + .track .thumb { transform: translateX(20px); }
.switch input:focus-visible + .track { outline: 2px solid var(--focus); outline-offset: 2px; }
.switch input:disabled + .track { opacity: .5; }
.switch.small .track { width: 36px; height: 20px; }
.switch.small .thumb { width: 16px; height: 16px; }
.switch.small input:checked + .track .thumb { transform: translateX(16px); }

[role="tablist"] { display: flex; gap: var(--s1); padding: 0 var(--s3); border-bottom: 1px solid var(--border); }
[role="tab"] {
  font: 500 13px var(--font); color: var(--muted); background: none; border: none; cursor: pointer;
  padding: 12px var(--s2); border-bottom: 2px solid transparent; margin-bottom: -1px;
  transition: color var(--t), border-color var(--t);
}
[role="tab"]:hover { color: var(--text); }
[role="tab"][aria-selected="true"] { color: var(--text); border-bottom-color: var(--accent); }
[role="tab"]:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; border-radius: 4px; }

.panel { padding: var(--s3); overflow: auto; display: grid; gap: var(--s3); }
.panel[hidden] { display: none; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: var(--s3); display: grid; gap: 12px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.row .text { min-width: 0; }
.title { margin: 0; font-weight: 600; }
.hint { margin: 0; color: var(--muted); font-size: 13px; }
.host { color: var(--muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.big { font-size: 16px; font-weight: 600; margin: 0; }
.big[data-tone="on"] { color: var(--accent); }
.big[data-tone="warn"] { color: var(--warn); }
.big[data-tone="muted"] { color: var(--muted); }
h2 { margin: 0; font-size: 12px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }

button.btn {
  font: 500 13px/1 var(--font); cursor: pointer; border-radius: var(--radius); padding: var(--s2) 12px; min-height: 32px;
  background: var(--bg); color: var(--text); border: 1px solid var(--border); transition: background var(--t), border-color var(--t);
}
button.btn:hover { background: var(--surface); border-color: var(--muted); }
button.btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
button.btn.danger { color: var(--danger); }
button.btn:disabled { opacity: .5; cursor: not-allowed; }
.actions { display: flex; gap: var(--s2); flex-wrap: wrap; }

.meter .bar { position: relative; height: 8px; border-radius: 4px; background: var(--border); }
.meter .fill { height: 100%; border-radius: 4px; background: var(--accent); transition: width var(--t); }
.meter .fill.hot { background: var(--warn); }
.meter .mark { position: absolute; top: -3px; width: 2px; height: 14px; background: var(--text); opacity: .6; }
.meter .nums { font: 12px var(--mono); color: var(--muted); }
ul.plain { margin: 0; padding-left: var(--s3); color: var(--muted); font-size: 13px; }

dl.meta { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: var(--s1) 12px; font-size: 13px; }
dl.meta dt { color: var(--muted); }
dl.meta dd { margin: 0; overflow-wrap: anywhere; }
pre.sent {
  margin: 0; max-height: 180px; overflow: auto; padding: var(--s2) 12px; border-radius: var(--radius);
  background: var(--bg); border: 1px solid var(--border); font: 12px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere;
}
pre.sent:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
details summary { cursor: pointer; font-size: 13px; color: var(--muted); }
details summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 4px; }

.empty { text-align: center; padding: var(--s4) var(--s3); color: var(--muted); display: grid; gap: var(--s2); justify-items: center; }
.empty .mascot { color: var(--border); }
.banner { padding: 12px; border-radius: var(--radius); border: 1px solid var(--border); background: var(--surface); font-size: 13px; }
.banner.error { border-color: var(--danger); color: var(--danger); }
.skeleton { height: 12px; border-radius: 4px; background: var(--border); opacity: .6; }

input[type="range"] { width: 100%; accent-color: var(--accent); }
input[type="range"]:focus-visible { outline: 2px solid var(--focus); outline-offset: 4px; }
.scale-labels { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); }
ul.sites { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s2); }
ul.sites li { display: flex; justify-content: space-between; align-items: center; gap: var(--s2); font-size: 13px; }
.check { display: flex; align-items: center; gap: var(--s2); font-size: 13px; cursor: pointer; }
.check input { accent-color: var(--accent); width: 16px; height: 16px; }
.check input:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
footer { padding: 12px var(--s3); border-top: 1px solid var(--border); font-size: 12px; color: var(--muted); }
`;
