import type { VectorSceneMeta, VectorTileRecord } from "./vector-types.ts";
import {
  VECTOR_MAX_TILES_PER_REQUEST,
  VECTOR_SEGMENT_STRIDE,
  VECTOR_TILE_HEADER,
  VECTOR_TRIANGLE_STRIDE,
} from "./vector-types.ts";

export interface VectorView {
  cx: number;
  cy: number;
  devicePpw: number;
  deviceWidth: number;
  deviceHeight: number;
}

export interface FramePlan {
  target: number;
  level: number;
  draw: number[];
  missing: number[];
  complete: boolean;
}

export type WorldBox = [number, number, number, number];

const MAX_BATCH_BYTES = 24 * 1024 * 1024;

export function tileBytes(tile: VectorTileRecord): number {
  return (
    VECTOR_TILE_HEADER +
    tile[7] * VECTOR_SEGMENT_STRIDE +
    tile[8] * VECTOR_TRIANGLE_STRIDE
  );
}

export function chooseLevel(meta: VectorSceneMeta, devicePpw: number): number {
  for (const [index, level] of meta.levels.entries()) {
    if (level.refPpw === null || devicePpw <= level.refPpw) return index;
  }
  return Math.max(0, meta.levels.length - 1);
}

export function viewBox(view: VectorView, margin = 0): WorldBox {
  const ppw = Math.max(view.devicePpw, 1e-12);
  const halfW = (view.deviceWidth * (1 + margin)) / (2 * ppw);
  const halfH = (view.deviceHeight * (1 + margin)) / (2 * ppw);
  return [view.cx - halfW, view.cy - halfH, view.cx + halfW, view.cy + halfH];
}

export function intersect(a: WorldBox, b: WorldBox): WorldBox | null {
  const box: WorldBox = [
    Math.max(a[0], b[0]),
    Math.max(a[1], b[1]),
    Math.min(a[2], b[2]),
    Math.min(a[3], b[3]),
  ];
  return box[0] <= box[2] && box[1] <= box[3] ? box : null;
}

export function tilesInView(
  meta: VectorSceneMeta,
  level: number,
  box: WorldBox,
  devicePpw: number,
): number[] {
  const info = meta.levels[level];
  if (!info) return [];
  const ids: number[] = [];
  const ppw = Math.max(devicePpw, 1e-12);
  for (let id = info.firstTile; id < info.firstTile + info.tileCount; id++) {
    const tile = meta.tiles[id];
    if (!tile) continue;
    const pad = (tile[9] * 0.5 + 2) / ppw;
    if (
      tile[1] - pad <= box[2] &&
      tile[3] + pad >= box[0] &&
      tile[2] - pad <= box[3] &&
      tile[4] + pad >= box[1]
    )
      ids.push(id);
  }
  return ids;
}

function byDistance(meta: VectorSceneMeta, view: VectorView) {
  return (a: number, b: number) => {
    const da = meta.tiles[a];
    const db = meta.tiles[b];
    if (!da || !db) return 0;
    const dist = (t: VectorTileRecord) =>
      Math.hypot((t[1] + t[3]) / 2 - view.cx, (t[2] + t[4]) / 2 - view.cy);
    return dist(da) - dist(db);
  };
}

export function planFrame(
  meta: VectorSceneMeta,
  view: VectorView,
  clip: WorldBox | null,
  resident: (id: number) => boolean,
): FramePlan {
  const target = chooseLevel(meta, view.devicePpw);
  const visible = viewBox(view);
  const box = clip ? intersect(visible, clip) : visible;
  if (!box)
    return { target, level: target, draw: [], missing: [], complete: true };
  const wanted = tilesInView(meta, target, box, view.devicePpw);
  const missing = wanted
    .filter((id) => !resident(id))
    .sort(byDistance(meta, view));
  if (!missing.length)
    return { target, level: target, draw: wanted, missing, complete: true };
  for (let level = target - 1; level >= 0; level--) {
    const ids = tilesInView(meta, level, box, view.devicePpw);
    if (ids.length > 0 && ids.every(resident))
      return { target, level, draw: ids, missing, complete: false };
  }
  return {
    target,
    level: target,
    draw: wanted.filter(resident),
    missing,
    complete: false,
  };
}

export function prefetchCandidates(
  meta: VectorSceneMeta,
  view: VectorView,
  clip: WorldBox | null,
  resident: (id: number) => boolean,
): number[] {
  const target = chooseLevel(meta, view.devicePpw);
  if (target + 1 >= meta.levels.length) return [];
  const visible = viewBox(view, 0.25);
  const box = clip ? intersect(visible, clip) : visible;
  if (!box) return [];
  return tilesInView(meta, target + 1, box, view.devicePpw)
    .filter((id) => !resident(id))
    .sort(byDistance(meta, view));
}

export function batchTiles(
  meta: VectorSceneMeta,
  ids: readonly number[],
  maxBytes = MAX_BATCH_BYTES,
): number[][] {
  const batches: number[][] = [];
  let current: number[] = [];
  let bytes = 0;
  for (const id of ids) {
    const tile = meta.tiles[id];
    if (!tile) continue;
    const size = tileBytes(tile);
    if (
      current.length &&
      (bytes + size > maxBytes ||
        current.length >= VECTOR_MAX_TILES_PER_REQUEST)
    ) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(id);
    bytes += size;
  }
  if (current.length) batches.push(current);
  return batches;
}
