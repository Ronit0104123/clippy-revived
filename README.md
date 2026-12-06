# Clippy, Revived

Clippy is back: it notices when you're stuck and gives you a hint before you ask.

A Chrome extension that notices when you're stuck on a LeetCode problem (runs that keep
failing, the same error twice, time well past what the difficulty warrants) or on a
YouTube video (rewinding the same part again and again).
When it sees you're stuck, it asks if you want a hint. Say yes and it points at your code, your failing test or
the part of the video you keep rewinding. On LeetCode it reads your code line by line,
traces it against the failing test, and points at the line to look at, without giving the fix away. If your code looks
right, it says so instead of inventing a bug. No screenshots and nothing to copy and paste.
You can ask for a stronger hint in two steps: nudge, then approach, then walkthrough.
It never sends anything from a site until you turn it on there once.

## How it works

1. **Local detection only.** A content script watches failed runs, undo bursts and
   active time on the problem, and scores them against a budget for the problem's
   difficulty (Easy / Medium / Hard; see [docs/leetcode-budgets.md](docs/leetcode-budgets.md)).
   Clippy reads your code as text, the whole file and not only the lines on screen, never a
   screenshot. Nothing leaves your machine at this stage.
2. **One opt-in per site.** The first time you're stuck on a site, Clippy shows what it
   would send (with the exact text one click away) and asks you to turn hints on there.
   The opt-in is stored in the background, and requests from sites without it are refused.
3. **It asks, then hints.** Next time you're stuck, Clippy asks "Want a hint?" and fetches one
   only after you say yes. Your code is sent with line numbers, next to your latest failing test, so the hint
   can say "line 7" and why. It also knows the time spent and the number of failed runs.
4. **A hint ladder.** _Nudge_ points at what's wrong without naming the technique.
   _Approach_ names it. _Walkthrough_ outlines the algorithm, but never the final code
   unless you turn on code mode (see below).
   **Not now**, **Not helpful** and **Snooze** tune how often it steps in.
5. **Ready-made tips.** Random typing, wrong brackets and syntax errors get an instant tip that
   names the line and what kind of thing to look for. The fix stays behind **Show the fix**. These are made on your device: no AI call, nothing sent.
6. **Shows you where.** With a hint open, Clippy lights up the line in your editor and, when you
   missed something, the sentence in the problem. It draws on top of the page and never changes it.
7. **Code mode (off by default).** If you'd rather be given the answer, turn on
   _Settings → Let Clippy write the solution_ in the popup. Nudge and Approach stay
   hints. The Walkthrough (level 3) then also includes the corrected code (or a complete
   solution if you have none) in a code block with a **Copy** button. It skips the learning
   step, so it is your call. Only the popup can change it; a page can't.
8. **Popup or side panel.** _Settings → Open Clippy as_ lets you keep Clippy in a side panel
   that stays open (and follows you as you switch tabs) instead of a popup that closes. It takes
   effect the next time you click the toolbar icon. Only the popup can change it; a page can't.
   In the side panel, **Get a hint** and **Chat with Clippy** open right there in the panel (no card
   on the page; the nudge Clippy raises by itself is still a small card on the page),
   and the cards that do appear on the page can be dragged by their header so they never block
   the editor.
9. **Chat with Clippy (LeetCode only).** Prefer to ask? Press **Chat with Clippy** on the hint
   card, or in the popup next to _Ask Clippy for a hint_. Ask things like "what is wrong with
   my loop?" and Clippy answers about your code as it is _right now_ (it re-reads your editor
   and latest failing test with every message), may ask a question back, and refers to lines.
   It never writes real code unless code mode is on, and then only when you ask for it. With
   code mode off it teaches with hints, questions and worked examples; only after you have sent 5
   messages and are still stuck may it describe the approach as pseudocode (plain steps, never code). The conversation lives in the page's memory and is dropped when you close the card.
10. **Mistake notes (on by default, on this computer only).** Every AI hint on a LeetCode problem
    becomes a revision note: the problem, the line the hint pointed at, the hint, and the failing
    test. When LeetCode later says **Accepted**, the note says solved. _Settings → Open notes_
    lists them, with what is due for review (1, 3, 7, then every 21 days). Pick a folder once,
    like your Obsidian vault, and Clippy also keeps Markdown files there:
    `Clippy/Mistakes.md` plus one file per problem in `Clippy/problems/`. Chrome lets it write
    to that folder only, and may ask you to allow it again after a restart. Notes are never sent.

## Languages

Clippy knows every language LeetCode offers. Hints work in all of them.

| What is checked on your device     | Languages                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| Syntax, brackets and random typing | Python, JavaScript, TypeScript, Java, C, C++, PHP, Rust, Go                   |
| Syntax and random typing           | Elixir                                                                        |
| Brackets and random typing         | C#, Kotlin, Swift, Dart, Scala, Racket, MySQL, SQL Server, Oracle, PostgreSQL |
| Random typing only                 | Ruby, Erlang, Bash                                                            |

Syntax checks need a reliable grammar, so the other languages don't have them yet.

## Quick start

```bash
npm install
npm test            # extension + proxy unit and component tests
npm run lint
```

### 1. Run the hint proxy locally

```bash
cp proxy/.dev.vars.example proxy/.dev.vars   # then put your Gemini key (GEMINI_API_KEY) in it
npm run dev -w @clippy/proxy                 # http://localhost:8787
```

