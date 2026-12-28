# Design Brief — `dsh-miaotu` Native DSH Client UI

> Frozen `< 1` page UI/UX brief conforming to workspace `DESIGN.md` and `miaotu-cad/docs/dsh-plugin-spec.md`.

## 1. Visual Tone & Palette

- **Host-first semantics**: 92% neutral surface/border/label hierarchy via `--dsw-alias-*` tokens so the plugin blends natively into DeepSeek Harness light and dark themes.
- **Single restrained signal color**: Swiss blueprint cobalt (`#2563EB` light / `#60A5FA` dark) reserved for the `M` brand badge, active KPI focus, and at most one solid primary action button per surface.
- **Semantic status accents only when factual**: Amber (`#D97706` / `#F59E0B`) exclusively for real engineering diagnostics (`missing_xrefs`, `missing_font_count`, `truncated`); coral red (`#DC2626` / `#F87171`) for removed diff segments or hard errors.
- **Precision typography**: All numeric counters, coordinates, handles, page counts, byte sizes, and SHA-256 digests use `font-variant-numeric: tabular-nums` and monospace code font (`var(--ds-font-family-code, ui-monospace, monospace)`).

## 2. Surfaces & Occam's Razor Budget (`modalDepth <= 1`)

- **Settings Page (`settings-page.tsx`)**: Single screen converged into exactly 3 flat sections separated by subtle hairline dividers (no box-in-box borders):
  1. **Offline Engine**: `StateDot` + `100% Offline · 0-Byte Upload` tag + version/path/SHA-256 summary + progress bar + Recheck / Download & Verify actions + optional custom path input.
  2. **Local SHX / TTF Fonts**: Directory list with add/remove controls for Chinese & GB steel symbol fidelity.
  3. **Delivery & Desktop App**: `SegmentedControl` for default PDF color (`paper | mono | color`) and render theme (`dark | light`) + native Miaotu desktop detection with one-click copy of `https://miaotu.x3yun.com/INSTALL.md` when absent.
- **Result Card (`result-card.tsx`)**: Default collapsed state shows 1 concise tabular-nums KPI line, optional single-line amber warning bar, and at most 2 direct actions (`Sidebar Preview` / `Open in Miaotu`). Detail breakdown toggles inline (`modalDepth <= 1`, zero nested dialogs, zero raw JSON wall).
- **Right Sidebar Preview (`sidebar-preview.tsx`)**: Displays rendered PNG crop / red-blue diff image or vector PDF delivery summary, world bounds / hotspot pills, copy-path feedback, and desktop handoff button. Never reimplements a `wgpu` canvas inside DSH.

## 3. Motion, Accessibility & Breakpoints

- Standard crisp transitions (`140ms`) respecting `prefers-reduced-motion`; zero layout-thrashing animations.
- Verified with Playwright pixel captures at `1280×800` (light), `1280×800` (dark), and `390×844` (narrow) with `scrollWidth <= clientWidth` (zero horizontal overflow) and zero console errors.
