![Miaotu CAD plugin preview](preview.svg)

MIT-licensed, 100% offline DWG/DXF engineering plugin for DeepSeek Harness (`dsh`), powered by the standalone local Rust engine `miaotu-cli` — **no AutoCAD, no ODA, no Python, and zero drawing bytes uploaded**.

## Key Capabilities

### 1. Interactive Right-Sidebar WebGL2 CAD Viewer

Click any local `.dwg`, `.dxf`, `.ncad`, or WeChat `.dwg..octet-stream` drawing in the DSH file tree to inspect it directly in the right sidebar, or open the standalone **CAD Preview** tab and enter a local path.

- **60 fps Binary Vector Tiles**: Paired with the default `miaotu-cli` `v1.0.5` resident session, the viewer renders uncompressed binary vector tiles directly in WebGL2. Pointer-anchored wheel zoom (up to `10,000×`), drag panning, **Blueprint / Paper** theme switching, and Show/Dim/Hide layer overrides update on the GPU without re-rendering on the host. Environments without WebGL2 and two-drawing diff views automatically use on-demand raster refinement (up to `2,048×`).
- **Sheet Navigation, Text Search & Layer Filtering**: Jump across detected sheets by number or title, search text strings across sheets with animated camera focus, and filter or override individual layer visibility by entity count.
- **BVH Snapping Measurement & Redline Vector PDF Delivery**: Measure point-to-point distance, polyline length, and polygon area with endpoint, midpoint, intersection, and nearest-point BVH snaps, then export categorized takeoffs to `.xlsx` or `.csv`. Draw redline clouds, arrows, and text notes on the canvas and export the current view, individual sheets, or the entire drawing to a `0`-raster true-vector PDF under `<dshHome>/exports/miaotu/` without modifying the source drawing.

### 2. 12 Deterministic Offline Tools + Built-in `miaotu-cad` Skill

Every count, coordinate, length, area, block attribute, and two-revision `f64` geometry diff is computed deterministically by the Rust engine as structured JSON, reserving PNG renders strictly for targeted visual verification (`read_image`):

| Tool                  | Engineering Responsibility                                               |
| --------------------- | ------------------------------------------------------------------------ |
| `miaotu_inspect`      | Magic-byte sniffing, DWG/DXF version/units/layout audit & Xref warnings  |
| `miaotu_sheets`       | Automatic multi-sheet frame detection, title candidates & aspect ratios  |
| `miaotu_layers`       | Per-layer visibility, color, entity count, exact total length & area     |
| `miaotu_search`       | Substring/regex text search with local SHX/TTF CJK & steel-symbol fonts  |
| `miaotu_blocks`       | Block frequencies plus `INSERT` / `ATTRIB` title-block & BOM extraction  |
| `miaotu_query`        | Exact `f64` spatial query by handle, world bbox, layer, or entity type   |
| `miaotu_diff`         | Two-revision `f64` geometry diff, sheet alignment & red/blue hotspot PNG |
| `miaotu_render`       | Cropped offscreen high-DPI PNG by drawing, sheet, world bbox, or handle  |
| `miaotu_export_pdf`   | True-vector PDF (`raster_images: 0`) in Paper/Mono/Original with markups |
| `miaotu_export_table` | Detail + category-summary `.xlsx` or formula-safe UTF-8 BOM `.csv`       |
| `miaotu_batch`        | Concurrent read-only directory batching with `ctx.jobs` cancellation     |
| `miaotu_open`         | `miaotu://open` deep link handoff to center & highlight in Miaotu app    |

## Example Prompts

- **Drawing Audit & Sheet Index**: _"Inspect every drawing in `drawings/`, report any missing Xrefs and units first, extract all title-block attributes into a sheet-index Excel file, and cross-check fire-door block counts against the schedule."_
- **Revision Geometry Diff**: _"Compare `part-v1.dwg` and `part-v2.dwg`, show me the red/blue diff hotspots, then hide construction layers and export a monochrome vector PDF."_
- **MEP Takeoff & Redline**: _"Open `plan.dwg..octet-stream`, sum sprinkler pipe lengths by layer into an `.xlsx` table, and export a vector PDF with red revision clouds around every `FM-A` tag."_

## Offline Architecture & Boundaries

- **SHA-256 Verified CLI Bootstrap**: On first tool execution or viewer open, the plugin downloads the prebuilt `miaotu-cli` `v1.0.5` binary for **macOS Apple Silicon (`darwin-arm64`)**, **macOS Intel (`darwin-x64`)**, **Windows x64 (`win32-x64`)**, **Linux x64 (`linux-x64`)**, or **Linux ARM64 (`linux-arm64`, `glibc >= 2.28`)** from `https://miaotu.x3yun.com/releases/cli/v1.0.5/` (with GitHub Releases fallback) and enforces fail-closed **SHA-256** verification before caching under `<dshHome>/cache/miaotu-cli/`. Air-gapped environments can set a custom binary path in Settings or `MIAOTU_CLI_BIN`.
- **Read-Only Guarantee & Honest Limits**: Source DWG/DXF files are strictly read-only. Custom third-party CAD objects (such as Tangent/TArch entities) rely on stored `ProxyGraphics`; missing Xrefs and missing fonts surface explicit warnings on tool outputs and result cards; `miaotu_open` requires the optional Miaotu desktop app while all other 11 tools and the sidebar viewer run standalone.
