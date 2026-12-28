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

## 3. Interactive sidebar

The client registers the `dsh-miaotu:preview` kind with extension priority. File tabs read the local drawing from `useTabInfo().tab.navigation.address`. The standalone guide and result cards use `sidebarRight.openTab(kind)` and share the last delivered artifact. A file tab keeps its own selection. The resource parser decodes paths once and rejects remote hosts at both the tab and RPC boundaries.

The eleventh Typert invocation, `previewDrawing`, uses the same CLI resolver and font paths as the tools. It renders a 2048 × 1536 PNG by default. Independent inspection, sheet and layer queries allow partial results. The layer list shows up to 60 entries ranked by entity count and preserves source visibility. Theme, layer and crop changes reuse metadata. Only the most recent request can replace the active preview. The host retains up to eight completed PNGs under `<dshHome>/cache/miaotu-preview` and checks the eight-byte signature and 12 MiB limit before inlining PNG data. PDF previews carry summary fields only.

The client fits each image using a centered contain transform, then applies a scale and CSS pixel offsets. To render a crop it intersects the transformed image with the visible area, removes the pan and scale, and converts the remaining pixel fractions to the last CLI viewport with an inverted Y axis. The explicit crop and selected layout travel with the artifact so theme or layer changes can repeat that view. Only drawing renders can be resampled. Diff overlays keep both revisions intact during local pan and zoom.

## 4. Packaging, Verification & Compatibility Matrix

- `scripts/build.ts` bundles host ESM outputs (`dist/index.js`, `dist/remote.js`, `dist/typert.host.js`) and wraps the browser CJS client in `window.__ModuleLoader__.load({ id: "dsh-miaotu", ... })`, failing immediately if any disallowed external `require()` appears.
- `scripts/pack-verify.ts` + `scripts/check-package.mjs` pack a real npm tarball, unpack it into a clean temp directory, and verify every manifest export, Cordis patch, dynamic ESM import, client whitelist, locale bundle, Skill doc, and `640×360` pure-vector preview SVG.
- `.github/scripts/dsh_versions.py` + `scripts/verify-dsh-live.mjs` + `.github/workflows/check.yml` resolve the latest two published `@deepseek-ai/dsh` versions from npm, validate `./typert` against `dsh-typert-loader`, boot the real `web` profile host, and verify `dsh-miaotu` enters `ACTIVE` state with all 12 `miaotu_*` tools, `miaotu-cad` Skill, and `ctx.miaotu` RPC live.

### Local proof with a real DWG

Set `MIAOTU_CLI_BIN`, `MIAOTU_TEST_DWG` and `PLAYWRIGHT_MODULE` to absolute paths. The web proof uses the installed Google Chrome on macOS unless `CHROME_BIN` overrides it. It selects sheet 21 of the HVAC sample by default. Set `MIAOTU_TEST_SHEET` to another index for a different multi-sheet drawing.

```sh
mkdir -p target
npm pack --silent --pack-destination target
node scripts/verify-dsh-live.mjs target/dsh-miaotu-1.0.3.tgz
bun run proof:web target/dsh-miaotu-1.0.3.tgz
```

Both commands accept a DSH package root after the tarball. The host check validates the decoded PNG against the cached file. The web proof installs the tarball in a temporary profile, copies the drawing into an isolated workspace, opens it from the file tree, and checks zoom, drag, theme, sheet, layer, crop and reset actions. It writes four screenshots and `v103-web.json` under `target/proof/` and removes the temporary workspace.
