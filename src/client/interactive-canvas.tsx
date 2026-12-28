import type { WorldBbox } from "../shared/file-resource.ts";
import type { PreviewArtifact } from "../shared/types.ts";
import type { LocaleBundle } from "./i18n.ts";
import * as React from "react";
import { computeVisibleWorldBbox } from "../shared/file-resource.ts";

interface CanvasProps {
  artifact: PreviewArtifact;
  t: LocaleBundle;
  canResample: boolean;
  onResampleBbox: (bbox: WorldBbox) => void;
}

const home = { tx: 0, ty: 0, scale: 1 };

function zoom(view: typeof home, factor: number, x = 0, y = 0) {
  const scale = Math.min(12, Math.max(0.25, view.scale * factor));
  const ratio = scale / view.scale;
  return {
    tx: x - (x - view.tx) * ratio,
    ty: y - (y - view.ty) * ratio,
    scale,
  };
}

export function MiaotuInteractiveCanvas({
  artifact,
  t,
  canResample,
  onResampleBbox,
}: CanvasProps) {
  const area = React.useRef<HTMLDivElement>(null);
  const image = React.useRef<HTMLImageElement>(null);
  const [view, setView] = React.useState(home);
  const [drag, setDrag] = React.useState<{
    id: number;
    x: number;
    y: number;
  } | null>(null);
  const labels = t.sidebar;
  const { tx, ty, scale } = view;

  React.useEffect(() => {
    const target = area.current;
    if (!target) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = target.getBoundingClientRect();
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      const factor = Math.exp(-event.deltaY * unit * 0.002);
      const x = event.clientX - rect.left - rect.width / 2;
      const y = event.clientY - rect.top - rect.height / 2;
      setView((prev) => zoom(prev, factor, x, y));
    };
    target.addEventListener("wheel", onWheel, { passive: false });
    return () => target.removeEventListener("wheel", onWheel);
  }, []);

  function dimensions() {
    const rect = area.current?.getBoundingClientRect();
    return {
      containerWidth: rect?.width ?? 0,
      containerHeight: rect?.height ?? 0,
      naturalWidth: image.current?.naturalWidth || artifact.width || 0,
      naturalHeight: image.current?.naturalHeight || artifact.height || 0,
    };
  }

  function actualPixels() {
    const { containerWidth, containerHeight, naturalWidth, naturalHeight } =
      dimensions();
    const factor = Math.max(
      naturalWidth / containerWidth,
      naturalHeight / containerHeight,
    );
    if (Number.isFinite(factor) && factor > 0) setView(zoom(home, factor));
  }

  function resample() {
    if (!artifact.viewportBounds) return;
    const bbox = computeVisibleWorldBbox({
      ...dimensions(),
      ...view,
      viewportBounds: artifact.viewportBounds,
    });
    if (bbox) onResampleBbox(bbox);
  }

  return (
    <div className="mt-stage" data-paper={artifact.theme === "light"}>
      <div
        ref={area}
        data-testid="miaotu-canvas"
        role="region"
        aria-label={labels.interact}
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          touchAction: "none",
          cursor: drag ? "grabbing" : "grab",
          userSelect: "none",
        }}
        onDoubleClick={() => setView(home)}
        onPointerDown={(event) => {
          if (event.button !== 0 || drag) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({
            id: event.pointerId,
            x: event.clientX - tx,
            y: event.clientY - ty,
          });
        }}
        onPointerMove={(event) => {
          if (event.pointerId !== drag?.id) return;
          setView({
            scale,
            tx: event.clientX - drag.x,
            ty: event.clientY - drag.y,
          });
        }}
        onLostPointerCapture={() => setDrag(null)}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
      >
        <img
          ref={image}
          src={artifact.imageDataUrl}
          alt={artifact.title}
          draggable={false}
          style={{
            width: "100%",
            height: "100%",
            display: "block",
            objectFit: "contain",
            pointerEvents: "none",
            transform: `translate(${tx}px, ${ty}px) scale(${scale})`,
          }}
        />
      </div>
      <div className="mt-controls mt-panel">
        <button
          type="button"
          aria-label={labels.zoomOut}
          title={labels.zoomOut}
          disabled={scale <= 0.25}
          onClick={() => setView(zoom(view, 1 / 1.25))}
        >
          −
        </button>
        <output data-testid="miaotu-zoom" className="mt-number">
          {Math.round(scale * 100)}%
        </output>
        <button
          type="button"
          aria-label={labels.zoomIn}
          title={labels.zoomIn}
          disabled={scale >= 12}
          onClick={() => setView(zoom(view, 1.25))}
        >
          +
        </button>
        <span className="mt-divider" />
        <button type="button" onClick={() => setView(home)}>
          {labels.fitView}
        </button>
        <button
          type="button"
          className="mt-number"
          title={labels.actualSize}
          onClick={actualPixels}
        >
          1:1
        </button>
        {scale >= 1.8 && canResample && artifact.viewportBounds && (
          <button
            type="button"
            className="mt-primary"
            onClick={resample}
            data-testid="miaotu-crisp"
          >
            {labels.resample}
          </button>
        )}
      </div>
    </div>
  );
}
