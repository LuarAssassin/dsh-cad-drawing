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
- **Cancellation & Process Hygiene**: `CliRunner` spawns `miaotu-cli` with `shell: false`, caps stdout size (18 MiB to accommodate a 12 MiB file in Base64 plus its envelope), binds `AbortSignal` to `SIGTERM` followed by `SIGKILL` after a short grace period, and propagates `AbortError` unchanged. `miaotu_batch` integrates with `ctx.jobs.start` using an independent job `AbortController` when `runInBackground: true` and falls back seamlessly to foreground execution otherwise.
- **Dual-Track Binary Bootstrap**: `BinaryManager` resolves `settings.customBinaryPath` -> `env.MIAOTU_CLI_BIN` -> `~/.dsh/cache/miaotu-cli/<version>/miaotu-cli[.exe]`. On cache miss, it downloads `SHA256SUMS.txt` and the platform binary from China primary CDN (`https://miaotu.x3yun.com/releases/cli/v<version>/`), falls back to GitHub Release, and enforces fail-closed SHA-256 verification before atomic installation.

## 3. Interactive sidebar

The client registers the `dsh-miaotu:preview` kind with extension priority. File tabs read the local drawing from `useTabInfo().tab.navigation.address`. The standalone guide and result cards use `sidebarRight.openTab(kind)` and share the last delivered artifact. A file tab keeps its own selection. The resource parser decodes paths once and rejects remote hosts at both the tab and RPC boundaries.

### Camera and automatic detail

The sidebar stores a base artifact for the drawing, layout and sheet. A separate, transient detail image can cover a smaller area of that same drawing. The camera stores a world center and CSS pixels per world unit. Both images have a top-left transform origin. Their positions and scales are calculated from the returned `viewport_bounds`, including the CLI’s 0.88 fit margin and inverted screen Y axis. Diff images and images without valid world bounds use local pixel coordinates and never request detail.

Wheel and button zoom settle for 180 ms. A drag cancels pending work until 120 ms after release. The planner compares the visible world area against the base and the existing detail at a device pixel ratio of 1–2. It requests 1.32 times the visible extent, tightening to 1.15 on large displays, and clips the request to the base. The longest edge is capped at 2400 pixels. The reuse test accounts for the achievable density after clipping, rounding, padding and the pixel cap. Detail swaps only after image decoding and checks of both the drawing and interaction generations. A failed request leaves the base usable.

### Preview execution

The 15 direct Typert invocations include `previewDrawing`. Its optional `requestKey` groups superseding work, defaulting to the resolved local drawing path. The RPC controller cancels older work in the same group. A `viewportOnly` request skips metadata and cannot replace the saved preview. The host keeps at most eight completed base PNGs under `<dshHome>/cache/miaotu-preview`. It checks PNG signatures and a 12 MiB size limit. A base preview defaults to 2048 × 1536 and lists all layers by entity count.

`RenderSessionPool` probes `version` once per resolved executable. A binary advertising `serve: true` accepts serialized newline-delimited JSON on local pipes. Initial loading uses `open` for inspection, sheets and layers followed by `render` on the same parsed drawing. The CLI keeps two recently used drawings and their GPU buffers. Camera motion updates uniforms and layer changes start from the drawing defaults. Detail PNGs arrive inline. Canceled inline responses are drained briefly so the warm session can be reused. Queued stale work is discarded. A broken process is retried once, idle children exit, and plugin disposal aborts jobs and terminates children.

The download remains pinned to CLI 1.0.1. For binaries without the capability, or with `MIAOTU_CLI_DISABLE_SERVE=1`, the host runs individual commands with the same abort signal. Independent metadata calls allow partial results. Temporary viewport PNGs are removed immediately after reading, including on errors and cancellation.

### Search, measurement and markup

The viewer adds four strict direct calls to the same Typert service. The host resolves local drawing paths, layout and configured fonts before sending drawing operations to the shared session. The client never parses the drawing.

