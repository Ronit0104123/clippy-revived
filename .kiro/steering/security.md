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

- Extension permissions are exactly: `activeTab`, `storage`, `scripting`. Adding any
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
- The proxy never trusts the model to follow the prompt: it drops `code` from any reply unless
  the request has `allowCode` on a coding page at level 3.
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

## Secrets

- API keys live only in Cloudflare Worker secrets (`GEMINI_API_KEY`, optional
  `GEMINI_MODEL`, and `OPENAI_API_KEY` as the fallback) or a local `.env`/`.dev.vars`
  (gitignored). The key goes in the
  `x-goog-api-key` header, never in a URL, body or log. Never in source, commits, or logs.
- `.kiro/` is always committed; `.env` never is.
