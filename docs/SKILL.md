---
name: cad-drawing
description: Use when working with DWG/DXF/NCAD CAD drawings or the DSH right-sidebar WebGL2 CAD canvas (图纸、CAD、看图、施工图、图层、图框、算量、审图、红线批注、图纸对比、导PDF/表格). Orchestrates the 6 deterministic cad_* tools and `.dsh-cad/INDEX.md` workspace ledger. Never use cua screenshots for CAD drawings.
---

# CAD Drawing Engineering Workflow (`cad-drawing`)

All DWG/DXF parsing, entity & block queries, geometric diffing, redline annotation persistence, cropped rendering, and vector PDF / XLSX delivery run locally on the host machine via the native CAD engine and share one hot in-memory drawing session with the right-sidebar WebGL2 canvas.

## Core Principles & Routing Rules

1. **Bidirectional Human ↔ Agent Canvas Bridge — NEVER use `cua` / `cua_run_code` screenshots on CAD drawings.**
   - Whenever a drawing is open in the right-sidebar CAD viewer, its path, layout, active sheet, visible viewport `bbox`, user-selected entity handles (`selected_handles`), persistent redline annotations, and measurements appear live per turn in `cad:active-drawing` runtime context and via `cad_viewer({})`.
   - Every `cad_*` tool allows omitting `file` to target the active open viewer drawing directly; relative paths resolve against the session working directory.
   - Do not use `cad_*` tools on non-CAD source code, Office documents, or ordinary raster images.
2. **Deterministic Geometry Over Eyeballing**:
   - Never guess counts, lengths, areas, or coordinates by eyeballing a rendered PNG. Obtain exact geometric facts from `cad_inspect`, `cad_query`, and `cad_audit`; use cropped PNGs (`cad_export` with `kind: "render"`) for visual layout confirmation alongside multimodal reasoning.
3. **Empowering Progressive Composition (Native Calls & PTC `run_code`)**:
   - Call only the tools you need in any order—no artificial prerequisites. When orchestrating multi-sheet scans, multi-layer takeoffs, or batch filtering in DSH's `run_code` REPL, compose `await tools.cad_query(...)` loops directly in code and project highlight groups onto the user's canvas via `await tools.cad_viewer({ highlights: [...] })`.
4. **Workspace Persistence (`.dsh-cad/INDEX.md`)**:
   - Pure inspection and queries leave zero files on disk.
   - Persistent annotations (`cad_annotate`), audit issues (`cad_audit`), exports (`cad_export`), and first-touch `0o444` read-only original backups (`.dsh-cad/backups/`) are automatically indexed in `.dsh-cad/INDEX.md` inside the session workspace (or `<dshHome>/workspaces/<hash>/.dsh-cad/` for external/read-only folders).

## The 6 `cad_*` Engineering Tools

### 1. `cad_viewer` — Read or Drive the Right-Sidebar WebGL2 Canvas

- **Inspect human focus**: `cad_viewer({})` returns `open`, `file`, `layout`, `active_sheet`, `visible_bbox`, `selected_handles`, `selected_entities`, `highlights`, `marks`, and `measurements`.
- **Focus, highlight, or project**: `cad_viewer({ file?, layout?, sheet?, bbox?, handle?, highlights?: [{ name, color?, handles }], hideLayers?, dimLayers?, theme?, marks?, appendMarks?, clearMarks?, persistMarks?, openDesktop? })` opens or focuses the unified `dsh-resource://file/...` CAD tab (including from inside `run_code`) and optionally launches the local desktop companion (`openDesktop: true`).

### 2. `cad_inspect` — Drawing Metadata, Diagnostics & Ledger Status

- `cad_inspect({ file?, layout?, includeSheets? })` returns format (`DWG`/`DXF`/`NCAD`), `dwg_version`, `sha256`, `units`, `layouts`, world `bounds`, entity/layer/sheet/text/block counts, `workspace_state` (backup & ledger counts), and `diagnostics` (`missing_xrefs`, `missing_font_count`, `truncated`). Surface any missing XREFs or missing SHX/TTF fonts clearly to the user.

