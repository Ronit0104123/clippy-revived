# Steering — Code style (always apply)

- TypeScript, `strict: true`, `noUncheckedIndexedAccess`, `isolatedModules`
  (see tsconfig.base.json).
- **zod for all external data**: messages, LLM responses, proxy responses.
- Pure modules for logic that needs tests: the struggle detector, classifier,
  sensitive-field filter, and snooze/suppression store have **no `chrome.*` calls**;
  I/O wrappers are injected.
- LLM access goes through the `LLMProvider` adapter. No LangChain or other heavy
  LLM frameworks. Switching provider = changing the model/endpoint constant.
- Vitest for unit tests; test files sit next to the module or in `tests/`.
- Formatting: Prettier (single quotes, semicolons, 100 cols). Lint: ESLint +
  typescript-eslint + `no-eval`/`no-implied-eval` as errors.
- Names: `Signal`, `StruggleScore`, `HintRequest`, `HintResponse` per
  .kiro/specs/design.md — don't rename unilaterally.
- Commit messages: Conventional Commits — `feat(extension): …`, `fix(proxy): …`, `test: …`,
  `docs: …`, `chore: …`. Imperative, lowercase, ≤ 72 chars; one logical change per commit.
