import type { VectorLayerMeta, VectorPatternMeta } from "./vector-types.ts";
import {
  VECTOR_SEGMENT_STRIDE,
  VECTOR_TILE_HEADER,
  VECTOR_TRIANGLE_STRIDE,
} from "./vector-types.ts";

export interface DecodedTile {
  id: number;
  segments: number;
  triangleVertices: number;
  origin: [number, number];
  segmentBytes: Uint8Array;
  triangleBytes: Uint8Array;
}

export const LAYER_TEXTURE_WIDTH = 256;
const MAGIC = [0x4d, 0x54, 0x56, 0x31];

export function decodeTileBatch(bytes: Uint8Array): DecodedTile[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 8 || MAGIC.some((value, i) => bytes[i] !== value))
    throw new Error("Invalid vector tile batch header.");
  const count = view.getUint32(4, true);
  const tiles: DecodedTile[] = [];
  let at = 8;
  for (let i = 0; i < count; i++) {
    if (at + VECTOR_TILE_HEADER > bytes.byteLength)
      throw new Error("Truncated vector tile header.");
    const id = view.getUint32(at, true);
    const segments = view.getUint32(at + 4, true);
    const triangleVertices = view.getUint32(at + 8, true);
    const origin: [number, number] = [
      view.getFloat64(at + 16, true),
      view.getFloat64(at + 24, true),
    ];
    const segStart = at + VECTOR_TILE_HEADER;
    const triStart = segStart + segments * VECTOR_SEGMENT_STRIDE;
    const end = triStart + triangleVertices * VECTOR_TRIANGLE_STRIDE;
    if (
      end > bytes.byteLength ||
      triangleVertices % 3 !== 0 ||
      !Number.isFinite(origin[0]) ||
      !Number.isFinite(origin[1])
    )
      throw new Error("Truncated or invalid vector tile payload.");
    tiles.push({
      id,
      segments,
      triangleVertices,
      origin,
      segmentBytes: bytes.subarray(segStart, triStart),
      triangleBytes: bytes.subarray(triStart, end),
    });
    at = end;
  }
  if (at !== bytes.byteLength)
    throw new Error("Unexpected trailing vector tile bytes.");
  return tiles;
}

function asciiLower(value: string) {
  return value.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

export function buildLayerStyles(
  layers: readonly VectorLayerMeta[],
  hidden: readonly string[] = [],
  dimmed: readonly string[] = [],
  unlocked: readonly string[] = [],
): Uint8Array {
  const count = Math.max(1, layers.length);
  const rows = Math.ceil(count / LAYER_TEXTURE_WIDTH);
  const data = new Uint8Array(LAYER_TEXTURE_WIDTH * rows * 4);
  const hide = new Set(hidden.map(asciiLower));
  const dim = new Set(dimmed.map(asciiLower));
  const unlock = new Set(unlocked.map(asciiLower));
  for (let i = 0; i < count; i++) {
    const layer = layers[i];
    const key = layer ? asciiLower(layer.name) : "";
    const visible = layer
      ? (layer.visible || unlock.has(key)) && !hide.has(key)
      : true;
    data.set([visible ? 255 : 0, dim.has(key) ? 255 : 0, 64, 255], i * 4);
  }
  return data;
}

export function buildPatternTexels(
  patterns: readonly VectorPatternMeta[],
): Float32Array {
  const count = Math.max(1, patterns.length);
  const data = new Float32Array(count * 3 * 4);
  for (const [i, pattern] of patterns.entries()) {
    const base = i * 12;
    for (let k = 0; k < 8; k++) data[base + k] = pattern.elements[k] ?? 0;
    data[base + 8] = Math.min(8, pattern.count);
    data[base + 9] = pattern.total;
  }
  return data;
}

export const CLEAR_COLORS = {
  dark: [10 / 255, 14 / 255, 20 / 255],
  light: [245 / 255, 246 / 255, 248 / 255],
} as const;
