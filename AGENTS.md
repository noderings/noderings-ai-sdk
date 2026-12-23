# Agent instructions

@noderings/ai-sdk provides Vercel AI SDK tools for NodeRings (marketplace search, virtual
machines, DNS, SSH keys): read-only by default, with tool approval for changes.

## Commands

Use Node.js 22 or later (the AI SDK 7 requires it) and run `npm ci` once. Biome is pinned
to 2.6.9.

| Task | Command |
| --- | --- |
| Full check (Biome, type check, unit tests) | `npm run check` |
| Lint only (Biome: lint, format and import order) | `npm run lint` |
| Lint one file | `npx biome check src/registry.ts` |
| Auto-fix lint and format | `npm run lint:fix` |
| Type check | `npm run typecheck` |
| One test file | `npx vitest run test/tools.test.ts` |
| Enable the pre-push hook | `npm run hooks` |

Run `npm run check` before you finish; it must pass and changes no files. CI also runs
`npm run build`, `npx publint --strict`, `npx attw --pack .`, 85 % coverage
(`npm run test:coverage`) and builds `examples/next`.

## Generated code

None. `api/openapi.json` is a copy of the public API spec that `test/fake-api.ts` checks
request paths against; Biome skips `api/`. Do not edit it by hand.

## Rules

- Never silence a check (nolint, eslint-disable, noqa, type: ignore, `as any`,
  rubocop:disable) to get green. Fix the cause. A suppression needs the specific rule
  name and a reason, for example
  `// biome-ignore lint/suspicious/noExplicitAny: each definition has its own input schema`.
  `any` is an error, and unused suppressions fail the lint.
- Do not loosen `tsconfig.json` (`strict`, `noUncheckedIndexedAccess`) or `biome.json`.
- Every write tool needs `confirm`, a dry-run path, an approval reason and tests that show
  no write request is sent without confirmation (see `CONTRIBUTING.md`).
- Conventional Commits; see `CONTRIBUTING.md`.