### 2. Build and load the extension

```bash
npm run build -w @clippy/extension
```

Open `chrome://extensions`, enable **Developer mode**, **Load unpacked** → `extension/dist`.
After every rebuild, click the reload icon on the extension and reload open tabs.

### 3. Try it

```bash
npm run pages -w @clippy/extension          # mock pages on http://localhost:5180
```

Open `http://localhost:5180/coding.html`, press **Run** a few times (it fails on purpose)
and undo in the editor. Turn on _Settings → Advanced → Detection overlay_ to watch the
score. `npm run replay -w @clippy/extension` replays a recorded session in the terminal.

To point the extension at a deployed proxy, set `PROXY_URL` in a repo-root `.env`
(see `.env.example`) before building.

## Project layout

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces connect and which files to read first.

| Path                       | What                                                                        |
| -------------------------- | --------------------------------------------------------------------------- |
| `extension/src/core`       | Pure logic: detector, classifier, context extraction, redaction, prefs      |
| `extension/src/content`    | Signal collectors, on-page helper card, debug overlay                       |
| `extension/src/background` | Validated message router, proxy client, per-site opt-in                     |
| `extension/src/popup`      | Popup UI (one home screen; settings behind the gear)                        |
| `extension/src/notes`      | Mistake notes page: review list, every note, the notes folder               |
| `proxy/`                   | Cloudflare Worker: `/hint` and `/chat`, validation, limits, prompts, Gemini |

## Permissions justification

| Permission  | Why                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------- |
| `activeTab` | Read signals and visible text from the current tab only, after opt-in                       |
| `storage`   | On/off state, snooze timestamps, per-site suppression — all local                           |
| `scripting` | Inject the context extractor on sites the user opted in to                                  |
| `sidePanel` | Lets the user choose a persistent side panel instead of the popup; it grants no site access |

| Content-script matches | `leetcode.com/*`, `www.youtube.com/*` (and `localhost` for development). Detection must run before any click, which `activeTab` can't do. Both sites open a problem or video without loading a new page, so the script loads site-wide but only acts on `leetcode.com/problems/*` and `youtube.com/watch*` |

No broad host permissions granted at install. No `tabs`, no history access. Incognito
is disabled in the manifest.

## Data policy

- **Until you turn hints on for a site:** no network requests from that site. Detection is
  entirely local, including a check of the code in the editor. You can turn a site off at any time in the popup.
- **After that, when you're stuck:** the visible problem text (redacted, capped at 4,000
  characters) is sent to the proxy, which forwards it to Gemini (or to OpenAI
  when no Gemini key is set). On coding pages two more pieces go with it, each in its own
  field: the code in your editor, redacted, with line numbers and the editor's language
  (capped at 6,000 characters), and your latest failing test result: input, output,
  expected and error (capped at 1,500 characters). The request also says whether code
  mode is on. The proxy logs no content.
  To enforce its daily limit it keeps a count per network under a scrambled (salted hash) form of
  your IP address, wiped each day.
- **If you chat (LeetCode only):** each message you send goes with the conversation so far
  (the last 10 turns, 1,000 characters each) and, **every time**, your current code, latest
  failing test and the problem text, redacted exactly as for hints. There is no chat on
  YouTube. The chat history is kept in the page's memory only and is dropped when you close
  the card; the extension keeps nothing but the latest exchange for _What was sent_. Chat uses
  the same per-site opt-in as hints.
- **You can audit it:** the opt-in card shows the exact text, and the popup's
  _Settings → What was sent_ keeps the last request (a hint or a chat message, with the whole
  conversation that went with it) until the browser closes.
- **On YouTube** only the video title, channel, the time range you keep re-watching,
  captions from that part (if CC is on) and a short piece of the description are sent —
  never comments or recommendations. Captions are kept in memory only.
- **Never sent:** password, payment, email, and other sensitive fields; the full URL
  (only the host); incognito tabs are excluded entirely.
- **Code mode:** off unless you turn it on. When on, a level 3 hint or a chat reply can contain code. Your
  code is redacted exactly as before; the only change is what the model may write back, and
  the proxy drops any code it returns while the mode is off.
- **Mistake notes** stay on this computer: in Chrome's storage for the extension, and in the
  folder you picked, if you picked one. They are never sent. Turn them off in Settings.
- **Control:** global on/off, snooze 30 min, per-site "don't ask again", code mode, and notes.

## Libraries used (all open source)

| Library                       | License                          | Purpose                             |
| ----------------------------- | -------------------------------- | ----------------------------------- |
| TypeScript                    | Apache-2.0                       | Language                            |
| Vite                          | MIT                              | Build tool                          |
| @crxjs/vite-plugin            | MIT                              | Chrome extension bundling           |
| Vitest                        | MIT                              | Unit tests                          |
| Lezer parsers (@lezer/\*)     | MIT                              | Syntax checks on the device         |
| lezer-elixir                  | Apache-2.0                       | Elixir grammar                      |
| zod                           | MIT                              | Message and LLM-response validation |
| ESLint / typescript-eslint    | MIT / BSD-2-Clause               | Linting                             |
| Prettier                      | MIT                              | Formatting                          |
| wrangler / Cloudflare Workers | Apache-2.0 / proprietary service | Proxy hosting                       |

## License

MIT — see [LICENSE](LICENSE).
