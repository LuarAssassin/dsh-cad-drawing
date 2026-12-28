# Design Brief — `dsh-miaotu` Native DSH Client UI (`v1.0.3`)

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
  - **Canvas-first layout (`>= 68%` viewport area)**: Zero WebGPU dependency (100% reliable in Chrome/Safari/DSH Web). Powered by `miaotu-cli` high-res PNG renders returned securely as base64 data URLs through Host RPC.
  - **Direct manipulation**: Cursor-centered wheel zoom (`0.25×`–`12×`), left-drag pan (`grab` / `grabbing`), double-click reset to Fit, plus floating compact bottom pill (`-` / `100%` / `+` / `Fit` / `1:1` / **`Re-render Crisp`** when zoomed `>= 2×` on a CAD drawing to resample the visible world `bbox` at full crispness!).
  - **Compact single-row header controls (`modalDepth <= 1`)**: Blueprint dark / Paper light theme toggle, sheet frame pills (`All / #0 / #1 ...` when multi-sheet), and inline collapsible layer drawer (single-level toggle, filter + hide/show checkboxes, never a nested modal), plus Copy Path & `Open in Miaotu` desktop handoff.

## 3. Motion, Accessibility & Verification

- Crisp `140ms` transitions respecting `prefers-reduced-motion`; `>= 36px` interactive hit targets; zero horizontal overflow (`scrollWidth <= clientWidth`).
- Verified in real Chrome against live `dsh web` (both light & dark themes, real DWG interactive preview render + zoom/pan + crisp bbox resample, zero console/page errors) plus `bun run check`, `bun run check:pack`, and `scripts/verify-dsh-live.mjs`.
