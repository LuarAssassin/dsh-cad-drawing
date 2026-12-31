![CAD Drawings plugin preview](preview.svg)

View, measure, annotate, and audit DWG/DXF engineering drawings directly in DeepSeek Harness's right sidebar with a 60 fps WebGL2 vector canvas, a live human-agent state bridge, `.dsh-cad/INDEX.md` workspace persistence, and 6 cohesive deterministic `cad_*` tools powered by a native Rust engine.

## What You Can Do

### 1. WebGL2 Vector Canvas & Live Human-Agent State Bridge

Click any local `.dwg`, `.dxf`, `.ncad`, or `.dwg..octet-stream` file in the file tree—or let the Agent call `cad_viewer`—to open a unified `dsh-resource://file/...` drawing tab in the right sidebar:

- **Live Bidirectional Sync**: The open drawing path, active layout/sheet, visible world `bbox`, `Shift+click/drag` picked entity `selectedHandles[]`, redline markups, and measurements sync automatically per session.
- **Zero-PNG WebGL2 First Frame & Background VRAM Hibernation**: Streams LOD0 binary vector tiles directly over `/api/miaotu/vector` (up to `10,000×` zoom, instant **Blueprint / Paper** theme and Show/Dim/Hide layer updates with zero host re-renders), keeping tabs mounted while releasing non-resident detail VBOs after 90s in the background.
- **Snapping Measurements, Redlines & `.dsh-cad/` Ledger**: Measure distance, polyline length, and polygon area with endpoint/midpoint/intersection/nearest snaps; draw cloud, arrow, and text markups; persist records automatically to `.dsh-cad/ledgers/` and `.dsh-cad/INDEX.md`, or export 0-bitmap vector PDFs and `.xlsx` / `.csv` schedules.

### 2. Cohesive 6-Tool `cad_*` Surface + `cad-drawing` Skill

All 6 `cad_*` tools work seamlessly across DSH Native, PTC `scoped-repl`, and external ACP agents, resolving relative paths against the session working directory:

| Tool           | Capability                                                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cad_viewer`   | Read or drive the right-sidebar WebGL2 CAD canvas (`file`, `sheet`, `bbox`, `handle`, named `highlights`, `marks`, optional `openDesktop`)                                                              |
| `cad_inspect`  | Inspect format, DWG/DXF version, units, layouts, bounds, Xref/font warnings, and `.dsh-cad` workspace status                                                                                            |
| `cad_query`    | Query hot in-memory drawing slices: `select = 'sheets' \| 'layers' \| 'blocks' \| 'texts' \| 'entities'`                                                                                                |
| `cad_audit`    | Run geometric & sheet-aligned revision diff (auto-matching `.dsh-cad/backups/` baseline when `baseFile` is omitted) and track audit issues                                                              |
| `cad_annotate` | Add, list, or clear persistent world-coordinate redline annotations in `.dsh-cad/ledgers/` with live canvas sync                                                                                        |
| `cad_export`   | Deliver targeted PNG crops (`kind='render'` with same-turn multimodal image attachment), 0-bitmap vector PDFs (`'pdf'`), `.xlsx`/`.csv` tables (`'table'`), or background directory batches (`'batch'`) |
