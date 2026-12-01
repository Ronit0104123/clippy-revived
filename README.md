# Clippy, Revived

Clippy is back — and this time it waits for permission.

A Chrome extension that notices when you're stuck on a LeetCode problem (runs that keep
failing, the same error twice, time well past what the difficulty warrants) or on a
YouTube video (rewinding the same part again and again).
It asks, lightly, **"Looks tricky. Want help?"** — and only if you say yes does it
read the visible page context and ask an LLM for one or two probing questions and a
handful of small, concrete steps. Built for the Kiroween hackathon, Resurrection
category (bringing a dead technology back as an AI helper).

Built with [Kiro](https://kiro.dev) — specs, steering, and agent hooks live in
[`.kiro/`](.kiro/) and are part of the repo on purpose.

## How it works

1. **Local detection only.** A content script watches failed runs, undo bursts and
   active time on the problem, and scores them against a budget for the problem's
   difficulty (Easy / Medium / Hard; see [docs/leetcode-budgets.md](docs/leetcode-budgets.md)).
   Nothing leaves your machine at this stage.
2. **Consent first.** When the score crosses a threshold, a small Clippy widget
   asks: _Looks tricky. Want help?_ — with **No thanks**, **Snooze 30 min**, and
   **Don't ask again on this site** alongside.
3. **You see exactly what is sent.** On yes, the extension extracts only visible
   page text (sensitive fields filtered out) and shows you the payload before it
   goes anywhere.
4. **A small answer.** gpt-4o-mini (via a rate-limited proxy) returns 1–2 probing
   questions and 3–5 small steps, plus a "bigger hint" button if you want more.

## Kiro features used

| Feature     | How                                                                         |
| ----------- | --------------------------------------------------------------------------- |
| Specs       | `.kiro/specs/` — requirements, design, and task-by-task execution plan      |
| Steering    | `.kiro/steering/` — security and code-style rules enforced across all edits |
| Agent hooks | `.kiro/hooks/` — lint + test run on save in `extension/`                    |
| MCP         | Not needed for this project (no external data sources required)             |

## Quick start

```bash
npm install
npm test            # extension + proxy unit and component tests
npm run lint
```

### 1. Run the hint proxy locally

```bash
cp proxy/.dev.vars.example proxy/.dev.vars   # then put your OpenAI key in it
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
and undo in the editor. Turn on _Settings → Show the detection overlay_ to watch the
score. `npm run replay -w @clippy/extension` replays a recorded session in the terminal.

To point the extension at a deployed proxy, set `PROXY_URL` in a repo-root `.env`
(see `.env.example`) before building.

## Project layout

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces connect and which files to read first.

| Path                       | What                                                                   |
| -------------------------- | ---------------------------------------------------------------------- |
| `extension/src/core`       | Pure logic: detector, classifier, context extraction, redaction, prefs |
| `extension/src/content`    | Signal collectors, on-page helper card, debug overlay                  |
| `extension/src/background` | Validated message router, proxy client, per-site opt-in                |
| `extension/src/popup`      | Popup UI (Home, What was sent, Settings)                               |
| `proxy/`                   | Cloudflare Worker: validation, rate limit, prompt, OpenAI adapter      |

## Permissions justification

| Permission  | Why                                                                    |
| ----------- | ---------------------------------------------------------------------- |
| `activeTab` | Read signals and visible text from the current tab only, after consent |
| `storage`   | On/off state, snooze timestamps, per-site suppression — all local      |
| `scripting` | Inject the context extractor on explicit user consent                  |

| Content-script matches | `leetcode.com/problems/*`, `youtube.com/watch*` (and `localhost` for development) — detection must run before any click, which `activeTab` can't do |

No broad host permissions granted at install. No `tabs`, no history access. Incognito
is disabled in the manifest.

## Data policy

- **Before you say yes:** zero network requests. Detection is entirely local.
- **After you say yes:** the visible page text and, on coding pages, the code in the
  editor (redacted, capped at 3,500 characters) are sent to the rate-limited proxy,
  which forwards them to gpt-4o-mini. The proxy logs no content.
- **You can audit it:** the card shows the exact text before sending, and the popup's
  _What was sent_ tab keeps the last request until the browser closes.
- **On YouTube** only the video title, channel, the time range you keep re-watching,
  captions from that part (if CC is on) and a short piece of the description are sent —
  never comments or recommendations. Captions are kept in memory only.
- **Never sent:** password, payment, email, and other sensitive fields; the full URL
  (only the host); incognito tabs are excluded entirely.
- **Control:** global on/off, snooze 30 min, and per-site "don't ask again".

## Libraries used (all open source)

| Library                       | License                          | Purpose                             |
| ----------------------------- | -------------------------------- | ----------------------------------- |
| TypeScript                    | Apache-2.0                       | Language                            |
| Vite                          | MIT                              | Build tool                          |
| @crxjs/vite-plugin            | MIT                              | Chrome extension bundling           |
| Vitest                        | MIT                              | Unit tests                          |
| zod                           | MIT                              | Message and LLM-response validation |
| ESLint / typescript-eslint    | MIT / BSD-2-Clause               | Linting                             |
| Prettier                      | MIT                              | Formatting                          |
| wrangler / Cloudflare Workers | Apache-2.0 / proprietary service | Proxy hosting                       |

## License

MIT — see [LICENSE](LICENSE).
