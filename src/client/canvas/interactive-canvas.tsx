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
  panCameraBy,
  zoomCameraAt,
} from "../../shared/viewport-camera.ts";
import { CanvasOverlay } from "./canvas-overlay.tsx";
import {
  EntityInspectorCard,
  SelectionSummaryPill,
} from "./entity-inspector.tsx";
import { BathymetricScaleBar, CanvasZoomPill } from "./scale-bar.tsx";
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
  soloLayer?: string | null;
  topOverlay?: React.ReactNode;
  onSoloLayer?: (layer: string) => void;
  onHideLayer?: (layer: string) => void;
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

interface DragTracking {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  button: number;
  moved: boolean;
}

export function MiaotuInteractiveCanvas({
  artifact,
  rasterUrl,
  tools,
  t,
  hibernated = false,
  soloLayer,
  topOverlay,
  onSoloLayer,
  onHideLayer,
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
  const drag = React.useRef<DragTracking | null>(null);
  const { size, camera, delay } = view;
  const home = fitCameraToBounds(base.viewportBounds, size);
  const activeCam = camera ?? home;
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
      ? visibleBbox(activeCam, size)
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

  const zoomToScale = React.useCallback(
    (targetScale: number) => {
      move((cam, initial) =>
        zoomCameraAt(
          cam,
          (initial.pxPerWorld * targetScale) / Math.max(cam.pxPerWorld, 1e-9),
          0,
          0,
          initial.pxPerWorld,
          zoomMode,
        ),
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
          transform: computeSurfaceTransform(activeCam, size, image),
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
        onKeyDown={(event) => {
          if (
            (event.key === "f" || event.key === "F") &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.altKey
          ) {
            event.preventDefault();
            reset();
          }
        }}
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
            startX: event.clientX,
            startY: event.clientY,
            button: event.button,
            moved: event.button === 1,
          };
          if (event.button === 1) setDragging(true);
        }}
        onPointerMove={(event) => {
          const activeDrag = drag.current;
          if (!activeDrag) return gesture.move(event);
          if (event.pointerId !== activeDrag.id) return;
          if (!activeDrag.moved) {
            const dist = Math.hypot(
              event.clientX - activeDrag.startX,
              event.clientY - activeDrag.startY,
            );
            if (dist < 4) return;
            activeDrag.moved = true;
            setDragging(true);
          }
          const dx = event.clientX - activeDrag.x;
          const dy = event.clientY - activeDrag.y;
          activeDrag.x = event.clientX;
          activeDrag.y = event.clientY;
          move((cam) => panCameraBy(cam, dx, dy));
        }}
        onLostPointerCapture={(event) => {
          gesture.cancel();
          endDrag(event);
        }}
        onPointerUp={(event) => {
          const activeDrag = drag.current;
          gesture.up(event);
          if (
            activeDrag &&
            activeDrag.id === event.pointerId &&
            !activeDrag.moved &&
            activeDrag.button === 0 &&
            validBounds
          ) {
            gesture.clickPick(event);
          }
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
            camera={activeCam}
            size={size}
            clip={base.viewportBounds}
            theme={artifact.theme === "light" ? "light" : "dark"}
            hidden={artifact.hiddenLayers}
            dimmed={artifact.dimmedLayers}
            unlocked={artifact.unlockedLayers}
            onReady={() => setGlReady(true)}
            onFailed={(reason) => {
              setGlReady(false);
              onVectorFailed?.(reason);
            }}
          />
        )}
        {tools && size.width > 0 && (
          <CanvasOverlay
            camera={activeCam}
            size={size}
            tools={tools}
            paper={artifact.theme === "light"}
            units={artifact.units}
            pointsUnitLabel={labels.pointsUnit}
            highlightBounds={artifact.highlightBounds}
            highlightHandle={artifact.highlightHandle}
            highlights={artifact.highlights}
            draft={gesture.draft}
            marquee={gesture.marquee}
            snap={gesture.snap}
          />
        )}
      </div>

      {topOverlay}

      {tools?.selectedEntities && tools.selectedEntities.length > 0 ? (
        <SelectionSummaryPill
          entities={tools.selectedEntities}
          t={t}
          onClear={tools.clearSelection}
        />
      ) : null}

      <EntityInspectorCard
        entity={tools?.inspectedEntity}
        units={artifact.units}
        soloLayer={soloLayer}
        t={t}
        onClose={tools?.dismissInspector}
        onSoloLayer={onSoloLayer}
        onHideLayer={onHideLayer}
      />

      <BathymetricScaleBar
        pxPerWorld={activeCam.pxPerWorld}
        units={artifact.units}
        scaleFactor={tools?.scaleFactor}
        visible={Boolean(validBounds && size.width > 0)}
      />

      <CanvasZoomPill
        scale={scale}
        maxScale={maxScale}
        t={t}
        onZoomFactor={(factor) => zoom(factor)}
        onZoomToScale={zoomToScale}
        onFit={reset}
      />
    </div>
  );
}
