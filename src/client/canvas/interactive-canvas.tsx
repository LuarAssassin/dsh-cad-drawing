import type { PreviewArtifact } from "../../shared/types.ts";
import type {
  DetailRequest,
  RenderedSurface,
  ViewportSize,
  WorldCamera,
  ZoomMode,
} from "../../shared/viewport-camera.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { VectorScene } from "../vector/vector-loader.ts";
import type { CanvasToolsController } from "./canvas-types.ts";
import type { RefineDetailSurfaceInput } from "./use-viewport-refine.ts";
import * as React from "react";
import { visibleBbox } from "../../shared/viewer-tools.ts";
import {
  computeSurfaceTransform,
  fitCameraToBounds,
  maxZoomScale,
  MIN_ZOOM_SCALE,
  panCameraBy,
  zoomCameraAt,
} from "../../shared/viewport-camera.ts";
import { CanvasOverlay } from "./canvas-overlay.tsx";
import { useCameraFocus } from "./use-camera-focus.ts";
import { useCanvasTools } from "./use-canvas-tools.ts";
import { useViewportRefine } from "./use-viewport-refine.ts";
import { VectorSurface } from "./vector-surface.tsx";

export interface InteractiveCanvasProps {
  artifact: PreviewArtifact;
  rasterUrl?: string;
  tools?: CanvasToolsController;
  t: LocaleBundle;
  hibernated?: boolean;
  onRequestDetail?: (
    plan: DetailRequest,
  ) => Promise<RefineDetailSurfaceInput | null>;
  onRefining?: (value: boolean) => void;
  vector?: VectorScene | null;
  onRendererChange?: (mode: "webgl2" | "raster") => void;
  onVectorFailed?: (reason: string) => void;
  onViewportChange?: (bbox: [number, number, number, number] | null) => void;
}

interface View {
  size: ViewportSize;
  camera: WorldCamera | null;
  delay: number;
}

