import { CONTEXT_CSS, TOKENS, TOKENS_DARK } from '../ui/tokens';

// One screen, one message, one button. Soft grey groups, no divider lines.
export const POPUP_CSS = `
:root { ${TOKENS} color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { ${TOKENS_DARK} } }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { width: 320px; max-height: 520px; background: var(--bg); color: var(--text); font: 14px/1.5 var(--font); }
p { margin: 0; }
${CONTEXT_CSS}

.app { display: flex; flex-direction: column; max-height: 520px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* ---------- header ---------- */
header { display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 8px 16px; }
h1 { margin: 0; font-size: 15px; font-weight: 600; }
.grow { flex: 1; }
.icon-btn {
  display: grid; place-items: center; flex: none; width: 32px; height: 32px; padding: 0; border: none; border-radius: 50%;
  background: none; color: var(--muted); cursor: pointer; transition: background var(--t), color var(--t);
}
.icon-btn:hover { background: var(--surface); color: var(--text); }
.icon-btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
header .icon-btn[data-focus="back"] { margin: 0 -4px 0 -8px; }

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

/* ---------- panels ---------- */
.panel {
  padding: 4px 16px 16px; overflow: auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s3); align-content: start;
  scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;
}
.block { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.block + .block { padding-top: 4px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.title { margin: 0; font-weight: 500; font-size: 14px; }
.hint { color: var(--muted); font-size: 13px; line-height: 1.45; }
.hint.center { text-align: center; }
.host { color: var(--muted); font-size: 12.5px; line-height: 1.4; }
h2 { margin: 0; font-size: 13px; font-weight: 500; }

/* hero */
.hero { display: grid; justify-items: center; gap: 6px; padding: 8px 8px 4px; text-align: center; }
.face {
  display: grid; place-items: center; width: 68px; height: 68px; margin-bottom: 8px; border-radius: 50%;
  background: var(--accent-soft); color: var(--accent-strong);
}
.asleep .face { background: var(--surface-2); color: var(--muted); }
.asleep .face .mascot-spark { display: none; }
.hero .hint { max-width: 250px; overflow-wrap: anywhere; }
.hero .btn.primary { width: 100%; height: 44px; margin-top: 12px; font-size: 15px; border-radius: 12px; }
.big { font-size: 18px; font-weight: 600; line-height: 1.3; letter-spacing: -.01em; overflow-wrap: anywhere; }
.status { display: grid; gap: 4px; }

/* rows */
.item { display: flex; align-items: center; gap: 12px; }
.item-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.quick { display: flex; justify-content: center; gap: 4px; flex-wrap: wrap; }
.nav {
  display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 12px 14px; border: none; border-radius: 12px;
  background: var(--surface); color: var(--text); font: 500 14px/1.4 var(--font); cursor: pointer; transition: background var(--t);
}
.nav svg { color: var(--muted); }
.nav:hover { background: var(--surface-2); }
.nav:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

/* progress */
.bar { height: 6px; border-radius: 3px; background: var(--border); }
.fill { height: 100%; border-radius: 3px; background: var(--accent); transition: width 300ms ease; }
.fill.hot { background: var(--warn); }
.problem { display: grid; gap: var(--s2); padding: 12px 14px; border-radius: 12px; background: var(--surface); }
.problem-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.difficulty { flex: none; font-size: 12.5px; color: var(--muted); }
.nums { font-size: 12.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
.solved { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; color: var(--muted); }
.solved svg { flex: none; margin-top: 2px; color: var(--accent); }

/* buttons */
button.btn, a.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  font: 500 13px/1 var(--font); cursor: pointer; border-radius: var(--radius); padding: 0 12px; height: 32px;
  background: var(--surface-2); color: var(--text); border: none; text-decoration: none; transition: background var(--t), opacity var(--t);
}
button.btn:hover { background: var(--border-strong); }
.btn:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.btn.primary, button.btn.primary:hover { background: var(--accent); color: var(--on-accent); }
.btn.primary:hover { opacity: .9; }
button.link {
  height: 30px; padding: 0 10px; border: none; border-radius: 8px; background: none; color: var(--muted);
  font: 500 12.5px/1 var(--font); cursor: pointer; transition: background var(--t), color var(--t);
}
button.link:hover { background: var(--surface); color: var(--text); }
button.link:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
button.btn.danger { color: var(--danger); }
button.btn.small { height: 28px; padding: 0 10px; font-size: 12.5px; }
button.btn:disabled { opacity: .5; cursor: not-allowed; }
.actions { display: flex; gap: var(--s2); flex-wrap: wrap; }

/* segmented radio */
.segmented { display: grid; grid-template-columns: repeat(3, 1fr); padding: 2px; border-radius: var(--radius); background: var(--surface-2); }
.segmented.two { grid-template-columns: 1fr 1fr; }
.minutes { display: flex; align-items: center; gap: 8px; margin-top: 10px; color: var(--text); }
.minutes input { width: 64px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-2); color: var(--text); font: inherit; }
.minutes input:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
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
.notice { padding: 0 16px 14px; }
.skeleton { height: 10px; border-radius: 5px; background: var(--surface-2); }
.skeleton + .skeleton { width: 60%; }

ul.sites { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
ul.sites li { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.site-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

footer { display: flex; align-items: center; justify-content: center; gap: 6px; padding: 0 16px 14px; font-size: 12px; color: var(--muted); }

/* ---------- hint (side panel) ---------- */
.who { font-size: 12px; color: var(--muted); }
.hint-text { font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
ol.steps { margin: 0; padding-left: 20px; display: grid; gap: 6px; overflow-wrap: anywhere; }
button.btn.quiet { background: none; color: var(--muted); }
button.btn.quiet:hover { background: var(--surface); color: var(--text); }

/* ---------- chat (side panel) ---------- */
.msgs { display: grid; gap: var(--s3); }
.msg { display: grid; gap: 2px; }
.msg .who { font-size: 12px; color: var(--muted); }
.msg .bubble { padding: 8px 12px; border-radius: var(--radius); background: var(--surface); overflow-wrap: anywhere; white-space: pre-wrap; }
.msg.user .bubble { background: var(--accent-soft); }
.code-block { display: grid; gap: 6px; margin-top: 6px; }
.code-block pre { margin: 0; padding: 10px 12px; overflow: auto; border-radius: var(--radius); background: var(--surface-2); font-size: 12.5px; }
.row.end { justify-content: flex-end; }
.composer { display: grid; gap: 8px; padding: 8px 16px 16px; }
.composer textarea {
  width: 100%; resize: none; padding: 10px 12px; border: 1px solid var(--border-strong); border-radius: var(--radius);
  background: var(--bg); color: var(--text); font: inherit;
}
.composer textarea:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }

/* ---------- side panel: fluid, full height ---------- */
body.side { width: auto; max-height: none; }
body.side .app { height: 100vh; max-height: none; max-width: 560px; margin: 0 auto; }
body.side header { flex: none; padding: 10px 20px; }
body.side .panel { flex: 1; min-height: 0; padding: 4px 20px 20px; }
body.side .hero .hint { max-width: none; }
body.side .composer { flex: none; padding: 8px 20px 20px; }
body.side footer { flex: none; padding: 0 20px 16px; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`;
