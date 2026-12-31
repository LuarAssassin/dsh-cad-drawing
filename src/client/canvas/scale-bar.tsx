import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";
import { MIN_ZOOM_SCALE } from "../../shared/viewport-camera.ts";
import { UiMenuItemButton, UiMenuSurface } from "../shell/ui-kit.tsx";

const MODULUS_STEPS = [1, 2, 5] as const;

function computeNiceScaleStep(worldPerPx: number): {
  worldLength: number;
  barPx: number;
} {
  const targetWorld = Math.max(worldPerPx * 68, 1e-6);
  const exp = Math.floor(Math.log10(targetWorld));
  const base = 10 ** exp;
  let chosen = base;
  for (const m of MODULUS_STEPS) {
    const candidate = m * base;
    const px = candidate / worldPerPx;
    if (px >= 42 && px <= 118) {
      chosen = candidate;
      break;
    }
    if (px < 42) {
      chosen = candidate;
    }
  }
  const rawPx = chosen / worldPerPx;
  if (rawPx < 40) {
    const next = 10 * base;
    return {
      worldLength: next,
      barPx: Math.max(40, Math.min(124, Math.round(next / worldPerPx))),
    };
  }
  return {
    worldLength: chosen,
    barPx: Math.max(40, Math.min(124, Math.round(rawPx))),
  };
}

function formatScaleLabel(worldLength: number, units?: string): string {
  const u = (units ?? "").trim();
  if (u.toLowerCase() === "mm" && worldLength >= 10_000) {
    const meters = worldLength / 1000;
    return `${meters.toLocaleString(undefined, { maximumFractionDigits: 2 })} m`;
  }
  const formatted = worldLength.toLocaleString(undefined, {
    maximumFractionDigits: worldLength < 1 ? 3 : 1,
  });
  return u ? `${formatted} ${u}` : formatted;
}

export function BathymetricScaleBar(props: {
  pxPerWorld: number;
  units?: string;
  scaleFactor?: number;
  visible: boolean;
}): React.ReactElement | null {
  if (
    !props.visible ||
    !Number.isFinite(props.pxPerWorld) ||
    props.pxPerWorld <= 0
  ) {
    return null;
  }
  const factor =
    props.scaleFactor &&
    Number.isFinite(props.scaleFactor) &&
    props.scaleFactor > 0
      ? props.scaleFactor
      : 1;
  const worldPerPx = factor / props.pxPerWorld;
  const { worldLength, barPx } = computeNiceScaleStep(worldPerPx);

  return (
    <div
      className="mt-scale-bar"
      data-testid="miaotu-scale-bar"
      aria-hidden="true"
    >
      <span className="mt-number">
        {formatScaleLabel(worldLength, props.units)}
      </span>
      <div className="mt-scale-ruler" style={{ width: `${barPx}px` }} />
    </div>
  );
}

const ZOOM_PRESETS = [0.5, 1, 2, 4] as const;

export function CanvasZoomPill(props: {
  scale: number;
  maxScale: number;
  t: LocaleBundle;
  onZoomFactor: (factor: number) => void;
  onZoomToScale: (targetScale: number) => void;
  onFit: () => void;
}): React.ReactElement {
  const labels = props.t.sidebar;
  const [openPresets, setOpenPresets] = React.useState(false);
  const wrapRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!openPresets) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpenPresets(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPresets(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openPresets]);

  return (
    <div ref={wrapRef} className="mt-controls mt-panel">
      <button
        type="button"
        aria-label={labels.zoomOut}
        title={labels.zoomOut}
        disabled={props.scale <= MIN_ZOOM_SCALE}
        onClick={() => props.onZoomFactor(1 / 1.25)}
      >
        −
      </button>
      <button
        type="button"
        className="mt-zoom-pct-btn"
        aria-expanded={openPresets}
        onClick={() => setOpenPresets((prev) => !prev)}
      >
        <output data-testid="miaotu-zoom" className="mt-number">
          {Math.round(props.scale * 100)}%
        </output>
      </button>
      <button
        type="button"
        aria-label={labels.zoomIn}
        title={labels.zoomIn}
        disabled={props.scale >= props.maxScale}
        onClick={() => props.onZoomFactor(1.25)}
      >
        +
      </button>
      <span className="mt-divider" />
      <button type="button" onClick={props.onFit}>
        {labels.fitView}
      </button>
      {openPresets ? (
        <UiMenuSurface
          role="menu"
          className="mt-zoom-menu"
          data-testid="miaotu-zoom-presets"
        >
          {ZOOM_PRESETS.filter((p) => p <= props.maxScale).map((preset) => (
            <UiMenuItemButton
              key={preset}
              current={Math.abs(props.scale - preset) < 0.03}
              onSelect={() => {
                props.onZoomToScale(preset);
                setOpenPresets(false);
              }}
            >
              <span className="mt-number">{Math.round(preset * 100)}%</span>
            </UiMenuItemButton>
          ))}
        </UiMenuSurface>
      ) : null}
    </div>
  );
}
