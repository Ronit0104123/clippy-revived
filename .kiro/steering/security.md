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
- Never run in incognito tabs: check `chrome.extension.isIncognito` context; the
  service worker must refuse hint requests from incognito sessions.

## Permissions & CSP

- Extension permissions are exactly: `activeTab`, `storage`, `scripting`. Adding any
  other permission requires updating the README justification first.
- Manifest CSP: no `unsafe-eval`; no remote code; scripts bundled locally.

## Message & trust boundaries

- Every message crossing content script ⇄ background ⇄ popup is validated with zod
  before use. Reject anything malformed.
- All page text is untrusted: wrap in a delimited block, instruct the model to treat
  it as data, and schema-validate the LLM response. LLM output is never executed.

## Secrets

- API keys live only in Cloudflare Worker secrets (`OPENAI_API_KEY`, `MODEL`) or a
  local `.env`/`.dev.vars` (gitignored). Never in source, commits, or logs.
- `.kiro/` is always committed; `.env` never is.
