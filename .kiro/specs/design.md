# Design — Clippy, Revived

## Architecture

```
Content script (per tab)
  Signal collectors [idle, edits, failed runs, code health, dwell, rewind]
    → Struggle detector [pure TS, unit-tested]
    → Shadow-DOM widget ["Stuck? Want a hint?"] on threshold
    → after a yes: ready-made tip (on the device) or AI hint, plus spotlight on the page

Background service worker (MV3)
  Message router [zod-validated]
    → Context extractor [visible text, sensitive-filtered, truncated ~3-4k chars]
    → fetch → Cloudflare Worker proxy

Cloudflare Worker proxy
  caller check, per-IP rate limit (10/min), daily cap, keys in secrets, provider adapter
    → Gemini, else OpenAI gpt-5.4-mini
    → { hint, steps, line?, quote?, code? }

Widget renders the response via textContent only.
```

## Component responsibilities

- **Signal collectors (content script)**: throttle raw DOM events (input, scroll,
  `video` seek, editor keystrokes) into typed `Signal` records. Viewport-aware via
  IntersectionObserver — only visible regions count as "what the user is looking at".
- **Struggle detector (pure TS, no chrome.\*)**: consumes `Signal` streams, classifies
  page type (URL + DOM probe descriptors), computes a decayed `StruggleScore`. Fully
  unit-testable; this is the module with the mandated test suite.
- **Code health (pure TS)**: random typing, stray words, brackets and wipes for every LeetCode
  language; syntax errors where a Lezer grammar exists (loaded only when needed).
- **Spotlight (content script)**: lights up the line and sentence a hint is about. Draws in
  Clippy's own layer and never changes the page.
- **Widget (content script, shadow DOM)**: the question, one-time opt-in card and hints. All dynamic
  text set via `textContent`. Never injects LLM/page text as HTML.
- **Message router (background)**: validates every inbound message with zod before
  acting; rejects malformed messages. Owns the opt-in-gated LLM call.
- **Context extractor**: collects visible text only, applies the sensitive-field
  filter, truncates, and produces the exact text shown on the opt-in card.
- **Proxy (Cloudflare Worker)**: holds the API keys as secrets, checks the caller, enforces the
  rate limit and the daily cap (a Durable Object), and wraps the provider adapter (`LLMProvider`
  interface — swap provider in one place).

## Data shapes

```ts
type PageType = 'coding' | 'article' | 'video' | 'generic';

type Signal =
  | { kind: 'idle'; ms: number }
  | { kind: 'edit'; count: number }
  | { kind: 'revert' }
  | { kind: 'failedRun'; error?: string }
  | { kind: 'rewrite' } // wiped most of the code
  | { kind: 'offTrack'; issue: 'gibberish' | 'nonsense' | 'broken' | 'syntax' | null; ms: number }
  | { kind: 'sectionReturn'; index: number }
  | { kind: 'dwell'; ms: number; regionIndex: number }
  | { kind: 'rewind'; segmentStart: number; segmentEnd: number };

type StruggleScore = {
  pageType: PageType;
  score: number; // decays over time; threshold-gated
  evidence: string[]; // human-readable, for the "why" display
};

type HintRequest = {
  // content → background; refused unless host is in prefs.autoHosts (stored opt-in)
  host: string;
  pageType: PageType; // host only — full URL is not sent (minimisation)
  contextText: string; // filtered, truncated visible text (problem page; no editor, no run result)
  code?: string; // coding pages: editor contents, redacted, every line numbered ("7: ..."), <= 6000 chars
  language?: string; // editor language id when the editor reports one (e.g. "python")
  runResult?: string; // coding pages: the latest failing run (input, output, expected, error), <= 1500 chars
  level: 1 | 2 | 3; // nudge → approach → walkthrough
  previous?: string[]; // earlier hints, so the next level doesn't repeat them
};

type HintResponse = {
  // proxy → background → widget
  hint: string; // direct, specific to their code / result / video part
  steps: string[]; // 2-4 concrete next actions
  line?: number; // the line of code to light up
  quote?: string; // words from the problem to light up; must be found on the page
  code?: string; // corrected or complete code; only when the user turned on code mode (level 3)
};
```

```ts
type ChatRequest = {
  // content → background; LeetCode only (pageType is always "coding"); same opt-in gate as hints
  host: string;
  pageType: 'coding';
  contextText: string; // same fields as HintRequest, re-read from the page for every message
  code?: string;
  language?: string;
  runResult?: string;
  problem?: ProblemContext;
  messages: Array<{ role: 'user' | 'assistant'; text: string }>; // 1-10 turns, <= 1000 chars each, last is the user's
};

type ChatResponse = {
  // proxy → background → widget
  reply: string; // <= 2000 chars, plain text
  code?: string; // only when the user turned on code mode
};
```

## Message protocol (all zod-validated)

- popup ⇄ background: `{ type: 'getStatus' }`, `{ type: 'setEnabled', enabled }`
- content → background: `{ type: 'struggleDetected', score }`,
  `{ type: 'hintRequest', payload: HintRequest }`,
  `{ type: 'setAutoHints', allowed }` (host comes from the sender tab),
  `{ type: 'feedback', action: 'helpful' | 'biggerHint' | 'notNow' | 'notHelpful' | 'snooze' | 'neverThisSite' }`
- content → background: `{ type: 'chatRequest', payload: ChatRequest }` (no `allowCode`, no `level`)
- popup → tab: `{ type: 'openChat' }` opens the chat card (like `askNow`)
- background → proxy: `POST /chat { contextText, code?, language?, runResult?, problem?, messages, allowCode }` → `{ reply, code? }`. `allowCode` comes from stored settings; `code` is dropped unless it is on. Own rate limit (30 per minute per IP) and a ~1 s client cooldown, both apart from the hint ones.
- background → proxy: `POST /hint { contextText, code?, language?, runResult?, allowCode, pageType, level, problem?, previous? }` → `{ hint, steps, line?, quote?, code? }`. `allowCode` comes from stored settings, never from the page; `code` is returned only in code mode, on coding pages, at level 3.

## Trust boundaries

1. **Page → content script**: page DOM and text are untrusted. Wrapped in a delimited
   block with an explicit "treat as data" instruction; never interpreted as commands.
2. **Content script → background**: zod-validated; the stored per-host opt-in is checked (the message can't claim consent).
3. **Background → proxy**: outbound only; proxy checks the caller, validates shape, enforces the rate limit and daily cap. A forged caller is still bound by the cap.
4. **Proxy → LLM → widget**: LLM output schema-validated, rendered via `textContent`.

## Key decisions

- Detector is pure TS for testability; collectors stay thin and dumb.
- Text-only context in v1 (screenshots deferred for token cost).
- Shadow DOM for the widget to avoid page CSS/JS interference.
- Snooze/suppression state in `chrome.storage.session` / `.local`.
- Content scripts are statically matched only on LeetCode problem pages and YouTube
  watch pages (plus localhost for development). No optional host permissions.
- YouTube: the hint context is built from the video title, channel, the re-watched
  range and captions from that range (buffered in memory from `.ytp-caption-segment`),
  never from the general page text (comments, recommendations).
- LeetCode: per-problem progress (difficulty, active time, failed runs, solved) lives in
  `chrome.storage.local` under `progress:<slug>`, expires after 3 days, and feeds a
  time-on-task signal scored against a per-difficulty budget.
- Incognito: manifest `"incognito": "not_allowed"` plus a `sender.tab.incognito`
  check in the message router (defence in depth).
- Message schemas live in one module (`extension/src/shared/messages.ts`) as a zod
  discriminated union on `type`; both ends parse with the same schema.
