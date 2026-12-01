# Clippy, Revived

Clippy is back — and this time it waits for permission.

A Chrome extension that notices when you're stuck: a coding problem you keep failing,
an article section you've re-read three times, a video segment you keep rewinding.
It asks, lightly, **"Looks tricky. Want help?"** — and only if you say yes does it
read the visible page context and ask an LLM for one or two probing questions and a
handful of small, concrete steps. Built for the Kiroween hackathon, Resurrection
category (bringing a dead technology back as an AI helper).

Built with [Kiro](https://kiro.dev) — specs, steering, and agent hooks live in
[`.kiro/`](.kiro/) and are part of the repo on purpose.

## How it works

1. **Local detection only.** A content script collects lightweight signals (idle,
   edits, re-scrolls, rewinds) and a pure TypeScript struggle detector scores them.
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
git clone https://github.com/<you>/kiro-clippy
cd kiro-clippy
npm install
npm run lint
npm test
```

### Load the extension

```bash
npm run build -w @clippy/extension
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick
`extension/dist`. The toolbar badge shows **ON**/**OFF**; the popup toggles it.

> Deploying the Cloudflare Worker proxy arrives in Task 5.

## Permissions justification

| Permission  | Why                                                                    |
| ----------- | ---------------------------------------------------------------------- |
| `activeTab` | Read signals and visible text from the current tab only, after consent |
| `storage`   | On/off state, snooze timestamps, per-site suppression — all local      |
| `scripting` | Inject the context extractor on explicit user consent                  |

| Content-script matches | `leetcode.com/problems/*`, `youtube.com/watch*`, `localhost` only — detection must run before any click, which `activeTab` can't do |
| Optional host permissions | Any other site, granted one origin at a time from the popup, revocable |

No broad host permissions granted at install. No `tabs`, no history access. Incognito
is disabled in the manifest.

## Data policy

- **Before you say yes:** zero network requests. Detection is entirely local.
- **After you say yes:** the visible page text (sensitive fields removed, truncated
  to a few thousand characters) is sent once to our rate-limited proxy, which forwards
  it to gpt-4o-mini. The proxy keeps no logs of content.
- **You can audit it:** the widget shows the exact payload before sending, every time.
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