- `searchDrawing` pages through `search` results. Text instances can share a handle, so the selected bounds and sheet identify the target. The camera interpolates center and logarithmic scale over 240 ms, or jumps immediately with reduced motion. The final frame schedules detail at once. A later selection supersedes a pending sheet change.
- `snapDrawing` sends the world pointer, tolerance of 12 CSS pixels divided by the camera scale, the four-mode mask and hidden layers to `snap`. Pointer moves settle for 30 ms. Point commits respect click order and discard stale replies after changes to the draft. A one-shot CLI returns a null hit and leaves free placement available.
- `exportDrawingPdf` passes visible world bounds for view mode, independent of the overscan used to refine pixels. Cloud, arrow and text geometry stays in world coordinates. The SVG overlay projects edits immediately. Rust applies the layer states and converts the same marks to vector paths for PDF. Each render or PDF request resets layer overrides, selection and markup before applying its own options.
- `exportMeasurements` forwards categorized records to the native table writer. The client computes segment lengths and uses a translated shoelace sum for stable area calculations at large coordinates. Each category has separate length, area and count totals. The notebook and marks belong to one drawing and layout and survive sheet, theme and layer changes.

The host chooses a unique sanitized output filename inside `<dshHome>/exports/miaotu/` with directory mode `0700`. Callers cannot choose an output path. The resident methods `export_pdf` and `export_table` write there and inline files up to 12 MiB. Single-command exports use `export-pdf` and `export-table`, read back bounded files, and remove temporary markup and record inputs in a finally block. The client revokes download URLs and keeps Copy Path available for larger files.

## 4. Packaging, Verification & Compatibility Matrix

- `scripts/build.ts` bundles host ESM outputs (`dist/index.js`, `dist/remote.js`, `dist/typert.host.js`) and wraps the browser CJS client in `window.__ModuleLoader__.load({ id: "dsh-miaotu", ... })`, failing immediately if any disallowed external `require()` appears.
- `scripts/pack-verify.ts` + `scripts/check-package.mjs` pack a real npm tarball, unpack it into a clean temp directory, and verify every manifest export, Cordis patch, dynamic ESM import, client whitelist, locale bundle, Skill doc, and `640×360` pure-vector preview SVG.
- `.github/scripts/dsh_versions.py` + `scripts/verify-dsh-live.mjs` + `.github/workflows/check.yml` resolve the latest two published `@deepseek-ai/dsh` versions from npm, validate `./typert` against `dsh-typert-loader`, boot the real `web` profile host, and verify `dsh-miaotu` enters `ACTIVE` state with all 12 `miaotu_*` tools, `miaotu-cad` Skill, and `ctx.miaotu` RPC live.

### Local proof with a real DWG

Set `MIAOTU_CLI_BIN`, `MIAOTU_TEST_DWG` and `PLAYWRIGHT_MODULE` to absolute paths. The web proof uses the installed Google Chrome on macOS unless `CHROME_BIN` overrides it. It selects sheet 21 of the HVAC sample by default. Set `MIAOTU_TEST_SHEET` to another index and `MIAOTU_TEST_QUERY` to a repeated visible text term (default `办公`) for another drawing. The XLSX check uses `unzip`.

```sh
mkdir -p target
npm pack --silent --pack-destination target
node scripts/verify-dsh-live.mjs target/dsh-miaotu-1.0.4.tgz
bun run proof:web target/dsh-miaotu-1.0.4.tgz
```

Both commands accept a DSH package root after the tarball. The host check validates the decoded PNG against the cached file. The web proof installs the tarball in a temporary profile, copies the drawing into an isolated workspace, opens it from the file tree, and counts preview RPCs during automatic sharpening, dragging, zoom-out and Fit. It checks camera stability across theme and layer changes, layout bounds and browser errors. It checks text centering, refinement, three-state layers, measurement, all three markup tools and downloads in both themes. Each download must match the saved file. It validates ZIP integrity and workbook entries and rejects PDF image objects. Repeat with the released CLI as `MIAOTU_CLI_BIN` for free-placement coverage. Screenshots and reports under `target/proof/` use a `-fallback` suffix for the single-command run. The temporary workspace is removed after each run.
