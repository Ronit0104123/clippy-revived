# Requirements — Clippy, Revived

**Category:** Kiroween hackathon, Resurrection (bring a dead technology back as an AI helper).

## Product summary

A Chrome extension (Manifest V3, TypeScript) that watches the active tab for signs the
user is stuck. It first asks lightly — "Looks tricky. Want help?" — and only if the user
has turned hints on for that site does it read the visible page context and send it to an
LLM. The LLM responds with a direct hint and 2–4 concrete steps. The user can ask for a
bigger hint, decline, snooze for 30 minutes, or never be asked again on this site.

## Permissions (mandatory minimum)

- `activeTab` — access the current tab only, when the user interacts.
- `storage` — store on/off state, snooze timestamps, per-host suppression.
- `scripting` — inject the context extractor on sites the user opted in to.
- **No broad host permissions.** Justification documented in README.
- Passive detection needs a content script running _before_ any user gesture, which
  `activeTab` cannot provide, so content scripts are declared for
  `leetcode.com/problems/*` and `youtube.com/watch*` (plus `localhost` for development).
- Manifest sets `"incognito": "not_allowed"`; the background also rejects any message
  whose `sender.tab.incognito` is true.
- The proxy sends CORS headers for the extension origin, so no host permission is
  needed for the proxy URL.

## Scope (current)

LeetCode problem pages (primary) and YouTube watch pages. Different sites need
different signals and settings, so articles and other sites are deferred; the detector
keeps the article config but the manifest does not match those sites.

Struggle on LeetCode is judged against a per-difficulty time budget
(docs/leetcode-budgets.md), with a Practice / Interview pace setting.

## Page types and struggle signals

| Page type                                     | Signals                                                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Coding problem (e.g. leetcode.com/problems/*) | Long idle with editor focused; repeated edits (keystroke bursts) with reverts; repeated failed runs (result toasts) |
| Article / blog                                | Returning to the same section (re-scroll > 3 times within 5 min); long dwell on one region                          |
| Video (e.g. youtube.com/watch*)               | Rewinding into the same ~30s segment > 3 times                                                                      |
| Generic fallback                              | Long idle + scroll jitter                                                                                           |

Classification: URL patterns confirmed by DOM probes (editor container, article body,
`<video>` element). Detection is local scoring only — **no LLM call on a site before the user
turns hints on there.**

## Consent and hint flow

Users don't want to be asked "want help?" every time; a screenshot to a chatbot is the
alternative. So consent is asked **once per site**, then hints are direct.

1. First struggle on a site → one-time card: what gets sent, the exact text behind a
   disclosure, **Turn on and show hint** / **Not now** / **Don't ask on this site**.
2. The opt-in is stored per host (`prefs.autoHosts`) and enforced by the background; a
   `hintRequest` from a host without it is refused (`no_consent`). Revocable in the popup.
3. Opted-in site + struggle → fetch the hint, then show it (no empty card, no questions).
4. Hint ladder: 1 nudge (what's wrong, no technique named) → 2 approach (technique and
   why) → 3 walkthrough (pseudocode-level; final code only when the user turned on code mode, which is off by default). Earlier hints are sent along
   so the next level adds something new.
5. **Chat (LeetCode only).** The user can open a chat about the current problem from the hint
   card or the popup. Same opt-in, gates and untrusted-data handling as hints. Every message
   re-sends the current code and run result so answers match what is on screen; the opt-in card
   and _What was sent_ say so. History stays in the page's memory and is cleared when the card
   closes. No full solutions unless code mode is on. Not available on YouTube.
6. Feedback: **Got it** (lowers the threshold slightly), **Too early** (raises it),
   **Not helpful**, **Snooze 30 min**.

## LLM usage policy

- OpenAI gpt-4o-mini via a tiny Cloudflare Worker proxy (key in Worker env vars only).
- Provider adapter: switching provider = changing model/endpoint in one place.
- Minimize tokens: opt-in gated, text-only (no screenshots), ~3–4k char cap.
- Proxy rate limit: 10 req/min/IP. Client-side cooldown after each hint.

## Security requirements (mandatory checklist)

- [ ] Never read or send password, payment, email or other sensitive fields.
- [ ] Never run in incognito tabs.
- [ ] Strict CSP; never `innerHTML` or `eval` with page or LLM text; render with
      `textContent` or sanitize.
- [ ] Validate every message between content script, background, and popup (zod).
- [ ] Treat all page text as untrusted; guard against prompt injection; LLM output is
      never executed, only rendered as text and schema-validated.
- [ ] API keys out of the extension; proxy only.
- [ ] Send the minimum text needed; show the user exactly what is sent.
- [ ] Clear on/off indicator (popup toggle + toolbar badge).
- [ ] Unit tests for the struggle detector and sensitive-field filtering.

## Non-goals

- No screenshots sent to the LLM (v1 is text-only).
- No LangChain or heavy LLM frameworks — a thin adapter.
- No reading of background (inactive) tabs.
