# Design Brief — `dsh-cad-drawing` Native DSH Client UI (`v1.1.2`)

> Frozen `< 1` page UI/UX brief for the native DeepSeek Harness client surface (`dsh-cad-drawing`).

## 1. Visual Tone & Adaptive Dark/Light Tokens

- **Host-first semantics**: 92% neutral surface/border/label hierarchy via `--dsw-alias-*` tokens so every panel blends natively into DeepSeek Harness light and dark themes (no hardcoded light-only washes that glare in dark mode; use neutral `--dsw-alias-bg-module-platform` for secondary panels and transparent/token borders).
- **Display identity**: Both `locale/zh.json` and `locale/en.json` declare universal, capability-first titles (`meta.title` and `meta.name`: `"CAD 图纸"` / `"CAD Drawings"`) so DSH's plugin list, settings, and sidebar immediately communicate purpose without product-jargon friction. Never label surfaces as "offline" inside DSH.
- **Single restrained signal color**: Swiss blueprint cobalt (`#2563EB` light / `#60A5FA` dark) reserved for the CAD blueprint mark, active sheet/theme selection, and at most one solid primary button per surface.
- **Semantic status accents only when factual**: Amber (`#D97706` / `#F59E0B`) exclusively for real diagnostics (`missing_xrefs`, `missing_font_count`, `truncated`); coral red (`#DC2626` / `#F87171`) for removed diff segments or hard errors.
- **Precision typography**: Numeric counters, zoom percentages, coordinates, handles, page counts, byte sizes, and hashes use `font-variant-numeric: tabular-nums` and `var(--ds-font-family-code, ui-monospace, monospace)`.

## 2. Surfaces & Occam's Razor Hierarchy (`modalDepth <= 1`)

- **Important first, technical details on demand**: Every surface places user-facing tasks and preferences at the top/front and moves diagnostics or technical metadata (engine version, source, SHA-256, filesystem paths, entity/layer counts, viewport coordinates) into hover/click `i` info popovers or collapsible advanced sections.
- **Settings Page (`settings-page.tsx`)**: Single screen ordered by daily frequency across 3 flat sections:
  1. **Viewer & Export**: Default theme (`Blueprint` / `Paper`) and default PDF color (`Paper` / `Mono` / `Original`).
  2. **Local Font Directories**: SHX/TTF directory input + list.
  3. **Engine & Desktop App**: Compact single-row status for the CAD engine (with `i` popover for version, source, SHA-256, and binary path; download action only when not ready; collapsible `Advanced` section for custom binary path and recheck) and Miaotu Desktop (with `i` popover for path/install URL and inline copy-guide action when missing).
- **Chat Tool View (`tool-view.tsx` + `result-card.tsx`)**: Registered on `tool.call.toolview` for all 13 `cad_*` tools (plus legacy `miaotu_*` keys for replay). Shows a clean title header (no "Offline" badges or latency noise), concise KPI line, conditional amber engineering warnings, collapsible details, and at most 2 actions (`Sidebar Preview` and `Open in Desktop`).
- **Interactive Right-Sidebar CAD Viewer (`sidebar-preview.tsx` + `interactive-canvas.tsx`)**:
  - Claims local `*.dwg`, `*.dxf`, `*.ncad`, and `*.dwg..octet-stream` files in DSH's file tree (`priority: "extension"`) and remains openable as a standalone guide tab (`图纸预览` / `CAD Preview`).
  - **Canvas-first layout (`>= 68%` viewport area)**: Zero WebGPU dependency. Uses native WebGL2 vector tiles when supported, falling back transparently to refined PNG renders. Wheel zoom keeps the cursor's world point fixed (0.25×–10,000× vector, 0.25×–2,048× refined raster, 0.25×–48× static, 0.25×–12× diff). Bottom controls show only zoom out, percentage, zoom in, and Fit.
  - **Toolbar priority**: Core tools (`Open`, `Search`, `Layers`, `Measure`, `Markup`, `Export PDF`) lead; sheet selection uses inline buttons for ≤3 sheets and a single compact sheet selector dropdown for 4+ sheets; theme toggle sits beside it; `Copy Path` and `Open in Miaotu` stay at the trailing edge.
  - **Progressive disclosure in drawers & status bar**: Measurement actions, notebooks, and export buttons appear as points and records are created; markup undo/clear/count appear once marks exist; PDF export hides zero-count override rows and internal raster counters; the bottom status bar shows only drawing/sheet name, factual warnings, diff totals or sharpening indicator, and a trailing `i` info popover for path, units, entity/layer/sheet counts, and viewport bounds.

## 3. Motion, Accessibility & Verification

- Crisp `140ms` transitions respecting `prefers-reduced-motion`; `>= 36px` interactive hit targets (including `i` info buttons); zero horizontal overflow (`scrollWidth <= clientWidth`).
- Verified via `bun run check`, `bun run check:pack`, `bun run proof:ui` (light, dark, narrow), and real Chrome against live `dsh web`.
