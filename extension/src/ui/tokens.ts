// Design tokens shared by the popup and the on-page card.
// Plain neutrals, one accent (teal) for on/progress states only. Text pairs ≥ 4.5:1.

export const TOKENS = `
  --accent: #0f766e;
  --accent-strong: #115e59;
  --accent-soft: #e6f4f2;
  --on-accent: #ffffff;
  --bg: #ffffff;
  --surface: #f6f6f6;
  --surface-2: #efefef;
  --raised: #ffffff;
  --track: #8e8e8e;
  --border: #e8e8e8;
  --border-strong: #d4d4d4;
  --text: #171717;
  --muted: #636363;           /* 6:1 on white */
  --danger: #b42318;
  --danger-soft: #fdecea;
  --warn: #b45309;
  --focus: #171717;
  --code-bg: #f6f6f6;
  --shadow: 0 8px 30px rgba(0,0,0,.10);
  --radius: 8px;
  --radius-xl: 14px;
  --s1: 4px; --s2: 8px; --s3: 16px; --s4: 24px;
  --t: 120ms ease;
  --font: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color-scheme: light;
`;

export const TOKENS_DARK = `
  --accent: #2dd4bf;
  --accent-strong: #5eead4;
  --accent-soft: #11302d;
  --on-accent: #062421;
  --bg: #181818;
  --surface: #212121;
  --surface-2: #2a2a2a;
  --raised: #3a3a3a;
  --track: #6b6b6b;
  --border: #2c2c2c;
  --border-strong: #404040;
  --text: #ececec;
  --muted: #a3a3a3;           /* 7:1 on --bg */
  --danger: #f97066;
  --danger-soft: #3a1d1b;
  --warn: #fbbf24;
  --focus: #ececec;
  --code-bg: #212121;
  --shadow: 0 8px 30px rgba(0,0,0,.45);
  color-scheme: dark;
`;

/** Styles for the structured "what is sent" view (shared by card and popup). */
export const CONTEXT_CSS = `
.ctx { display: grid; gap: var(--s2); }
.ctx-section { border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; background: var(--bg); }
.ctx-head {
  display: flex; align-items: center; justify-content: space-between; gap: var(--s2);
  padding: 6px 12px; background: var(--surface); border-bottom: 1px solid var(--border);
  font: 500 12px/1.4 var(--font); color: var(--muted);
}
.ctx-head .count { font-weight: 400; }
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