### 3. `cad_query` — Unified In-Memory CAD Query (`select`)

Query any slice of the hot drawing session via `select`:

- `select: "sheets"` — Detect sheet title-block frames (`index`, `title`, `bounds`, `width`, `height`, `entity_count`).
- `select: "layers"` — Exact per-layer `entity_count`, `total_length`, and `closed_area` (`onlyVisible?: true`).
- `select: "blocks"` — Block definitions, INSERT counts, attribute tags, and `includeInstances: true` coordinates/attributes (title blocks, doors/windows, equipment BOM).
- `select: "texts"` — Literal or `regex: true` engineering text & dimension search (`query`, `layers?`, `sheet?`, `offset?`, `limit?`), automatically ranking Chinese/engineering annotations ahead of short border grid labels.
- `select: "entities"` — Exact geometry & spatial lookup by `handles` (e.g. `selected_handles` from `cad_viewer`), `bbox`, `layers`, `kinds` (`LINE`, `LWPOLYLINE`, `CIRCLE`, `ARC`, `INSERT`, `DIMENSION`, `HATCH`), and `nearTextRadius`.

### 4. `cad_audit` — Precision Revision Diff & Persistent Audit Ledger

- **Dual-drawing geometric diff**: `cad_audit({ baseFile?, revisedFile?, alignSheets?: true, tolerance?, focusDiff?: true, renderOverlay?: true })` computes exact `added_segments`, `removed_segments`, `aligned_sheets` shift vectors, and changed `hotspots`. If `baseFile` is omitted and a `.dsh-cad/backups/` baseline exists, it automatically diffs against the original backup. Setting `renderOverlay: true` generates a diff PNG and attaches it directly to multimodal turns.
- **Persistent audit findings**: Pass `issues: [{ id?, severity: "error" | "warning" | "info", kind, summary, bbox?, handles?, status? }]` or `clearIssues: true` to persist review findings to `.dsh-cad/ledgers/` and `.dsh-cad/INDEX.md`.

### 5. `cad_annotate` — Persistent Non-Destructive Redline Ledger

- `cad_annotate({ file?, action?: "add" | "replace" | "remove" | "clear" | "list", layer?, marks?, markupJson?, linkedHandles?, removeIds?, focusViewer? })` stores world-coordinate `cloud`, `arrow`, and `text` redlines in `.dsh-cad/ledgers/*.ledger.json`, updates `.dsh-cad/INDEX.md`, and hot-syncs them onto the WebGL2 viewer without altering original DWG/DXF bytes.

### 6. `cad_export` — Cropped Render, Vector PDF, XLSX/CSV Table & Directory Batch

Select deliverable `kind`:

- `kind: "render"` — Crop a local PNG by `sheet`, `bbox`, or `handle` (`padRatio?`, `theme?`, `hideLayers?`, `dimLayers?`, `includeLedgerMarks?`). Stores in `.dsh-cad/renders/` (32-image / 64 MiB LRU) and attaches `{ type: "image" }` directly on multimodal routes.
- `kind: "pdf"` — 0-bitmap vector PDF (`mode: "all" | "sheets" | "view"`, `color: "paper" | "mono" | "color"`, automatic ledger redline overlay, `raster_images: 0`), recorded in `.dsh-cad/INDEX.md`.
- `kind: "table"` — Pure-Node `.xlsx` / `.csv` schedule, BOM, quantity takeoff, or `fromLedger: "measurements" | "annotations" | "issues" | "all"` export (`records`, multi-sheet `sheets`, or `inputJson`), recorded in `.dsh-cad/INDEX.md`.
- `kind: "batch"` — Multi-drawing directory batch (`targets`, `batchAction: "inspect" | "search" | "sheets" | "export-pdf"`, optional `runInBackground: true`).
