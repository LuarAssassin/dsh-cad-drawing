# Architecture — `dsh-miaotu`

## 1. Module Boundaries

`dsh-miaotu` separates pure shared contracts, Node.js host execution, and browser client UI into three strictly enforced layers (checked by `bun run structure`):

- `src/shared/`: Pure runtime-agnostic TypeScript types (`cli-types.ts`, `types.ts`), JSON Schema whitelist validator (`schema-whitelist.ts`), and strict `miaotu://open` URI builder (`deep-link.ts`). Cannot import `node:*`, `src/host/`, `src/client/`, or `@deepseek-ai/*`.
- `src/typert/`: Zod-backed RPC contract (`TYPERT`, `TYPERT_REMOTE`, `TYPERT_INVOCATIONS`, `unwrapRemoteResult`) shared between host (`src/typert.host.ts`, `src/remote.ts`) and client (`src/client/index.tsx`).
- `src/host/`: Cordis host plugin services (`binary-manager.ts`, `cli-runner.ts`, `desktop-app.ts`, `settings.ts`, `rpc.ts`, `skill.ts`, `tools/`). Cannot import `src/client/` or `@deepseek-ai/*`.
- `src/client/`: Browser-only React 19 UI (`settings-page.tsx`, `result-card.tsx`, `tool-view.tsx`, `sidebar-preview.tsx`, `preview-bus.ts`, `i18n.ts`, `styles.ts`, `index.tsx`). Cannot import `node:*` or `src/host/`; external `@deepseek-ai/*` imports are mechanically restricted to `@deepseek-ai/dsh-client-ui-primitives/client`. Registers `plugins.bundle.config`, `sidebar.right.pane.tab`, and `tool.call.toolview` (all 12 `miaotu_*` tool keys).

## 2. Upgrade-Resilient Cordis Host Integration

- **Zero `@deepseek-ai/*` Runtime Dependencies**: `package.json` declares zero `dependencies` and zero `peerDependencies`. Host entry exports array-form `inject = ["dshHomePath"]` (Cordis v4 requires string arrays; object literals such as `{ optional: [...] }` are mechanically rejected by `bun run structure` and `check-package.mjs`), binds `tools` and `skills` reactively via `ctx.inject(["tools"], ...)` / `ctx.inject(["skills"], ...)`, and resolves all other host services dynamically via `readCtxService(ctx, key)`.
- **Host Typert Manifest & Gateway RPC**: `./typert` exports a `validateTypertManifest`-compliant host face (`face: "host"`, `schemas`, `invocations` array with Zod strict codecs, `model`), while `ctx.provide("miaotu", serviceWithTypert)` attaches `typertRemote` metadata and defers registration to `dsh-typert-loader` when `loader` is present. Client calls unwrap `{ ok: true, value }` responses cleanly.
- **Tool Schema Whitelist & Zod Validation**: All 12 tools expose strictly whitelisted JSON Schema keywords (`type`, `oneOf`, `properties`, `required`, `additionalProperties`, `items`, `enum`, `const`, `description`, `title`, `default`, `examples`). All numeric bounds, non-empty strings, hex handles, and cross-field constraints are validated with Zod inside `execute()`.
- **Cancellation & Process Hygiene**: `CliRunner` spawns `miaotu-cli` with `shell: false`, caps stdout size (`16 MiB`), binds `AbortSignal` to `SIGTERM` followed by `SIGKILL` after a short grace period, and propagates `AbortError` unchanged. `miaotu_batch` integrates with `ctx.jobs.start` using an independent job `AbortController` when `runInBackground: true` and falls back seamlessly to foreground execution otherwise.
- **Dual-Track Binary Bootstrap**: `BinaryManager` resolves `settings.customBinaryPath` -> `env.MIAOTU_CLI_BIN` -> `~/.dsh/cache/miaotu-cli/<version>/miaotu-cli[.exe]`. On cache miss, it downloads `SHA256SUMS.txt` and the platform binary from China primary CDN (`https://miaotu.x3yun.com/releases/cli/v<version>/`), falls back to GitHub Release, and enforces fail-closed SHA-256 verification before atomic installation.

## 3. Packaging, Verification & Compatibility Matrix

- `scripts/build.ts` bundles host ESM outputs (`dist/index.js`, `dist/remote.js`, `dist/typert.host.js`) and wraps the browser CJS client in `window.__ModuleLoader__.load({ id: "dsh-miaotu", ... })`, failing immediately if any disallowed external `require()` appears.
- `scripts/pack-verify.ts` + `scripts/check-package.mjs` pack a real npm tarball, unpack it into a clean temp directory, and verify every manifest export, Cordis patch, dynamic ESM import, client whitelist, locale bundle, Skill doc, and `640×360` pure-vector preview SVG.
- `.github/scripts/dsh_versions.py` + `scripts/verify-dsh-live.mjs` + `.github/workflows/check.yml` resolve the latest two published `@deepseek-ai/dsh` versions from npm, validate `./typert` against `dsh-typert-loader`, boot the real `web` profile host, and verify `dsh-miaotu` enters `ACTIVE` state with all 12 `miaotu_*` tools, `miaotu-cad` Skill, and `ctx.miaotu` RPC live.
