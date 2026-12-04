# Requirements — Clippy, Revived

**Category:** Kiroween hackathon, Resurrection (bring a dead technology back as an AI helper).

## Product summary

A Chrome extension (Manifest V3, TypeScript) that watches the active tab for signs the
user is stuck. It first asks — "Stuck? Want a hint?" — and shows nothing until the user says
yes. Small mistakes it can see by itself get a hint made on the device, with no LLM. Otherwise,
and only if the user has turned hints on for that site, it sends the visible page context to an
LLM, which replies with a hint and 2–4 concrete steps. The user can ask for a bigger hint,
decline, snooze for 30 minutes, or never be asked again on this site.

## Permissions (mandatory minimum)

- `activeTab` — access the current tab only, when the user interacts.
- `storage` — store on/off state, snooze timestamps, per-host suppression.
- `scripting` — inject the context extractor on sites the user opted in to.
- `sidePanel` — lets the user choose a side panel instead of the popup; grants no site access.
- **No broad host permissions.** Justification documented in README.
- Passive detection needs a content script running _before_ any user gesture, which
  `activeTab` cannot provide, so content scripts are declared for `leetcode.com/*` and
  `www.youtube.com/*` (plus `localhost` for development). Both sites move to a problem or video
  without loading a new page, so the script must already be there. It only does anything on
  `leetcode.com/problems/*` and `youtube.com/watch*`; elsewhere it stays silent.
- A tab that was open before Clippy was installed or updated has no script. Opening the popup
  adds it to that one tab through `activeTab` + `scripting`, so no reload is needed.
- Manifest sets `"incognito": "not_allowed"`; the background also rejects any message
  whose `sender.tab.incognito` is true.
- The proxy sends CORS headers for the extension origin, so no host permission is
  needed for the proxy URL.

## Scope (current)

LeetCode problem pages (primary) and YouTube watch pages. Different sites need
different signals and settings, so articles and other sites are deferred; the detector
keeps the article config but the manifest does not match those sites.

Struggle on LeetCode is judged against a per-difficulty time budget
(docs/leetcode-budgets.md), with a Practice / Interview / Custom setting. Custom is one time
for every problem (5 to 60 min): Clippy asks then, or sooner if runs keep failing or the code is clearly broken.

## Page types and struggle signals

| Page type                                     | Signals                                                                                                                                                                                         |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coding problem (e.g. leetcode.com/problems/*) | Long idle with editor focused; reverts; repeated failed runs; code wiped and started over; code that is clearly off track (random typing, words that do nothing, wrong brackets, syntax errors) |
| Article / blog                                | Returning to the same section (re-scroll > 3 times within 5 min); long dwell on one region                                                                                                      |
| Video (e.g. youtube.com/watch*)               | Rewinding into the same ~30s segment > 3 times                                                                                                                                                  |
| Generic fallback                              | Long idle + scroll jitter                                                                                                                                                                       |

Classification: URL patterns confirmed by DOM probes (editor container, article body,
`<video>` element). Detection is local scoring only — **no LLM call on a site before the user
turns hints on there.**

## Consent and hint flow

Permission to send is asked **once per site**. After that Clippy still asks before each hint it
offers, because the user may be about to solve it. Hints come first; answers only on request.

1. First struggle on a site → one-time card: what gets sent, the exact text behind a
   disclosure, **Turn on and show hint** / **Not now** / **Don't ask on this site**.
2. The opt-in is stored per host (`prefs.autoHosts`) and enforced by the background; a
   `hintRequest` from a host without it is refused (`no_consent`). Revocable in the popup.
3. Struggle later on → **Stuck? Want a hint?** It takes no focus, so typing can't answer it.
   Only **Yes** goes on: a ready-made tip if the code itself shows the problem (nothing sent),
   else the first AI hint. The side button and the popup skip the question: they are a yes.
   A ready-made tip says where to look; the fix stays behind **Show the fix**.
4. Hint ladder: 1 nudge (where to look, no fix and no technique named) → 2 approach (technique and
   why) → 3 walkthrough (pseudocode-level; final code only when the user turned on code mode, which is off by default). Earlier hints are sent along
   so the next level adds something new.
5. Feedback: **Got it** (lowers the threshold slightly), **Not now** (raises it),
   **Not helpful**, **Snooze**.
6. With a hint open, the line in the editor and the missed sentence in the problem are lit up.
   Every card says whether AI was used.
7. **Chat (LeetCode only).** The user can open a chat about the current problem from the hint
   card or the popup. Same opt-in, gates and untrusted-data handling as hints. Every message
   re-sends the current code and run result so answers match what is on screen; the opt-in card
   and _What was sent_ say so. History stays in the page's memory and is cleared when the card
   closes. No full solutions unless code mode is on. Not available on YouTube.

## LLM usage policy

- Gemini, or OpenAI gpt-5.4-mini when no Gemini key is set, via a tiny Cloudflare Worker proxy
  (keys in Worker secrets only).
- Provider adapter: switching provider = changing model/endpoint in one place.
- Minimize tokens: opt-in gated, text-only (no screenshots), ~3–4k char cap.
- Proxy limits: 10 requests/min per IP, and a daily cap on paid calls (in total and per network).
  Deployed, it refuses every caller until the extension ID list is set.
- Client-side cooldown after each hint.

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
