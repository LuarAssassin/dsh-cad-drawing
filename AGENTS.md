# AGENTS.md — `dsh-cad-drawing`

Independent MIT-licensed DeepSeek Harness (`dsh`) CAD Drawings plugin repository (`dsh-cad-drawing`, formerly `dsh-miaotu`, powered locally by `miaotu-cli`).

## Collaboration Philosophy — First Principles, Efficiency & Quality First

1. **Ground Truth Over Guesswork**: Never assume how DSH works. Inspect real DSH runtime behavior (`systemPrompt` assembly, `output.render()` vs. canonical `value` across `standard` and `ptc` presets, session-scoped UI slots, tool registries) and validate with live runtime dumps and blind subagent evaluations.
2. **Design for LLM Attention & Information Theory**:
   - **Universal Domain Naming**: Expose intuitive, universal domain identifiers (`dsh-cad-drawing` package, `cad_*` tools, `cad-drawing` skill, `"CAD 图纸"` / `"CAD Drawings"` UI title) rather than opaque product/brand pinyin; reserve `miaotu` strictly for internal Typert RPC wire IDs, the `miaotu-cli` binary, and `miaotu://open` desktop handoff.
   - **Push + Pull UI State Awareness**: Synchronize each session's right-sidebar CAD viewer state to the host. Push concise active-drawing snapshots via `ctx.systemPrompt.context` (zero tokens when no drawing is open) and expose zero-argument `cad_viewer` pull/open control so the agent always sees what the user opened.
   - **Explicit Routing & Anti-CUA Boundaries**: Register a concise `ctx.systemPrompt.section` and trigger-contract skill description defining when to use `cad_*` and explicitly forbidding `cua` / `cua_run_code` screenshots on CAD drawings or the sidebar CAD viewer.
   - **ACP-Compatible Upfront Tool Registration & Session `cwd` Path Resolution**: Register all 13 `cad_*` tools upfront (~14 KB total serialized schema, well within ACP `eagerCatalogBytes = 32 KB` and zero overhead in `ptc` mode) so Native, PTC, and external ACP bridges (`dshteam_*`, `mcpToolsListChanged: "none"`) never hit `ACP_TEAM_TOOL_UNAVAILABLE`. Always resolve relative input/output paths against the session's `workingDirectory` (`exec.host?.cwd` -> `ctx.workingDirectory` -> `session.header.cwd`), never `process.cwd()`.
   - **Complete Model-Readable Outputs**: Because DSH `standard` mode sends only `output.render(args, value)` to the model, every tool's `output.render` must emit structured, bounded engineering records and full paths—never UI-only one-line summaries.
3. **Occam's Razor for Human UI**: Keep primary actions and key facts up front, move secondary technical diagnostics (versions, SHA-256, paths, bounds) into info popovers or collapsible advanced sections, and never claim "offline" inside an online DSH host (state local processing / no drawing upload instead).

## Non-Negotiable Engineering Guardrails

1. **Single Check Gate**: `bun run check` executes `dprint check && bun run structure && bun run typecheck && bun run lint && bun run test && bun run knip`.
2. **Zero Comments in Source**: `.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`, and `.css` files must contain zero `//` or `/* */` comments. Put design notes in [docs/architecture.md](docs/architecture.md) and [docs/design-brief.md](docs/design-brief.md).
3. **File Size Cap (`<= 400` lines)**: Split modules by responsibility before exceeding 400 lines.
4. **Zero Escape Hatches**: Ban `any`, `as unknown as`, `@ts-ignore` / `@ts-nocheck` / `@ts-expect-error`, `.skip` / `.only` / `xit` / `xtest`, and cross-layer imports.
5. **Upgrade-Resilient DSH Boundaries**:
   - Zero `@deepseek-ai/*` in `package.json` `dependencies` and `peerDependencies`.
   - Tool parameter & output JSON Schemas must only use the official `dsh-tools` keyword whitelist; enforce fine-grained rules with Zod inside `execute()`.
   - Client bundle (`dist/client.js`) must wrap CJS in `window.__ModuleLoader__.load({ id: "dsh-cad-drawing", ... })` and only reference `react` and `@deepseek-ai/dsh-client-ui-primitives/client` as external `require()` calls.
   - Localized plugin detail pages must stay wired via `meta.detail` in [locale/zh.json](locale/zh.json) (`docs/DETAIL.zh.md`, pure Chinese) and [locale/en.json](locale/en.json) (`docs/DETAIL.md`, pure English) with relative `preview.zh.svg` / `preview.svg` assets; custom binary routes must register through `ctx.connection.fetch.register` gated by opaque handle tokens.
   - Prebuilt `miaotu-cli` binaries cover 5 targets (`darwin-arm64`, `darwin-x64`, `win32-x64`, `linux-x64`, `linux-arm64`): Linux builds must target `glibc <= 2.28` (`cargo-zigbuild` `*-unknown-linux-gnu.2.28`, preserving dynamic `dlopen` for Vulkan/Mesa), `darwin-x64` cross-builds must carry an ad-hoc `codesign`, and all binaries must pass zero-private-path-leak checks before updating `SHA256SUMS.txt` on both `miaotu.x3yun.com` and GitHub Releases.
