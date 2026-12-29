# Design Brief — `dsh-miaotu` Native DSH Client UI (`v1.0.8`)

> Frozen `< 1` page UI/UX brief for the native DeepSeek Harness client surface (`dsh-miaotu`).

## 1. Visual Tone & Adaptive Dark/Light Tokens

- **Host-first semantics**: 92% neutral surface/border/label hierarchy via `--dsw-alias-*` tokens so every panel blends natively into DeepSeek Harness light and dark themes (no hardcoded light-only washes that glare in dark mode; use neutral `--dsw-alias-bg-module-platform` for stat blocks and transparent/token borders).
- **Display identity**: Both `locale/zh.json` and `locale/en.json` declare `meta.title` (`"秒图 CAD"` / `"Miaotu CAD"`) alongside `meta.name` so DSH's plugin list and header render the human brand title cleanly.
- **Single restrained signal color**: Swiss blueprint cobalt (`#2563EB` light / `#60A5FA` dark) reserved for the `M` brand mark, active sheet/theme selection, and at most one solid primary button per surface.
- **Semantic status accents only when factual**: Amber (`#D97706` / `#F59E0B`) exclusively for real diagnostics (`missing_xrefs`, `missing_font_count`, `truncated`); coral red (`#DC2626` / `#F87171`) for removed diff segments or hard errors.
- **Precision typography**: All numeric counters, zoom percentages, coordinates, handles, page counts, byte sizes, and SHA-256 digests use `font-variant-numeric: tabular-nums` and `var(--ds-font-family-code, ui-monospace, monospace)`.

## 2. Surfaces & Occam's Razor Budget (`modalDepth <= 1`)

- **Settings Page (`settings-page.tsx`)**: Single screen converged into 3 flat sections with hairline dividers (Offline Engine, Local SHX/TTF Fonts, Delivery & Desktop App). Engine metric block uses adaptive neutral host surface tokens; custom path & font inputs align cleanly with their trailing action buttons.
- **Chat Tool View (`tool-view.tsx` + `result-card.tsx`)**: Registered on real `tool.call.toolview` for all 12 `miaotu_*` tools (running capsule + collapsed KPI card + single-line amber diagnostics + max 2 actions: `Sidebar Preview` via `sidebarRight.openTab(kind)` and `Open in Miaotu`).
- **Interactive Right-Sidebar CAD Viewer (`sidebar-preview.tsx` + `interactive-canvas.tsx`)**:
  - Claims local `*.dwg`, `*.dxf`, `*.ncad`, and `*.dwg..octet-stream` files in DSH's file tree (`priority: "extension"`) AND remains openable as a standalone guide tab (`图纸预览` / `CAD Preview`) with an inline path opener.
  - **Canvas-first layout (`>= 68%` viewport area)**: Zero WebGPU dependency. With a vector-capable `miaotu-cli`, a zero-dependency WebGL2 renderer draws the CAD geometry natively from uncompressed binary tiles; otherwise the viewer uses `miaotu-cli` PNG renders. Both modes look the same and add no extra controls, chips or counters.
  - Wheel zoom keeps the cursor’s world point fixed. Drawings support 0.25×–10,000× in WebGL2 vector mode (0.25×–2,048× in refined raster mode, 0.25×–48× for static images) and diffs support 0.25×–12×. Drag to pan. The bottom controls show zoom out, percentage, zoom in, Fit and 1:1. Fit and double-click restore the base immediately without a host request.
  - The base stays visible beneath the detail image throughout a gesture. After motion stops, the viewer automatically sharpens areas that need more pixels. The status bar replaces the dimensions with a quiet progress label after 220 ms. Its size stays fixed, the toolbar remains usable and no overlay opens.
  - A theme or layer change retains the world center and zoom. In WebGL2 mode it repaints on the next frame without a host request; in raster mode it refreshes detail for the new appearance. A different drawing, layout or sheet opens at Fit. The interaction stays the same with a resident GPU session or the released single-command CLI.
  - The single scrollable toolbar keeps Open, theme, sheet, Search, Layers, Measure, Markup and Export PDF together. Copy Path and Open in Miaotu sit at the trailing edge. Each panel replaces the previous one. Escape returns to pan. Narrow panels keep an exposed canvas area for input.
  - Search shows text, layer and sheet with a position counter. A 240 ms camera movement centers the selection and an outlined translucent frame highlights it. Layer controls show a mutually exclusive Show, Dim or Hide state and support filtering and reset.
  - Measurements and redlines use a crosshair. Wheel zoom and middle-button or Shift/Alt drag remain available. Cyan glyphs identify snap types. A dimension pill follows the draft. The notebook separates lengths from areas by category and offers Excel and CSV.
  - Clouds, arrows and inline text appear immediately in blueprint red or paper red. Export switches to a range and palette panel with layer and mark counts. A result shows page count, raster count, size and the saved path. Small files download automatically and offer a repeat download action.

## 3. Motion, Accessibility & Verification

- Crisp `140ms` transitions respecting `prefers-reduced-motion`; `>= 36px` interactive hit targets; zero horizontal overflow (`scrollWidth <= clientWidth`).
- Verified in real Chrome against live `dsh web` (both light & dark themes, real DWG interactive preview render + zoom/pan + automatic detail refinement, zero console/page errors) plus `bun run check`, `bun run check:pack`, and `scripts/verify-dsh-live.mjs`.
