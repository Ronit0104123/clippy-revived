# Architecture

Clippy is a Chrome extension (Manifest V3) plus a small Cloudflare Worker. The extension
watches how you work on a LeetCode problem or a YouTube video, decides locally when you
seem stuck, and, on sites you have turned hints on for, sends a small redacted piece of
context (problem text and your code, or the video part you keep re-watching) to the
Worker, which asks an LLM for a direct hint.

## The four running pieces

```
 LeetCode / YouTube tab                    Extension (your browser)                     Cloudflare
┌──────────────────────────┐  messages  ┌──────────────────────────────┐   HTTPS    ┌──────────────┐
│ CONTENT SCRIPT           │──────────▶ │ BACKGROUND (service worker)  │──────────▶ │ PROXY        │──▶ Gemini
│ content/index.ts         │ ◀────────── │ background/index.ts          │ ◀────────── │ proxy/src    │
│  collectors → detector   │            │  router: validate + decide   │            │ key, limits  │
│  → helper card (widget)  │            │  storage: prefs, last sent   │            └──────────────┘
└──────────────────────────┘            └──────────────────────────────┘
             ▲  "what's happening?"                    ▲
             └───────────── POPUP (popup/main.ts → app.ts) ──┘  settings, status, what was sent
```

| Piece          | Runs                             | Lives for                                       | Entry file                          |
| -------------- | -------------------------------- | ----------------------------------------------- | ----------------------------------- |
| Content script | Inside each LeetCode tab         | Until the tab closes or reloads                 | `extension/src/content/index.ts`    |
| Background     | Chrome's extension process       | Seconds at a time; Chrome restarts it on demand | `extension/src/background/index.ts` |
| Popup          | When you click the toolbar icon  | Until it closes                                 | `extension/src/popup/main.ts`       |
| Side panel     | Same page, if chosen in settings | Until you close it; follows the active tab      | `extension/src/popup/side.html`     |
| Proxy          | Cloudflare edge                  | Per request                                     | `proxy/src/index.ts`                |

They never call each other's functions. They only exchange **messages**, and every
message is checked against a zod schema in `extension/src/shared/messages.ts`.

## Folder map

```
extension/src/
  core/        Pure logic. No chrome.* calls, so all of it is unit-tested in Node.
  content/     Runs in the page: collects signals, owns the helper card.
  background/  The gatekeeper: validates every message, stores settings, calls the proxy.
  popup/       Toolbar popup UI.
  notes/       Mistake notes page (opened from Settings): review list, every note, the notes folder.
  shared/      Things two or more pieces need: message schemas, send(), site list.
  ui/          Shared look: design tokens, icons, mascot, DOM helper, "what is sent" view.
proxy/src/     The Worker: request validation, caller check, limits, prompt, router, Gemini and OpenAI adapters.
```

## Three flows to know

### 1. Detecting that you're stuck (all local)

1. `content/index.ts` starts when Chrome loads a matching page (`manifest.config.ts`
   → `content_scripts`).
2. `content/collectors.ts` turns raw browser events into `Signal`s: keystrokes in the
   editor, Ctrl/Cmd+Z, "Wrong Answer" / "Accepted" appearing, idle time. Every 2 s it also passes the editor's code to `core/code-health.ts`,
   which checks on the device whether it is clearly off track. `core/languages.ts` lists every
   LeetCode language; those with a grammar load it through `content/parsers.ts` and are checked
   for syntax in `core/syntax.ts`.
3. `content/problem.ts` tracks the current LeetCode problem: difficulty badge, **active**
   time, failed runs, solved. Saved in `chrome.storage.local` so a reload keeps the clock.
   On YouTube, `content/video.ts` instead remembers which part you keep rewinding and
   buffers on-screen captions in memory.
4. Every second, signals go into `core/detector.ts`, which scores them against the
   time budget for that difficulty (`core/leetcode.ts`).
5. When `detector.shouldPrompt()` is true, `content/index.ts` calls `suggest()`, which only asks:
   - site opted in, or the code itself shows the problem → `widget.ask()`: "Stuck? Want a hint?"
     It takes no focus, so typing can't answer it.
   - otherwise → `widget.offer()`, the one-time card (what gets sent + exact text). It is the
     question too. **Turn on** sends `setAutoHints`; nothing else has left the browser.
