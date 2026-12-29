![CAD Drawings plugin preview](preview.svg)

View DWG/DXF engineering drawings right inside DeepSeek Harness's right sidebar without AutoCAD, and let AI automatically detect your open drawing to inspect sheets, search text, count quantities, compare revisions, and export vector PDF and Excel files. Drawings are parsed locally on your machine and kept strictly read-only.

## What You Can Do

### 1. View, Measure & Export in the Right Sidebar — Live AI Awareness

Click any local `.dwg`, `.dxf`, `.ncad`, or `.dwg..octet-stream` file in the file tree to open it directly in the right sidebar, or open the **CAD Viewer** tab and enter a local path.

- **Live Open-Drawing Awareness**: Whenever a drawing is open in the right sidebar, its path, active layout, sheet, hidden layers, and visible viewport bounds sync automatically to the session runtime context—so you can ask _"Can you see the drawing I opened?"_ or _"Sum pipe lengths on this drawing"_ without pasting file paths.
- **Smooth Drawing Navigation**: Pointer-anchored wheel zoom (up to `10,000×`), drag panning, double-click to fit, instant **Blueprint / Paper** theme switching, and multi-sheet navigation.
- **Cross-Sheet Search & Layer Controls**: Search text across sheets with animated focus highlighting; filter layers by name and set any layer to Show, Dim, or Hide.
- **Snapping Measurements & Marked Vector PDF**: Measure point-to-point distance, polyline length, and polygon area with endpoint, midpoint, intersection, and nearest-point snaps, then export categorized totals to `.xlsx` or `.csv`. Add redline clouds, arrows, and text notes and export the current view, sheets, or entire drawing to vector PDF under `<dshHome>/exports/miaotu/` without modifying the source file.

### 2. Example Prompts for AI

- **Ask About Your Open Drawing**: _"Check the drawing I currently have open for missing Xrefs or fonts, then sum sprinkler pipe lengths by layer into an Excel file."_
- **Audit & Sheet Index**: _"Inspect every drawing in `drawings/`, report any missing Xrefs and units first, extract title-block attributes into a sheet-index Excel file, and cross-check fire-door block counts against the schedule."_
- **Revision Comparison**: _"Compare `part-v1.dwg` and `part-v2.dwg`, generate a red/blue diff view, hide construction layers, and export a monochrome vector PDF."_

## 13 Deterministic `cad_*` Tools + `cad-drawing` Skill (Progressive Disclosure)

To keep non-CAD conversations lean, only `cad_viewer` and `cad_inspect` are exposed initially; opening a drawing in the sidebar, calling either entry tool, or loading `cad-drawing` automatically unlocks the full specialist toolkit. Counts, lengths, areas, block attributes, and geometry diffs are computed deterministically by the local engine rather than visual guesswork or desktop screenshots:

| Tool               | Capability                                                                            |
| ------------------ | ------------------------------------------------------------------------------------- |
| `cad_viewer`       | Read or open/focus a drawing in DSH's right-sidebar CAD viewer and unlock all tools   |
| `cad_inspect`      | Inspect file format, DWG/DXF version, units, layouts, bounds, and Xref/font warnings  |
| `cad_sheets`       | Detect multi-sheet frames, title-block names, dimensions, and world bounds            |
| `cad_layers`       | List per-layer visibility, entity count, exact total segment length, and closed area  |
| `cad_search`       | Substring/regex text search with local SHX/TTF CJK and steel-symbol decoding          |
| `cad_blocks`       | Count block placements and extract title-block, door/window, and equipment attributes |
| `cad_query`        | Query exact geometry lengths, areas, bounds, and nearby text by handle, box, or layer |
| `cad_diff`         | Compare two revisions, align sheets, cluster diff hotspots, and render red/blue PNGs  |
| `cad_render`       | Render targeted high-DPI PNG crops by sheet, world box, or handle for visual checks   |
| `cad_export_pdf`   | Export true-vector PDF (`0` raster images) in Paper, Mono, or Original with markups   |
| `cad_export_table` | Export detail + category-summary `.xlsx` workbooks or `.csv` takeoff tables           |
| `cad_batch`        | Process directories read-only in parallel with background job tracking and cancel     |
| `cad_open_desktop` | Hand off a drawing to an external desktop CAD viewer focused on a sheet or handle     |

## Local Engine & Boundaries

- **Automatic Engine Setup**: On first use, the plugin downloads and SHA-256 verifies the prebuilt `miaotu-cli` engine for macOS (Apple Silicon/Intel), Windows x64, or Linux (x64/ARM64) and caches it locally. Advanced users can specify a custom binary path in Settings or via `MIAOTU_CLI_BIN`.
- **Read-Only & Compatibility Notes**: Source DWG/DXF files are never modified or uploaded. Third-party custom entities (such as Tangent/TArch objects) rely on saved `ProxyGraphics`; missing Xrefs and fonts are surfaced directly in tool outputs and the viewer status bar; an external desktop CAD viewer is optional and does not affect the built-in sidebar viewer or the other 12 tools.
