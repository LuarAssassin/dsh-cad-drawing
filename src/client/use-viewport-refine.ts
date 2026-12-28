import type { PreviewArtifact } from "../shared/types.ts";
import type {
  DetailRequest,
  RenderedSurface,
  ViewportSize,
  WorldCamera,
} from "../shared/viewport-camera.ts";
import * as React from "react";
import { planDetailRefinement } from "../shared/viewport-camera.ts";

async function decodeSurface(
  artifact: PreviewArtifact,
): Promise<RenderedSurface | null> {
  const { imageDataUrl, width, height, viewportBounds, filePath, elapsedMs } =
    artifact;
  if (
    !imageDataUrl ||
    !width ||
    !height ||
    !viewportBounds ||
    viewportBounds.max_x <= viewportBounds.min_x ||
    viewportBounds.max_y <= viewportBounds.min_y
  )
    return null;
  const image = new Image();
  image.src = imageDataUrl;
  if (typeof image.decode === "function" && !("happyDOM" in window)) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        image.decode(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Image decode timed out")),
            5000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  return { imageDataUrl, width, height, viewportBounds, filePath, elapsedMs };
}

interface Options {
  base: RenderedSurface;
  camera: WorldCamera | null;
  size: ViewportSize;
  delay: number;
  dragging: boolean;
  onRequestDetail?: (plan: DetailRequest) => Promise<PreviewArtifact>;
  onRefining?: (value: boolean) => void;
}

export function useViewportRefine({
  base,
  camera,
  size,
  delay,
  dragging,
  onRequestDetail,
  onRefining,
}: Options) {
  const sessionGen = React.useRef(0);
  const detailGen = React.useRef(0);
  const [detail, setDetail] = React.useState<RenderedSurface | null>(null);
  const current = React.useRef<RenderedSurface | null>(null);
  const swap = React.useCallback((next: RenderedSurface | null) => {
    current.current = next;
    setDetail(next);
  }, []);

  React.useLayoutEffect(() => {
    sessionGen.current++;
    swap(null);
    return () => {
      sessionGen.current++;
    };
  }, [base, swap]);

  React.useLayoutEffect(() => {
    const session = sessionGen.current;
    const generation = ++detailGen.current;
    const valid = () =>
      sessionGen.current === session && detailGen.current === generation;
    if (!camera || !onRequestDetail) {
      swap(null);
      return;
    }
    if (dragging) return;
    const plan = planDetailRefinement(
      camera,
      size,
      base,
      current.current,
      window.devicePixelRatio || 1,
    );
    if (plan.action === "clear-detail") swap(null);
    if (plan.action !== "render") return;
    let indicator: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(async () => {
      indicator = setTimeout(() => {
        if (valid()) onRefining?.(true);
      }, 220);
      try {
        const artifact = await onRequestDetail(plan);
        if (!valid()) return;
        const next = await decodeSurface(artifact);
        if (next && valid()) swap(next);
      } catch {
        return;
      } finally {
        clearTimeout(indicator);
        if (valid()) onRefining?.(false);
      }
    }, delay);
    return () => {
      detailGen.current++;
      clearTimeout(timer);
      clearTimeout(indicator);
      onRefining?.(false);
    };
  }, [base, camera, delay, dragging, onRefining, onRequestDetail, size, swap]);

  return detail;
}
