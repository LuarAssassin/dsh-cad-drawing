# AGENTS.md — `dsh-miaotu`

Independent MIT-licensed DeepSeek Harness (`dsh`) plugin repository for Miaotu CAD (`miaotu-cli`).

## Non-Negotiable Engineering Guardrails

1. **Single Check Gate**: `bun run check` executes `dprint check && bun run structure && bun run typecheck && bun run lint && bun run test && bun run knip`.
2. **Zero Comments in Source**: `.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`, and `.css` files must contain zero `//` or `/* */` comments. Put design notes in [docs/architecture.md](docs/architecture.md) and [docs/design-brief.md](docs/design-brief.md).
3. **File Size Cap (`<= 400` lines)**: Split modules by responsibility before exceeding 400 lines.
4. **Zero Escape Hatches**: Ban `any`, `as unknown as`, `@ts-ignore` / `@ts-nocheck` / `@ts-expect-error`, `.skip` / `.only` / `xit` / `xtest`, and cross-layer imports.
5. **Upgrade-Resilient DSH Boundaries**:
   - Zero `@deepseek-ai/*` in `package.json` `dependencies` and `peerDependencies`.
   - Tool parameter & output JSON Schemas must only use the official `dsh-tools` keyword whitelist; enforce fine-grained rules with Zod inside `execute()`.
   - Client bundle (`dist/client.js`) must wrap CJS in `window.__ModuleLoader__.load({ id: "dsh-miaotu", ... })` and only reference `react` and `@deepseek-ai/dsh-client-ui-primitives/client` as external `require()` calls.
6. **Proof Before Done**: Run `bun run check`, `bun run build`, `bun run check:pack`, and `bun run proof:ui` with exit code `0`.

## Key Documents

- [README.md](README.md)
- [docs/architecture.md](docs/architecture.md)
- [docs/design-brief.md](docs/design-brief.md)
- [docs/SKILL.md](docs/SKILL.md)
