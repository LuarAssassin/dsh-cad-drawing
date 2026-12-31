---
name: cad-drawing
description: Use when the user works with CAD drawings, DWG/DXF blueprints, or the DSH sidebar CAD viewer (图纸、CAD、看图、施工图、图层、图框、算量、审图、图纸对比、导PDF/表格). Guides all 13 deterministic cad_* tools for structured CAD inspection, takeoff, diff, cropped rendering, and PDF/XLSX export. Do not use cua/screenshots for CAD drawings.
---

# CAD Drawing Engineering Workflow (`cad-drawing`)

All DWG/DXF parsing, quantity takeoff, geometric diffing, cropped rendering, and PDF/XLSX export run **locally on the user's machine** without uploading drawings to external services.

## Routing & Anti-Hallucination Rules

1. **Check the active sidebar viewer first — NEVER use Computer Use (`cua` / `cua_run_code`) on CAD drawings.**
   - DSH includes a built-in right-sidebar CAD viewer. When a drawing is open there, its path, layout, active sheet, hidden/dimmed layers, highlighted entity handle, visible viewport bbox, and any **redline markups (`cloud` / `arrow` / `text` world coordinates) or canvas measurements** appear automatically live per turn in runtime context and via `cad_viewer({})`.
   - Calling `cad_viewer({ file?, layout?, sheet?, bbox?, handle?, hideLayers?, dimLayers?, theme?, marks?, clearMarks?, appendMarks? })` automatically opens or focuses that session's right-sidebar viewer, highlights `handle` (echoing `highlighted_handle` and `highlighted_bounds`), and projects or clears live redline `marks` directly on the interactive canvas without overwriting another session's tab.
   - Every single-drawing `cad_*` tool (`cad_viewer`, `cad_inspect`, `cad_sheets`, `cad_layers`, `cad_search`, `cad_blocks`, `cad_query`, `cad_render`, `cad_export_pdf`, `cad_open_desktop`) allows omitting `file` to target the active open sidebar drawing directly, and relative paths passed to any `cad_*` tool resolve automatically against the session working directory.
   - Do **not** use `cad_*` tools on non-CAD source code, Office documents, or ordinary raster images.
2. **NEVER upload drawings** to external websites or third-party converters.
3. **NEVER estimate counts, lengths, areas, or coordinates by eyeballing a rendered PNG.** Every count, dimension, layer total, BOM quantity, and diff metric MUST come from `cad_*` structured outputs (`cad_layers`, `cad_blocks`, `cad_search`, `cad_query`, `cad_diff`).
4. **Always run `cad_inspect` FIRST** on every new drawing before calculating quantities or issuing review comments. Report any `missing_xrefs`, `missing_font_count > 0`, `truncated: true`, or unexpected `units` before proceeding.

## Standard 4-Stage Workflow

### Stage 1 — Active Viewer Check & Inspection Risk Gate

- If the user refers to "the drawing I opened" (`我打开的图纸` / `这张图`), read the active CAD runtime context or call `cad_viewer({})`; to open or focus a drawing in the right sidebar for the user, call `cad_viewer({ file, layout?, sheet?, bbox?, handle? })`.
- Call `cad_inspect({ file? })` (supports `.dwg`, `.dxf`, and `.dwg..octet-stream`).
- Verify `units`, `layouts`, `sheet_count`, `entity_count`, and risk diagnostics:
  - `missing_xrefs`: warn that external base drawings are missing so totals may be incomplete.
  - `missing_font_count > 0`: remind the user they can add local SHX/TTF font folders in CAD Drawings plugin settings.

### Stage 2 — Extract Structured Engineering Facts

Pick only the minimal `cad_*` tools needed:

- **Multi-sheet catalog & title blocks**: `cad_sheets` + `cad_blocks` (`includeInstances: true` extracts structured title-block attributes such as drawing number, title, material, scale, and revision).
- **Pipe / cable / wall quantity takeoff**: `cad_layers` (exact `total_length` and `closed_area` per layer).
- **Door / window / equipment BOM & text annotations**: `cad_blocks` + `cad_search` (decodes Chinese SHX text and GB/T 50105 steel symbols). Broad regex scans (`query: "."` or `".{2,}"`, `regex: true`) automatically rank Chinese and engineering annotations ahead of 1–2 character border grid labels (`1`–`10`, `A`–`H`) and return `next_offset` for pagination.
- **Spatial & entity geometry queries**: `cad_query` (filter by `handles`, `bbox`, `layers`, `kinds`, plus `nearTextRadius`).
- **Revision comparison**: `cad_diff` (`baseFile`, `revisedFile`, optional `alignSheets: true` returning `aligned_sheets` shift vectors, `tolerance`, and `renderOut` red/blue overlay PNG + `hotspots`).
- **Directory-scale batch work**: `cad_batch` (`inspect`, `search`, `sheets`, or `export-pdf`, with `runInBackground: true` when background jobs are available).

### Stage 3 — Cropped Visual Confirmation

- When visual context helps (interpreting a diff hotspot or checking spatial layout around an entity handle), call `cad_render` cropped to a `sheet`, `bbox`, or `handle` (omit `out` to save automatically to the render cache).
- Inspect the returned `out_path` PNG using `read_image`. Never substitute visual reading for structured counts or measurements.

### Stage 4 — Verifiable Delivery & Handoff

- **Vector review PDF**: `cad_export_pdf` (`mode: "all" | "sheets" | "view"`, `color: "paper" | "mono" | "color"`, optional world-coordinate `marks: [{ "kind": "cloud", "a": [1600, 1620], "b": [2050, 1900] }, { "kind": "arrow", "a": [2400, 2200], "b": [1990, 1850] }, { "kind": "text", "a": [2420, 2220], "text": "Check", "height": 60 }]` — identical to `cad_viewer` markups; `raster_images: 0`).
- **Schedule / BOM / takeoff spreadsheet**: `cad_export_table` (`format: "xlsx" | "csv"`, with any relational `records: [{ "category": "导线夹", "item": "Φ22 固定孔", "count": 15, "perimeter_mm": 1036.05, "area_mm2": 5686.95 }]`, multi-worksheet `sheets: [{ "name": "图纸目录", "records": [...] }]`, or canonical viewer measurement records).
- **In-app vs. external viewer handoff**:
  - Use `cad_viewer({ file?, sheet?, bbox?, handle?, hideLayers?, dimLayers?, marks?, clearMarks?, appendMarks? })` to display, focus, highlight an entity handle, or project live redline markups (`cloud` / `arrow` / `text`) inside DSH's built-in right-sidebar viewer.
  - Use `cad_open_desktop({ file?, layout?, sheet?, handle? })` only when the user wants to launch the external desktop CAD app (`miaotu://open`).
