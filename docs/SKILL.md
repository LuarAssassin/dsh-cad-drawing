---
name: miaotu-cad
description: Deterministic 100% offline DWG/DXF CAD engineering workflow using miaotu_* tools (inspect, sheets, layers, search, blocks, query, diff, render, export_pdf, export_table, batch, open).
---

# Miaotu CAD Engineering SOP (`miaotu-cad`)

All CAD reading, quantity takeoff, revision diffing, cropped rendering, and PDF/XLSX delivery run **100% locally via `miaotu-cli`** with zero file upload.

## Hard Anti-Hallucination & Privacy Rules

1. **NEVER upload drawings** to external services or invoke third-party web converters.
2. **NEVER estimate counts, lengths, areas, or coordinates by eyeballing a whole-sheet PNG.** Every count, dimension, layer total, BOM quantity, and diff metric MUST come from deterministic `miaotu_*` JSON outputs (`miaotu_layers`, `miaotu_blocks`, `miaotu_search`, `miaotu_query`, `miaotu_diff`).
3. **Always run `miaotu_inspect` FIRST** on every new drawing before calculating quantities or issuing review comments. Explicitly report any `missing_xrefs`, `missing_font_count > 0`, `truncated: true`, or unexpected `units` to the engineer before proceeding.

## Standard 4-Stage Deterministic Workflow

### Stage 1 — Inspect & Risk Gate

- Call `miaotu_inspect({ file })` first (supports `.dwg`, `.dxf`, and malformed WeChat `.dwg..octet-stream` files via magic-byte sniffing).
- Check `units`, `layouts`, `sheet_count`, `entity_count`, and `diagnostics`.
- If `diagnostics.missing_xrefs.length > 0`, warn that base drawings are missing so takeoff totals may be incomplete.
- If `diagnostics.missing_font_count > 0`, remind the user to add local SHX/TTF directories in `dsh-miaotu` settings.

### Stage 2 — Extract Exact Engineering Facts

Choose only the minimal deterministic tools needed:

- **Sheet catalog / multi-sheet split**: `miaotu_sheets` + `miaotu_blocks` (with `includeInstances: true` for title-block `ATTRIB` fields).
- **Pipe / cable / layer takeoff**: `miaotu_layers` (returns exact `total_length` and `closed_area` per layer).
- **Door/window/equipment BOM**: `miaotu_blocks` + `miaotu_search` (decodes Chinese SHX and GB/T 50105 `%%130-%%135` steel symbols) to cross-check schedules against placed instances.
- **Fine geometry & clearance checks**: `miaotu_query` (by `handles`, `bbox`, `layers`, `kinds`, plus `nearTextRadius`).
- **Revision comparison**: `miaotu_diff` (exact `f64` segment diff with optional `alignSheets: true`, `tolerance`, and `renderOut` red/blue overlay PNG + `hotspots`).
- **Directory-scale tasks (10–200 drawings)**: `miaotu_batch` (`inspect`, `search`, `sheets`, or `export-pdf`; supports background execution via `runInBackground: true` when host jobs are available).

### Stage 3 — Visual Microscope Only for Local Confirmation

- When visual context is needed (e.g., interpreting a diff hotspot or reading spatial layout around a handle), call `miaotu_render` cropped to a specific `sheet`, `bbox`, or `handle` with `padRatio` (default `0.35`).
- Inspect the rendered local PNG using the host's native `read_image` tool. Never substitute visual reading for deterministic counts.

### Stage 4 — Verifiable Delivery & Human Handoff

- **Vector review PDF with redlines**: `miaotu_export_pdf` (`mode: "all" | "sheets" | "view"`, `color: "paper" | "mono" | "color"`, optional `markupJson` for world-coordinate revision clouds/arrows/callouts; guarantees `raster_images: 0`).
- **Editable schedule / takeoff workbook**: `miaotu_export_table` (`format: "xlsx" | "csv"`).
- **Precision desktop handoff**: `miaotu_open({ path, layout, sheet, handle })` launches native Miaotu desktop viewer focused directly on the target handle or sheet. If `installed: false`, share the returned `https://miaotu.x3yun.com/INSTALL.md` link clearly.
