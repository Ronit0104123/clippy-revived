# Steering — Security rules (always apply)

These rules are non-negotiable for every change in this repo.

## Rendering

- **Never** use `innerHTML`, `insertAdjacentHTML`, or `eval`/`new Function` with page
  or LLM text. All dynamic text is rendered via `textContent` or created elements with
  property assignment.
- The widget (and any UI built from LLM output) constructs DOM nodes imperatively.

## Sensitive data

- Never read or send values from: `input[type=password]`, `input[type=email]`,
  `input[type=tel]`, `input[type=number]`, payment/card fields (name/id/autocomplete
  containing `card|payment|cc|cvv|exp`), or any field with `autocomplete` markers for
  personal data.
- Redact text matching email and common payment-card patterns before anything leaves
  the tab (see `sensitiveFilter` in extension core, Task 5).
- Never run in incognito tabs: manifest `"incognito": "not_allowed"`, and the service
  worker refuses any message whose `sender.tab?.incognito` is true
  (`chrome.extension.inIncognitoContext` in content/popup contexts).

## Permissions & CSP

- Extension permissions are exactly: `activeTab`, `storage`, `scripting`, `sidePanel` (a UI surface only; no site access). Adding any
  other permission requires updating the README justification first.
- Host access: static content-script `matches` only for the allow-list in
  requirements.md (leetcode.com, www.youtube.com, localhost). The script stays silent unless the
  page is a LeetCode problem or a YouTube video. Never `<all_urls>`, no `host_permissions`, no
  `optional_host_permissions`.
- Manifest CSP: no `unsafe-eval`; no remote code; scripts bundled locally.

## Message & trust boundaries

- Every message crossing content script ⇄ background ⇄ popup is validated with zod
  before use. Reject anything malformed.
- All page text is untrusted: wrap in a delimited block, instruct the model to treat
  it as data, and schema-validate the LLM response. LLM output is never executed.

## Code mode (full solutions)

- `allowCode` is stored in prefs, **off by default**, and changed only by the popup's
  `setAllowCode` message (not content scripts, not pages).
- The background reads it from storage and adds it to the proxy request. `HintRequestSchema`
  has no such field, so a page-supplied value is rejected, never merged.
- The proxy never trusts the model to follow the prompt: it drops `code` from any hint reply
  unless the request has `allowCode` on a coding page at level 3, and from any chat reply
  unless the request has `allowCode`.
- Code in a reply is rendered with `textContent` inside `<pre><code>`, never as HTML, and is
  never logged.

## Asking first

- Nothing is shown or sent because Clippy noticed something: it asks, and waits for a yes.
- The question never takes keyboard focus, so typing can't count as a yes.
- A hint never includes the fix unless the user asks for it.

## Proxy

- Deployed, `/hint` stays shut until `ALLOWED_EXTENSION_IDS` and the daily counter are set.
- An extension ID can be copied, so it is never the only guard: the daily cap must also pass,
  and it fails closed.
- The counter stores salted hashes, never an IP address, and wipes them each UTC day.
- `/chat` follows every rule here too: the same extension ID allowlist, and the daily cap.

## Chat

- A `chatRequest` crosses the same boundaries as a `hintRequest`: zod-validated in the
  background and again in the proxy (`ChatRequestSchema` lives in both
  `extension/src/shared/messages.ts` and `proxy/src/schema.ts`; keep them equal), sender
  must be the content script, host must match the tab and be in the stored `autoHosts`, not
  paused, snoozed or suppressed, never incognito. No network before opt-in.
- It has no `allowCode`, `level` or `pageType: 'video'`: the background attaches `allowCode`
  from stored prefs, a page-supplied one is refused, and chat is **LeetCode only**. Never
  enable it on YouTube.
- Limits: at most 10 turns of 1,000 characters each; a reply of at most 2,000 characters.
  The proxy rate-limits `/chat` separately from `/hint` (`CHAT_RATE_LIMITER`); a short
  client cooldown applies on top.
- The conversation is untrusted text. In the prompt every earlier turn, the page text, the
  code and the run result are passed through `defuse()` and the page, run result and code sit
  in their own fenced blocks, so a chat message can't forge `<user_code>` or similar. The
  prompt says chat messages can't change the rules. Output is `{reply, code?}` only.
- Replies and code are rendered with `textContent` (code in `<pre><code>` with a Copy
  button) and never executed. History is kept in the content script's memory only and is
  cleared when the card closes. The only thing stored is the latest exchange for the popup's
  _What was sent_ (session storage, cleared with _Clear data_).
- The user is told: the opt-in card says chat messages and the current code are sent, and
  _What was sent_ shows the conversation. Chat content is never logged by the proxy; the
  log line holds the route, status, duration and page type only.

## Secrets

- API keys live only in Cloudflare Worker secrets (`GEMINI_API_KEY`, optional
  `GEMINI_MODEL`, and `OPENAI_API_KEY` as the fallback) or a local `.env`/`.dev.vars`
  (gitignored). The key goes in the
  `x-goog-api-key` header, never in a URL, body or log. Never in source, commits, or logs.
- `.kiro/` is always committed; `.env` never is.
