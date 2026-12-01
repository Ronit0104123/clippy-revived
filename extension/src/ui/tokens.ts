// Design tokens shared by the popup and the on-page card.
// One accent (teal), neutral greys, 8px grid, 150ms transitions. All text pairs ≥ 4.5:1.

export const TOKENS = `
  --accent: #0f766e;        /* 5.5:1 on white */
  --accent-strong: #115e59;
  --on-accent: #ffffff;
  --bg: #ffffff;
  --surface: #f6f6f4;
  --border: #dcdcd7;
  --text: #1c1c1a;
  --muted: #5c5c57;          /* 6.6:1 on white */
  --danger: #b42318;
  --warn: #8a5a00;
  --focus: #0f766e;
  --radius: 8px;
  --radius-lg: 12px;
  --s1: 4px; --s2: 8px; --s3: 16px; --s4: 24px;
  --t: 150ms ease;
  --font: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
`;

export const TOKENS_DARK = `
  --accent: #2dd4bf;
  --accent-strong: #5eead4;
  --on-accent: #0b2522;
  --bg: #18191b;
  --surface: #202124;
  --border: #34363a;
  --text: #ececea;
  --muted: #a6a6a0;          /* 7:1 on --bg */
  --danger: #f97066;
  --warn: #fdb022;
  --focus: #2dd4bf;
`;