6. **Proof Before Done**: Run `bun run check`, `bun run build`, `bun run check:pack`, and `bun run proof:ui` with exit code `0`.

## Release & Distribution Workflow

1. **Bump Version Consistently**: Keep `DEFAULT_CLI_VERSION` unchanged unless `miaotu-cli` itself changes (so users do not redownload the binary). Update the plugin version in:
   - [package.json](package.json) (`version`)
   - [src/shared/types.ts](src/shared/types.ts) (`PLUGIN_VERSION`)
   - [test/plugin-host.test.ts](test/plugin-host.test.ts) (`PLUGIN_VERSION` assertion)
   - [scripts/verify-dsh-live.mjs](scripts/verify-dsh-live.mjs) (`state.pluginVersion` assertion)
   - [scripts/proof-dsh-web.mjs](scripts/proof-dsh-web.mjs) (`vX.Y.Z` / `vXYZ` proof markers)
   - [README.md](README.md), [docs/architecture.md](docs/architecture.md), and [docs/design-brief.md](docs/design-brief.md)
2. **Local Pre-Release Gate**: Run `bun run format`, `bun run check`, `bun run build`, `bun run check:pack`, `bun run proof:ui` (set `PLAYWRIGHT_MODULE` if Playwright lives outside `node_modules`), and `npm pack --silent --pack-destination target && node scripts/verify-dsh-live.mjs target/dsh-cad-drawing-<version>.tgz` (must report `fiberState: 2` / `ACTIVE` and `pluginVersion: "<version>"`).
3. **Publish via Tag (`v<version>`)**: Commit, create annotated tag `v<version>` matching `package.json`, and push `main` + `v<version>`. [.github/workflows/release.yml](.github/workflows/release.yml) runs the full check gate, publishes `dsh-cad-drawing` to `https://registry.npmjs.org/` with `--provenance --access public` (via `NPM_TOKEN` secret or npm OIDC Trusted Publishing), triggers `PUT https://registry-direct.npmmirror.com/dsh-cad-drawing/sync`, and creates the GitHub Release with `dsh-cad-drawing-<version>.tgz` without overwriting existing release assets.
4. **Verify Registry Promotion & DSH Auto-Update**:
   - Confirm `https://registry.npmjs.org/dsh-cad-drawing` promotes `dist-tags.latest` to `<version>` (npm staged publishing can take ~1–3 minutes); if `npmmirror` ran during the staged window, re-trigger `PUT https://registry-direct.npmmirror.com/dsh-cad-drawing/sync` once `latest` is live.
   - Verify in an isolated `DSH_HOME` profile installed with the previous npm version that `pluginManager.listVersions("dsh-cad-drawing")` lists `<version>` (`bundle: true`, compatible) and `pluginManager.updateBundle("dsh-cad-drawing", "<version>")` succeeds.
   - DSH Plugin Manager only enables automatic version checks (`bundle.update === "registry"`) for plugins installed by npm package name (`dsh-cad-drawing`), not `.tgz` URLs or `file:` paths; Electron `desktop` profiles are managed exclusively in the Desktop app UI.
5. **Sync Static Portal (`miaotu.x3yun.com`)**: Download the exact GitHub Release `dsh-cad-drawing-<version>.tgz` (do not re-pack separately so SHA-256 and `sizeBytes` stay byte-identical), update `releases/dsh-latest.json` and portal tests/build/proof, deploy **additively** (never `rsync --delete` over `releases/cli/` or prior archives; move the new `.tgz` into place before updating `dsh-latest.json`), and verify live HTTPS `200` + SHA-256 + non-regression on `releases/cli/` and `releases/latest.json`.

## Key Documents

- [README.md](README.md)
- [docs/architecture.md](docs/architecture.md)
- [docs/design-brief.md](docs/design-brief.md)
- [docs/SKILL.md](docs/SKILL.md)