6. After a yes, `help()` picks the help. The side button skips the question and starts here:
   - the code itself shows the problem (random typing, a line that does nothing, brackets that
     can't match, a syntax error) → `widget.tip()` shows a ready-made tip from `core/tips.ts`:
     where to look first, and the fix only after **Show the fix**. No request.
   - otherwise → `widget.deliver()` fetches the first (gentlest) hint and shows it.

`content/spotlight.ts` lights up the line and the sentence a hint is about (`line` and `quote` in the
reply), in Clippy's own layer. The quote must be found word for word on the page, or nothing is drawn.

### 2. Getting a hint

1. `core/extract.ts` builds the request. On LeetCode it returns three separate pieces:
   `text` (the visible problem page), `code` (the editor contents, one line at a time,
   redacted and then numbered `7: ...`; capped at `MAX_CODE_CHARS` = 6,000) and `runResult`
   (the panel around the latest "Wrong Answer"/"Runtime Error" line: input, output, expected,
   error; capped at 1,500). Monaco only renders the lines in view, so the real numbers are
   read from its gutter and gaps show as `…`. On YouTube, title, channel, the re-watched range
   and its captions (`buildVideoContext`). `core/redact.ts` removes emails, card numbers and
   keys, always before numbering.
2. The content script sends a `hintRequest` with a `level` (1 nudge, 2 approach,
   3 walkthrough) and the earlier hints, so the next level doesn't repeat them.
3. `background/router.ts` checks it (right sender, right host, not paused, **site in the
   stored `autoHosts` list**, cooldown), stores a copy for the popup's _Sent_ tab,
   and calls `background/proxy.ts`.
4. The Worker (`proxy/src/handler.ts`) validates, rate-limits, builds the prompt
   (`prompt.ts`; page text, code, run result and earlier hints each sit in their own fenced
   block, `<page_text>`, `<user_code>`, `<run_result>`, `<previous_hints>`, marked as untrusted
   data) and calls Gemini (`provider.ts`). For code the prompt tells the model to trace the
   code against the failing case, name the line, and say so when the code is correct.
   **Code mode** (`prefs.allowCode`, off by default, set only from the popup): the background
   adds `allowCode` to the request from stored settings, so a page can't ask for it. The
   proxy then swaps the "never write the full solution" rule for one that lets level 3 return
   `code`, offers the model a `code` field in its response schema, and strips `code` from any
   reply when the mode is off, the page isn't a coding problem, or the level isn't 3.
5. The reply is validated on the Worker **and** in the background, then the card renders
   it with `textContent` only.

### 3. Chatting (LeetCode only)

A conversation about the current problem. It reuses the hint pieces rather than copying them.

1. **Entry points:** the _Chat with Clippy_ button on the hint card (`widget.openChat()`), and
   the same button in the popup, which sends the tab an `openChat` message (like `askNow`).
   On a site that isn't opted in, the content script shows the normal one-time consent card
   first.
2. **History lives in `content/widget.ts` only**, in memory, and is dropped when the card closes
   (a late answer for a closed card is ignored). Nothing is stored.
3. For every message the widget re-reads the page (`getPreview()`), so the model always sees
   the **latest code and run result**, then calls `chat`. `content/index.ts` turns that into
   a `chatRequest`: `contextText`, `code`, `language`, `runResult`, the same `problem` stats as
   hints, and `messages` (the last 10 turns, at most 1,000 characters each, ending with the user).
4. `background/router.ts` applies **the same gate as hints** (`gate()`: right sender and host, not
   paused or snoozed, site in the stored `autoHosts`), plus a separate, shorter cooldown
   (`CHAT_COOLDOWN_MS`, about 1 s, stored apart from the hint one). `allowCode` is added **from
   stored settings** (`ChatRequestSchema` has no such field, so a page can't send one). The body
   is kept for _What was sent_ (`kind: 'chat'`) and posted to `/chat` by
   `background/proxy.ts`.
5. The Worker's `/chat` route (`proxy/src/handler.ts`) validates `ChatRequestSchema`, applies
   its **own rate limit** (`CHAT_RATE_LIMITER`, 30 per minute per IP, apart from the 10 per
   minute for hints), and calls `provider.chat()`. `prompt.ts` builds the system prompt (same
   tutor persona and untrusted-data rules, conversational, may ask a question back, refuses
   full solutions unless `allowCode`) and puts the page, run result and code, each in its
   fenced block, on the **last user turn**. Earlier turns are defused too, so a chat message
   can't close or forge `<user_code>` and friends. The reply is `{ reply, code? }`; `code` is
   only offered to the model when `allowCode` is on, and is dropped from the reply otherwise
   (in the provider, in the handler, and again in the background).
6. The widget renders messages with `textContent`; code goes in `<pre><code>` with a Copy button.
   The model's text is never executed or parsed as HTML.

Errors map the same way as for hints (provider 429 → 429, other upstream failures → 502, a
timeout → 502 `timeout`, no key → 503), and the card shows the same friendly messages inside
the chat.

## Read these first

| Priority | File                   | Why                                                         |
| -------- | ---------------------- | ----------------------------------------------------------- |
| 1        | `shared/messages.ts`   | The contract. Every message and data shape in one place.    |
| 2        | `background/router.ts` | What each message does and every security check. Short.     |
| 3        | `content/index.ts`     | How collectors, detector, problem tracker and card connect. |
| 4        | `core/detector.ts`     | When Clippy asks. The `CONFIGS` table holds the weights.    |
| 5        | `core/leetcode.ts`     | Difficulty → time budgets, active-time rules.               |
| 6        | `proxy/src/prompt.ts`  | What the model is told.                                     |

Skim once: `content/collectors.ts`, `content/problem.ts`, `core/extract.ts`,
`core/redact.ts`, `core/prefs.ts`, `proxy/src/handler.ts`.

Safe to skip until you change them: `content/widget.ts` and `popup/app.ts` (large but
mostly UI building), `ui/*`, `content/hud.ts`, `popup/styles.ts`, test files.

## Where to make common changes

| I want to…                    | Change                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Make Clippy ask sooner/later  | `CONFIGS.coding` in `core/detector.ts`, or `BUDGET_MIN` in `core/leetcode.ts`                                                   |
| Detect a new kind of struggle | Add a `Signal` in `core/signals.ts`, emit it in `content/collectors.ts`, score it in `core/detector.ts`                         |
| Add a setting                 | `core/prefs.ts` (stored shape) → a message in `shared/messages.ts` → a case in `background/router.ts` → UI in `popup/app.ts`    |
| Change what is sent           | `core/extract.ts` and `core/redact.ts` (both have tests); new fields go in `shared/messages.ts` **and** `proxy/src/schema.ts`   |
| Change what code mode allows  | `proxy/src/prompt.ts` (rules), `proxy/src/schema.ts` (`codeAllowedInReply`: where code may appear)                              |
| Change the hint style         | `proxy/src/prompt.ts`                                                                                                           |
| Change how chat answers       | `chatSystemPrompt` / `buildChatMessages` in `proxy/src/prompt.ts`; limits in `shared/messages.ts` **and** `proxy/src/schema.ts` |
| Change a rate limit           | `proxy/wrangler.toml` (`RATE_LIMITER`, `CHAT_RATE_LIMITER`); local fallbacks in `proxy/src/index.ts`                            |
| Swap the LLM provider         | `proxy/src/provider.ts` (implement `LLMProvider`: `hint` and `chat`)                                                            |
| Tune YouTube                  | Rewind rules in `CONFIGS.video` (`core/detector.ts`); what is sent in `buildVideoContext` (`core/extract.ts`)                   |
| Support another site          | Add its URL to `shared/sites.ts`, a classifier rule in `core/classifier.ts`, and collectors for its DOM                         |

## Rules the code follows

- **`core/` never touches `chrome.*`.** Anything Chrome-specific is passed in, which is
  why the logic is testable without a browser.
- **Validate at every boundary.** Messages, stored settings, proxy requests and model
  replies all go through zod.
- **Never render page or model text as HTML.** Use `el()` from `ui/dom.ts`, which only
  sets `textContent`.
- **A page can't change how Clippy opens.** `setDisplay` is popup-only in `ALLOWED_SENDERS`.
- **Side panel = same page, different frame.** `prefs.display` is `'popup'` or `'side'`.
  `background/index.ts` `applyDisplay()` (on start-up, install and any change to `prefs`)
  either clears the action popup and makes the icon open the side panel, or restores both. The
  `sidePanel` permission gives no access to any site. `popup/side.html` is the popup page with
  `<body class="side">`; `main.ts` then passes `layout: 'side'`, so the panel doesn't close
  itself after asking and re-reads the active tab every second.
- **The side panel's hint runs through the page too.** "Get a hint" in the panel sends the tab a
  `hintTurn` (level, and the earlier hints); the content script refuses unless Clippy is on and the
  site is turned on, re-reads the page, makes the same `hintRequest` as the hint card, lights up
  the line it points at, and hands the hint back. `hintFeedback` carries "Got it" / "Not helpful".
  Cards that Clippy raises by itself (the "Want a hint?" nudge) still appear on the page, because
  Chrome only lets an extension open its side panel from a click.
- **The side panel's chat still runs through the page.** The panel sends the tab a `chatTurn`
  message (the conversation so far); the content script re-reads the code, refuses unless Clippy
  is on and the site is turned on, and sends the same `chatRequest` as the chat card. So the
  background still sees a request from a page, with the opt-in and cooldown checks unchanged.
  The history lives in the panel's memory and is dropped when the tab changes. If the site is
  not turned on yet, the panel falls back to the page's one-time consent card.
- **The whole file is read, not a picture.** Clippy never takes a screenshot. The code is text:
  `core/extract.ts` reads it from the editor, and Monaco only draws the lines in view, so
  `content/page-code.iife.ts` (the one script that runs in the page's own world, LeetCode only) hands
  over the editor's full model when asked, via a DOM event and an attribute. If it is missing,
  Clippy falls back to the visible lines and marks the rest with "…". Either way the text is
  redacted, numbered and capped before it can leave the browser.
- **The side panel can't always read the tab's address**, so `TabState.href` (origin and path,
  no query) tells it which site it is on.
- **The page card can be dragged** by its header (`content/widget.ts`, `makeDraggable`). Its spot
  is kept in memory only, and is clamped to the window.
- **A page can't turn on code mode.** `allowCode` is not in `HintRequestSchema`, so a
  `hintRequest` that carries one is refused; only the popup can send `setAllowCode`.
- **A page can't turn on code mode for chat either.** `ChatRequestSchema` has no `allowCode`
  field; the background adds it from storage, and the proxy strips `code` from any chat reply
  unless it is on.
- **No network before opt-in.** Only `background/proxy.ts` makes requests, and only for
  a `hintRequest` or `chatRequest` from a host in the stored opt-in list. The message itself
  can't claim consent.
- **Chat is for LeetCode.** `ChatRequestSchema` accepts `pageType: 'coding'` only, and the
  popup offers the button on coding pages only.

Security rules every change must follow: [SECURITY.md](SECURITY.md).

### 4. Mistake notes (on this device only)

1. When a hint arrives on a LeetCode problem and `prefs.notes` is on, `content/index.ts` calls
   `recordHint()` (`content/notes.ts`). The note is built by `core/notes.ts` (pure: the problem,
   the hint, the line and its text from the code that was sent, the failing test) and saved in
   `chrome.storage.local` under `note:<slug>` by `shared/notes-store.ts`. When LeetCode later
   says Accepted, `recordSolved()` marks it solved. Notes never go through the background router
   and are never sent.
2. **Folder (optional).** The notes page (`notes/`, a tab, because Chrome closes the popup when a
   picker opens) lets the user pick a folder with `showDirectoryPicker`. The handle is kept in
   IndexedDB (`shared/notes-folder.ts`). Whenever a `note:` key changes, the background calls
   `syncFolder()`, which writes `Clippy/Mistakes.md` and `Clippy/problems/<slug>.md` if Chrome
   still grants access; the notes page catches up on open and asks again with **Allow** after a
   restart. Markdown text from the model is escaped (no HTML), code sits in fences longer than
   any backtick run inside it, and links are built from the slug only.