export function MiaotuInteractiveCanvas({
  artifact,
  rasterUrl,
  tools,
  t,
  hibernated = false,
  onRequestDetail,
  onRefining,
  vector,
  onRendererChange,
  onVectorFailed,
  onViewportChange,
}: InteractiveCanvasProps) {
  const area = React.useRef<HTMLDivElement>(null);
  const labels = t.sidebar;
  const [natural, setNatural] = React.useState({ width: 1600, height: 900 });
  const width = artifact.width || natural.width;
  const height = artifact.height || natural.height;
  const bounds = artifact.viewportBounds;
  const validBounds =
    artifact.kind === "render" &&
    bounds &&
    bounds.max_x > bounds.min_x &&
    bounds.max_y > bounds.min_y
      ? bounds
      : null;
  const effectiveRasterSrc = rasterUrl ?? artifact.assetUrl ?? "";
  const base = React.useMemo<RenderedSurface>(
    () => ({
      width,
      height,
      viewportBounds: validBounds ?? {
        min_x: 0,
        min_y: 0,
        max_x: width,
        max_y: height,
      },
      imageDataUrl: effectiveRasterSrc,
      filePath: artifact.filePath,
      elapsedMs: artifact.elapsedMs,
    }),
    [artifact, effectiveRasterSrc, width, height, validBounds],
  );
  const kind = artifact.kind === "diff" ? "diff" : "render";
  const [view, setView] = React.useState<View>({
    size: { width: 0, height: 0 },
    camera: null,
    delay: 90,
  });
  const glScene = kind === "render" && validBounds ? vector : null;
  const [glReady, setGlReady] = React.useState(false);
  React.useLayoutEffect(() => setGlReady(false), [glScene]);
  const gl = Boolean(glScene && (glReady || !effectiveRasterSrc));
  const zoomMode: ZoomMode =
    kind === "diff"
      ? "diff"
      : !validBounds
        ? "static"
        : glScene
          ? "vector"
          : "raster";
  const maxScale = maxZoomScale(zoomMode);
  React.useEffect(() => {
    onRendererChange?.(glScene && glReady ? "webgl2" : "raster");
  }, [glScene, glReady, onRendererChange]);
  const [dragging, setDragging] = React.useState(false);
  const drag = React.useRef<{ id: number; x: number; y: number } | null>(null);
  const { size, camera, delay } = view;
  const home = fitCameraToBounds(base.viewportBounds, size);
  const cancelFlight = useCameraFocus(
    area,
    base.viewportBounds,
    tools?.focus,
    view,
    setView,
    maxScale,
  );
  const gesture = useCanvasTools(tools, camera, base.viewportBounds, size);
  const currentBbox =
    validBounds && size.width && size.height
      ? visibleBbox(camera ?? home, size)
      : null;
  const bboxKey = currentBbox ? currentBbox.join(",") : "";
  React.useLayoutEffect(() => {
    if (tools) tools.bbox.current = currentBbox;
  });
  React.useEffect(() => {
    onViewportChange?.(currentBbox);
  }, [bboxKey, onViewportChange]);
  const scale =
    camera && home.pxPerWorld ? camera.pxPerWorld / home.pxPerWorld : 1;
  const detail = useViewportRefine({
    base,
    camera,
    size,
    delay,
    onRequestDetail: validBounds && !glScene ? onRequestDetail : undefined,
    onRefining,
  });

  const move = React.useCallback(
    (
      change: (cam: WorldCamera, initial: WorldCamera) => WorldCamera | null,
    ) => {
      cancelFlight();
      const rect = area.current?.getBoundingClientRect();
      if (!rect?.width || !rect.height) return;
      const measured = { width: rect.width, height: rect.height };
      const initial = fitCameraToBounds(base.viewportBounds, measured);
      setView((prev) => ({
        size: measured,
        camera: change(prev.camera ?? initial, initial),
        delay: 90,
      }));
    },
    [base, cancelFlight],
  );

  const zoom = React.useCallback(
    (factor: number, x = 0, y = 0) => {
      move((cam, initial) =>
        zoomCameraAt(cam, factor, x, y, initial.pxPerWorld, zoomMode),
      );
    },
    [zoomMode, move],
  );

  React.useLayoutEffect(() => {
    const target = area.current;
    if (!target) return;
    const measure = () => {
      const { width: w, height: h } = target.getBoundingClientRect();
      if (!w || !h) return;
      setView((prev) => {
        if (prev.size.width === w && prev.size.height === h) return prev;
        return { ...prev, size: { width: w, height: h } };
      });
    };
    measure();
    const observer =
      typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(target);
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = target.getBoundingClientRect();
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      zoom(
        Math.exp(-event.deltaY * unit * 0.002),
        event.clientX - rect.left - rect.width / 2,
        event.clientY - rect.top - rect.height / 2,
      );
    };
    target.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer?.disconnect();
      target.removeEventListener("wheel", onWheel);
    };
  }, [zoom]);

  function reset() {
    move(() => null);
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setView((prev) => ({ ...prev, delay: 40 }));
    setDragging(false);
  }

  function surface(image: RenderedSurface, primary: boolean) {
    if (!image.imageDataUrl) return null;
    return (
      <img
        className="mt-surface"
        data-testid={primary ? "miaotu-surface-base" : "miaotu-surface-detail"}
        src={image.imageDataUrl}
        alt={primary ? artifact.title : ""}
        draggable={false}
        onLoad={
          primary && (!artifact.width || !artifact.height)
            ? (event) => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                if (naturalWidth && naturalHeight)
                  setNatural({ width: naturalWidth, height: naturalHeight });
              }
            : undefined
        }
        style={{
          visibility: glScene && glReady ? "hidden" : undefined,
          zIndex: primary ? 1 : 2,
          width: image.width,
          height: image.height,
          transformOrigin: "0 0",
          transform: computeSurfaceTransform(camera ?? home, size, image),
        }}
      />
    );
  }

  return (
    <div className="mt-stage" data-paper={artifact.theme === "light"}>
      <div
        ref={area}
        data-testid="miaotu-canvas"
        data-renderer={glScene && glReady ? "webgl2" : "raster"}
        role="region"
        aria-label={labels.interact}
        className="mt-canvas"
        style={{
          cursor: dragging
            ? "grabbing"
            : gesture.enabled
              ? "crosshair"
              : "grab",
        }}
        tabIndex={0}
        onDoubleClick={gesture.enabled ? gesture.finish : reset}
        onPointerLeave={gesture.leave}
        onPointerDown={(event) => {
          if (
            (event.button !== 0 && event.button !== 1) ||
            drag.current ||
            (event.isPrimary === false && event.pointerType === "touch")
          )
            return;
          cancelFlight();
          event.currentTarget.focus({ preventScroll: true });
          if (gesture.down(event)) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
          };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start) return gesture.move(event);
          if (event.pointerId !== start.id) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          start.x = event.clientX;
          start.y = event.clientY;
          move((cam) => panCameraBy(cam, dx, dy));
        }}
        onLostPointerCapture={(event) => {
          gesture.cancel();
          endDrag(event);
        }}
        onPointerUp={(event) => {
          gesture.up(event);
          endDrag(event);
        }}
        onPointerCancel={(event) => {
          gesture.cancel();
          endDrag(event);
        }}
      >
        {surface(base, true)}
        {detail && !glScene && surface(detail, false)}
        {glScene && size.width > 0 && (
          <VectorSurface
            scene={glScene}
            visible={gl}
            hibernated={hibernated}
            camera={camera ?? home}
            size={size}
            clip={base.viewportBounds}
            theme={artifact.theme === "light" ? "light" : "dark"}
            hidden={artifact.hiddenLayers}
            dimmed={artifact.dimmedLayers}
            onReady={() => setGlReady(true)}
            onFailed={(reason) => {
              setGlReady(false);
              onVectorFailed?.(reason);
            }}
          />
        )}
        {tools && size.width > 0 && (
          <CanvasOverlay
            camera={camera ?? home}
            size={size}
            tools={tools}
            paper={artifact.theme === "light"}
            units={artifact.units}
            highlightBounds={artifact.highlightBounds}
            highlightHandle={artifact.highlightHandle}
            highlights={artifact.highlights}
            draft={gesture.draft}
            marquee={gesture.marquee}
            snap={gesture.snap}
          />
        )}
      </div>
      <div className="mt-controls mt-panel">
        <button
          type="button"
          aria-label={labels.zoomOut}
          title={labels.zoomOut}
          disabled={scale <= MIN_ZOOM_SCALE}
          onClick={() => zoom(1 / 1.25)}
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
          disabled={scale >= maxScale}
          onClick={() => zoom(1.25)}
        >
          +
        </button>
        <span className="mt-divider" />
        <button type="button" onClick={reset}>
          {labels.fitView}
        </button>
      </div>
    </div>
  );
}
