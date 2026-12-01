# Tasks — Clippy, Revived

> Execute one at a time. Each task ends with a verifiable demo, then stop for review.

## Task 1: Repo scaffold + Kiro artifacts + security baseline ✅

- npm workspaces (extension / proxy / landing), MIT LICENSE, .gitignore (never .kiro),
  .env.example, ESLint (typescript-eslint) + Prettier, root scripts.
- .kiro specs (requirements, design, tasks), steering (security, code-style),
  on-save hook (lint + test in extension/).
- README with Kiro-features table, permissions justification, data policy.
- Local git init + initial commit (.kiro visible in `git ls-files`).
- Demo: `npm run lint` + `npm test` pass.

## Task 2: Extension skeleton with validated message bus ✅

- Vite + @crxjs/vite-plugin + TypeScript; manifest with activeTab/storage/scripting
  and strict CSP.
- Minimal popup (on/off + status), background service worker, content script stub.
- zod message schemas for popup ⇄ background ⇄ content; unit tests for validators.
- Demo: load unpacked, toggle works, validator tests green.

## Task 3: Struggle detector core (TDD) ✅

- Pure TS: Signal types, PageType classifier (URL + DOM probes), decayed scoring,
  thresholds per page type.
- Unit tests first: synthetic signal streams, classifier cases.
- Demo: detector suite green; Node script replays a recorded signal stream and
  prints the score timeline.

## Task 4: Content-script signal collectors + consent UI ✅

- Collectors: input-idle, editor keystrokes, scroll sampling, video seek/rewind;
  throttled, IntersectionObserver viewport awareness.
- Shadow-DOM widget: "Looks tricky. Want help?" with yes/no/snooze/never buttons;
  textContent only. Wire collectors → detector → widget (no LLM yet).
- Demo: idle on a local test page triggers the widget; decline/snooze suppresses it.

## Task 5: Context extraction, sensitive-field filter (TDD), proxy, first hint ✅

- Pure `extractContext()`: visible text, sensitive-field redaction, truncation.
  Test-first (passwords, emails, payment patterns, form values).
- "Review what will be sent" preview before dispatch.
- Cloudflare Worker proxy: OpenAI adapter, MODEL/key as secrets, per-IP rate limit.
- Background validates JSON response; widget renders questions + steps.
- Demo: full flow on a local mock coding-problem page; redaction tests green;
  rate limit returns 429 when hammered.

## Task 6: Feedback controls and state (mostly done: snooze, never-on-site, calibration, popup)

- Bigger hint (follow-up with prior context), snooze 30 min, never-ask-again per
  host, global on/off with toolbar badge + popup indicator.
- Unit tests for snooze/suppression store.
- Demo: each button changes future behavior; badge reflects state.

## Task 7: LeetCode integration

- Failed-run detection (result toasts), editor edit patterns, problem-page URL match.
- Threshold tuning from a real session.
- Demo: real leetcode.com stuck session triggers the flow.

## Task 8: Article + video signals

- Section-return and dwell scoring on articles; rewind-segment detection on video.
- Generic fallback signals.
- Demo: article re-reading and video rewinding each trigger the consent flow.

## Task 9: Hardening + security disclosure

- Prompt-injection tests; fuzz message validators; CSP audit; permissions audit.
- README: permissions justification, data-sent policy, library disclosure, license.
- Demo: injection suite green; security checklist complete.

## Task 10: Landing page

- Handcrafted HTML/CSS; hero, how-it-works (one idea per section), privacy stance,
  real demo clip + actual extension screenshot.
- One accent colour, system font stack. Deployed via GitHub Pages.
- Demo: page live with real copy.

## Task 11: Final polish and ship

- Insert demo clip, README "Kiro features used" table, verify no secrets in git
  history, tag release, final end-to-end judging demo.
