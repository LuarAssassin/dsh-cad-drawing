import type { Bounds } from "./cli-types.ts";
import type { WorldBbox } from "./file-resource.ts";
import type { Measurement, MeasurementTotals, Point } from "./types.ts";
import type { ViewportSize, WorldCamera } from "./viewport-camera.ts";
import {
  fitCameraToBounds,
  RASTER_MAX_ZOOM_SCALE,
  STATIC_MAX_ZOOM_SCALE,
} from "./viewport-camera.ts";

export function screenToWorld(
  camera: WorldCamera,
  size: ViewportSize,
  x: number,
  y: number,
): Point {
  return [
    camera.cx + (x - size.width / 2) / camera.pxPerWorld,
    camera.cy - (y - size.height / 2) / camera.pxPerWorld,
  ];
}
export function worldToScreen(
  camera: WorldCamera,
  size: ViewportSize,
  x: number,
  y: number,
): Point {
  return [
    size.width / 2 + (x - camera.cx) * camera.pxPerWorld,
    size.height / 2 + (camera.cy - y) * camera.pxPerWorld,
  ];
}
export function visibleBbox(
  camera: WorldCamera,
  size: ViewportSize,
): WorldBbox {
  return [
    ...screenToWorld(camera, size, 0, size.height),
    ...screenToWorld(camera, size, size.width, 0),
  ];
}
export function focusCameraOnBounds(
  bounds: Bounds,
  size: ViewportSize,
  baseBounds: Bounds,
  padFactor = 3,
  maxScale = RASTER_MAX_ZOOM_SCALE,
) {
  const home = fitCameraToBounds(baseBounds, size);
  const focus = fitCameraToBounds(bounds, size);
  const targetPpw = Number.isFinite(focus.pxPerWorld)
    ? Math.min(
        home.pxPerWorld * maxScale,
        focus.pxPerWorld / Math.max(1, padFactor),
      )
    : home.pxPerWorld * Math.min(maxScale, STATIC_MAX_ZOOM_SCALE);
  return {
    ...focus,
    pxPerWorld: targetPpw,
  };
}
export function computeMeasurement(
  kind: Measurement["kind"],
  points: Point[],
): Measurement | null {
  if (kind === "count") {
    return points.length > 0
      ? { kind: "count", value: points.length, segments: [], radius: null }
      : null;
  }
  if (
    points.length < 2 ||
    (kind === "distance" && points.length !== 2) ||
    (kind === "area" && points.length < 3)
  )
    return null;
  const [x, y] = points[0]!;
  const segments: number[] = [];
  let value = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1]!;
    const [c, d] = points[i]!;
    if (kind === "area") value += (a - x) * (d - y) - (b - y) * (c - x);
    else {
      const length = Math.hypot(c - a, d - b);
      segments.push(length);
      value += length;
    }
  }
  if (kind === "area") value = Math.abs(value) / 2;
  return value > 0 && Number.isFinite(value)
    ? { kind, value, segments, radius: null }
    : null;
}
export function measurementTotals(
  records: ReadonlyArray<{ category: string; kind: string; value: number }>,
): MeasurementTotals {
  const totals: MeasurementTotals = Object.create(null);
  for (const { category, kind, value } of records) {
    const group = (totals[category] ??= { length: 0, area: 0, count: 0 });
    if (kind === "area") group.area += value;
    else if (kind !== "angle" && kind !== "count") group.length += value;
    group.count += kind === "count" ? value : 1;
  }
  return totals;
}

export function buildCloudPath([x, y]: Point, [u, v]: Point) {
  const l = Math.min(x, u);
  const r = Math.max(x, u);
  const t = Math.min(y, v);
  const b = Math.max(y, v);
  const step = (r - l + b - t) / 18;
  if (!step || r === l || t === b) return "";
  const corners: Point[] = [
    [l, t],
    [r, t],
    [r, b],
    [l, b],
    [l, t],
  ];
  let path = `M${l} ${t}`;
  for (let i = 1; i < corners.length; i++) {
    const [sx, sy] = corners[i - 1]!;
    const [ex, ey] = corners[i]!;
    const n = Math.max(1, Math.round(Math.hypot(ex - sx, ey - sy) / step));
    const dx = (ex - sx) / n;
    const dy = (ey - sy) / n;
    const radius = Math.hypot(dx, dy) / 2;
    for (let j = 1; j <= n; j++)
      path += `A${radius} ${radius * 0.76} ${dx ? 0 : 90} 0 1 ${sx + dx * j} ${sy + dy * j}`;
  }
  return `${path}Z`;
}
export function buildArrowPath([x, y]: Point, [u, v]: Point) {
  const dx = x - u;
  const dy = y - v;
  let path = `M${x} ${y}L${u} ${v}`;
  for (const sign of [-0.058, 0.058])
    path += `M${u} ${v}L${u + dx * 0.17 - dy * sign} ${v + dy * 0.17 + dx * sign}`;
  return path;
}
