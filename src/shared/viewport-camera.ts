import type { Bounds } from "./cli-types.ts";
import type { WorldBbox } from "./file-resource.ts";

export interface WorldCamera {
  cx: number;
  cy: number;
  pxPerWorld: number;
}

export interface RenderedSurface {
  imageDataUrl: string;
  width: number;
  height: number;
  viewportBounds: Bounds;
  filePath: string;
  elapsedMs?: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface DetailRequest extends ViewportSize {
  action: "render";
  bbox: WorldBbox;
}

export type ZoomMode = "diff" | "static" | "raster" | "vector";

export const MIN_ZOOM_SCALE = 0.25;
export const DIFF_MAX_ZOOM_SCALE = 12;
export const STATIC_MAX_ZOOM_SCALE = 48;
export const RASTER_MAX_ZOOM_SCALE = 2048;
export const VECTOR_MAX_ZOOM_SCALE = 10000;

const FIT_MARGIN = 0.88;
const REQUEST_OVERSCAN = 1.32;
const MAX_DETAIL_PX = 2400;

export function maxZoomScale(mode: "render" | ZoomMode = "raster"): number {
  switch (mode) {
    case "diff":
      return DIFF_MAX_ZOOM_SCALE;
    case "static":
      return STATIC_MAX_ZOOM_SCALE;
    case "vector":
      return VECTOR_MAX_ZOOM_SCALE;
    case "raster":
    case "render":
      return RASTER_MAX_ZOOM_SCALE;
  }
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export function fitCameraToBounds(
  bounds: Bounds,
  size: ViewportSize,
): WorldCamera {
  const { min_x, min_y, max_x, max_y } = bounds;
  return {
    cx: (min_x + max_x) / 2,
    cy: (min_y + max_y) / 2,
    pxPerWorld: Math.min(
      size.width / (max_x - min_x),
      size.height / (max_y - min_y),
    ),
  };
}

export function zoomCameraAt(
  camera: WorldCamera,
  factor: number,
  x: number,
  y: number,
  fitPpw: number,
  mode: "render" | ZoomMode = "raster",
): WorldCamera {
  const pxPerWorld = clamp(
    camera.pxPerWorld * factor,
    fitPpw * MIN_ZOOM_SCALE,
    fitPpw * maxZoomScale(mode),
  );
  const delta = 1 / camera.pxPerWorld - 1 / pxPerWorld;
  return { cx: camera.cx + x * delta, cy: camera.cy - y * delta, pxPerWorld };
}

export function panCameraBy(
  camera: WorldCamera,
  dx: number,
  dy: number,
): WorldCamera {
  return {
    cx: camera.cx - dx / camera.pxPerWorld,
    cy: camera.cy + dy / camera.pxPerWorld,
    pxPerWorld: camera.pxPerWorld,
  };
}

export function computeSurfaceTransform(
  camera: WorldCamera,
  size: ViewportSize,
  surface: RenderedSurface,
): string {
  const { min_x, max_x, min_y, max_y } = surface.viewportBounds;
  const left = size.width / 2 + (min_x - camera.cx) * camera.pxPerWorld;
  const top = size.height / 2 + (camera.cy - max_y) * camera.pxPerWorld;
  const scaleX = ((max_x - min_x) * camera.pxPerWorld) / surface.width;
  const scaleY = ((max_y - min_y) * camera.pxPerWorld) / surface.height;
  return `translate3d(${left}px, ${top}px, 0) scale(${scaleX}, ${scaleY})`;
}

function resolution(surface: RenderedSurface): number {
  return (
    surface.width /
    (surface.viewportBounds.max_x - surface.viewportBounds.min_x)
  );
}

function covers(bounds: Bounds, visible: WorldBbox): boolean {
  const [x0, y0, x1, y1] = visible;
  const epsilon = Math.max(x1 - x0, y1 - y0) * 1e-7;
  return (
    bounds.min_x <= x0 + epsilon &&
    bounds.min_y <= y0 + epsilon &&
    bounds.max_x >= x1 - epsilon &&
    bounds.max_y >= y1 - epsilon
  );
}

export function planDetailRefinement(
  camera: WorldCamera,
  size: ViewportSize,
  base: RenderedSurface,
  detail: RenderedSurface | null,
  dpr: number,
): DetailRequest | { action: "clear-detail" | "none" | "keep" } {
  const effectiveDpr = clamp(dpr, 1, 2);
  const requiredPpw = camera.pxPerWorld * effectiveDpr;
  if (requiredPpw <= resolution(base) * 1.15) return { action: "clear-detail" };
  const { cx, cy, pxPerWorld } = camera;
  const b = base.viewportBounds;
  const region = (factor: number): WorldBbox => {
    const halfW = (size.width * factor) / (2 * pxPerWorld);
    const halfH = (size.height * factor) / (2 * pxPerWorld);
    return [
      Math.max(b.min_x, cx - halfW),
      Math.max(b.min_y, cy - halfH),
      Math.min(b.max_x, cx + halfW),
      Math.min(b.max_y, cy + halfH),
    ];
  };
  const visible = region(1);
  if (visible[0] >= visible[2] || visible[1] >= visible[3])
    return { action: "none" };
  const longest = Math.max(size.width, size.height) * effectiveDpr;
  const overscan = clamp(
    (MAX_DETAIL_PX * FIT_MARGIN) / longest,
    1.15,
    REQUEST_OVERSCAN,
  );
  const bbox = region(overscan);
  const minSpan = (256 * FIT_MARGIN) / requiredPpw;
  if (bbox[2] - bbox[0] < minSpan && bbox[3] - bbox[1] < minSpan) {
    bbox[0] = clamp(cx - minSpan / 2, b.min_x, b.max_x - minSpan);
    bbox[2] = Math.min(b.max_x, bbox[0] + minSpan);
    bbox[1] = clamp(cy - minSpan / 2, b.min_y, b.max_y - minSpan);
    bbox[3] = Math.min(b.max_y, bbox[1] + minSpan);
  }
  const dx = Math.max(1e-12, bbox[2] - bbox[0]);
  const dy = Math.max(1e-12, bbox[3] - bbox[1]);
  const density = Math.min(
    requiredPpw / FIT_MARGIN,
    MAX_DETAIL_PX / Math.max(dx, dy),
  );
  const width = clamp(Math.ceil(dx * density), 256, MAX_DETAIL_PX);
  const height = clamp(Math.ceil(dy * density), 256, MAX_DETAIL_PX);
  const achievablePpw = FIT_MARGIN * Math.min(width / dx, height / dy);
  if (detail && covers(detail.viewportBounds, visible)) {
    const detailPpw = resolution(detail);
    if (achievablePpw <= detailPpw * 1.25 && detailPpw <= requiredPpw * 2.5) {
      return { action: "keep" };
    }
  }
  return { action: "render", bbox, width, height };
}
