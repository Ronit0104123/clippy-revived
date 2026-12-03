// Design tokens shared by the popup and the on-page card.
// One accent (teal), warm neutrals, 8px grid, 150ms transitions. Text pairs ≥ 4.5:1.

export const TOKENS = `
  --accent: #0f766e;          /* 5.5:1 on white */
  --accent-strong: #115e59;
  --accent-soft: #e6f4f2;
  --on-accent: #ffffff;
  --bg: #ffffff;
  --surface: #f7f7f5;
  --surface-2: #efefec;
  --border: #e3e3de;
  --border-strong: #cfcfc8;
  --text: #1c1c1a;
  --muted: #5c5c57;           /* 6.6:1 on white */
  --danger: #b42318;
  --danger-soft: #fdecea;
  --warn: #8a5a00;
  --warn-soft: #fdf3e1;
  --focus: #0f766e;
  --code-bg: #f4f4f1;
  --shadow: 0 1px 2px rgba(16,16,14,.06), 0 8px 24px rgba(16,16,14,.12), 0 24px 48px rgba(16,16,14,.08);
  --radius-sm: 6px;
  --radius: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;
  --s1: 4px; --s2: 8px; --s3: 16px; --s4: 24px;
  --t: 150ms ease;
  --font: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color-scheme: light;
`;

export const TOKENS_DARK = `
  --accent: #2dd4bf;
  --accent-strong: #5eead4;
  --accent-soft: #11302d;
  --on-accent: #062421;
  --bg: #18191b;
  --surface: #1f2023;
  --surface-2: #26272b;
  --border: #2f3135;
  --border-strong: #3d3f44;
  --text: #ececea;
  --muted: #a6a6a0;           /* 7:1 on --bg */
  --danger: #f97066;
  --danger-soft: #3a1d1b;
  --warn: #fdb022;
  --warn-soft: #33270f;
  --focus: #2dd4bf;
  --code-bg: #141517;
  --shadow: 0 1px 2px rgba(0,0,0,.4), 0 12px 32px rgba(0,0,0,.45);
  color-scheme: dark;
`;

/** Styles for the structured "what is sent" view (shared by card and popup). */
export const CONTEXT_CSS = `
.ctx { display: grid; gap: var(--s2); }
.ctx-section { border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; background: var(--bg); }
.ctx-head {
  display: flex; align-items: center; justify-content: space-between; gap: var(--s2);
  padding: 6px 12px; background: var(--surface); border-bottom: 1px solid var(--border);
  font: 600 11px/1.4 var(--font); letter-spacing: .04em; text-transform: uppercase; color: var(--muted);
}
.ctx-head .count { font-weight: 500; text-transform: none; letter-spacing: 0; }
.ctx-body {
  margin: 0; padding: var(--s2) 12px; max-height: 132px; overflow: auto;
  font: 13px/1.55 var(--font); color: var(--text); white-space: pre-wrap; overflow-wrap: anywhere;
  scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;
}
.ctx-body.code { font: 12px/1.6 var(--mono); background: var(--code-bg); white-space: pre; overflow-wrap: normal; }
.ctx-body:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
.ctx-title { font-weight: 600; }
.ctx-turn { margin: 0 0 6px; }
.ctx-turn:last-child { margin-bottom: 0; }
.ctx-note { margin: 0; font-size: 12px; color: var(--muted); }
.redacted {
  display: inline-block; padding: 0 6px; margin: 0 1px; border-radius: 4px;
  font: 600 11px/1.6 var(--font); background: var(--accent-soft); color: var(--accent-strong);
}
.truncated { color: var(--muted); font-style: italic; }
`;
