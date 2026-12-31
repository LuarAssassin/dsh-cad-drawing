# Architecture — `dsh-cad-drawing` (`v2.0`)

## 1. Domain Directory Layout & Mechanical Guardrails

`bun run structure` (`scripts/checks/source.ts` + `scripts/checks/capabilities.ts`) enforces zero comments, `<= 500` lines per file, zero `@deepseek-ai/*` runtime/peer dependencies, strict four-layer boundaries (`shared` / `typert` / `host` / `client`), sub-layer unidirectional DAGs, and system capability allowlists:

- **`src/shared/`**: Pure runtime-agnostic contracts (`cli-types.ts`, `ledger-types.ts`, `viewer-types.ts`, `types.ts`), DSH `dsh-resource://file/...` codec (`file-resource.ts`), lossless-JSON verifier (`lossless-json.ts`), `dsh-tools` JSON Schema keyword whitelist (`schema-whitelist.ts`), WebGL2 LOD planner & `MTV1` wire decoder (`vector-lod.ts`, `vector-wire.ts`), and `miaotu://open` deep-link validator (`deep-link.ts`).
- **`src/typert/`**: Compact 10-method `< 16 KB` JSON control-plane contract (`contract.ts`, `schemas.ts`, `ledger-schemas.ts`, `vector-schemas.ts`) with zero Base64 image payloads in `PluginStateSnapshot`.
- **`src/host/`** (6 domain subdirectories with enforced unidirectional DAG & capability allowlist):
  - `bootstrap/`: `binary-manager.ts`, `settings.ts` (`schemaVersion: 2` migration & empty host scope unshadowing), `desktop-app.ts`.
  - `workspace/`: `dsh-cad-store.ts`, `index-markdown.ts`, `atomic-fs.ts` (`.dsh-cad/` store, zero-footprint pure reads, `0o444` first-touch `backups/`, collision-free `ledgers/*.ledger.json`, 32-file / 64 MiB `renders/` LRU, external `<dshHome>/workspaces/<hash>/.dsh-cad/` fallback, mutex + `.tmp` atomic `.dsh-cad/INDEX.md`).
  - `kernel/`: `document-kernel.ts`, `document-kernel-queries.ts`, `document-kernel-ops.ts`, `kernel-daemon.ts`, `frame-protocol.ts`, `cli-runner.ts`, `search-rank.ts` (unified resident `miaotu-cli serve` protocol v2 hot memory with `realtime > foreground > background` priority queue, chunked zero-quadratic `FrameReader`, and `1.0.5` backward compatibility).
  - `bridge/`: `session-coordinator.ts` (per-session `bridgeRevision` cursor, `selectedHandles[]`, named `highlights[]`), `binary-routes.ts` (`GET /api/miaotu/vector` & `GET /api/miaotu/asset` owner-scoped binary streams), `rpc.ts`, `rpc-viewer-ops.ts`, `prompt-context.ts`, `skill.ts`, `session-cwd.ts`.
  - `exporters/`: `table-writer.ts`, `xlsx-xml.ts`, `zip-writer.ts`, `host-integrations.ts` (`ctx.attachments?.saveImages` same-turn image blocks & `present` deliverable events).
  - `tools/`: 6 self-contained vertical tools (`viewer.ts`, `inspect.ts`, `query.ts`, `audit.ts`, `annotate.ts`, `export.ts`).
  - _Capability allowlists_: `node:child_process` is restricted to `src/host/kernel/` and `src/host/bootstrap/desktop-app.ts`; `node:fs` write/mutation APIs are restricted to `src/host/{workspace,bootstrap,exporters}/`.
- **`src/client/`** (6 domain subdirectories + thin entry `src/client/index.tsx`):
  - `vector/`: Pure WebGL2 engine (`vector-gl.ts`, `vector-shaders.ts`, `vector-loader.ts`, `vector-renderer.ts`, `vector-viewport.ts`) with zero `react` or UI feature imports and background detail-tile VBO hibernation.
  - `canvas/`: `interactive-canvas.tsx`, `vector-surface.tsx`, `canvas-overlay.tsx`, `use-camera-focus.ts`, `use-viewport-refine.ts`, `use-canvas-tools.ts` (`Shift+click/drag` marquee entity picking).
  - `viewer/`: `sidebar-preview.tsx`, `use-drawing-session.ts`, `use-viewer-sync.ts`, `use-viewer-tools.ts`, `viewer-toolbar.tsx`, `viewer-panels.tsx`, `panel-{details,layers,search,measure,markup,export}.tsx`.
  - `cards/`: `result-card.tsx`, `tool-view.tsx` (supports all 28 current + legacy `cad_*` / `miaotu_*` historical toolviews).
  - `settings/`: `settings-page.tsx`, `settings-engine-section.tsx`.
  - `shell/`: `index.tsx` (`keepMounted: true`, unified `dsh-resource://file/...` opening via `openResourceIn` / `openResource`, per-session PTC `bridgeRevision` watcher), `remote-api.ts` (`0.4` `remote:miaotu` + `0.3` `remote.miaotu` dual compatibility), `asset-url.ts`, `preview-bus.ts`, `i18n.ts`.

## 2. Verification Gates

```sh
bun run format
bun run check
bun run build
bun run check:pack
bun run proof:ui
MIAOTU_CLI_BIN=/path/to/miaotu-cli MIAOTU_TEST_DWG=/path/to/sample.dxf node scripts/verify-dsh-live.mjs target/dsh-cad-drawing-2.1.1.tgz
```
