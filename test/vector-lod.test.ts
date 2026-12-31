import { describe, expect, it } from "vitest";
import { VECTOR_SHADER_SOURCES } from "../src/client/vector/vector-shaders.ts";
import { clipToDevice } from "../src/client/vector/vector-viewport.ts";
import {
  batchTiles,
  chooseLevel,
  planFrame,
  prefetchCandidates,
  tileBytes,
} from "../src/shared/vector-lod.ts";
import {
  buildLayerStyles,
  buildPatternTexels,
  decodeTileBatch,
} from "../src/shared/vector-wire.ts";
import { sceneMeta } from "./helpers/vector-meta.ts";

const view = (cx: number, cy: number, devicePpw: number) => ({
  cx,
  cy,
  devicePpw,
  deviceWidth: 800,
  deviceHeight: 600,
});

describe("vector LOD planning", () => {
  it("chooses the coarsest accurate level and only visible tiles", () => {
    const meta = sceneMeta();
    expect(chooseLevel(meta, 0.5)).toBe(0);
    expect(chooseLevel(meta, 2)).toBe(0);
    expect(chooseLevel(meta, 2.01)).toBe(1);
    expect(chooseLevel(meta, 500)).toBe(2);
    const all = () => true;
    expect(planFrame(meta, view(500, 500, 0.8), null, all)).toMatchObject({
      target: 0,
      level: 0,
      draw: [0],
      complete: true,
    });
    const deep = planFrame(meta, view(100, 100, 40), null, all);
    expect(deep.target).toBe(2);
    expect(deep.draw).toEqual([5]);
    const clipped = planFrame(
      meta,
      view(100, 100, 40),
      [600, 600, 900, 900],
      all,
    );
    expect(clipped.draw).toEqual([]);
  });

  it("keeps drawing the finest fully resident level while detail streams", () => {
    const meta = sceneMeta();
    const resident = new Set([0, 1]);
    const plan = planFrame(meta, view(480, 480, 5), null, (id) =>
      resident.has(id),
    );
    expect(plan).toMatchObject({
      target: 1,
      level: 0,
      draw: [0],
      complete: false,
    });
    expect(plan.missing).toEqual([2, 3, 4]);
    const next = prefetchCandidates(meta, view(480, 480, 5), null, () => false);
    expect(next.length).toBeGreaterThan(0);
    expect(next.every((id) => id >= 5)).toBe(true);
  });

  it("batches tile requests by byte budget and count", () => {
    const meta = sceneMeta();
    expect(tileBytes(meta.tiles[5]!)).toBe(32 + 400 * 36);
    const ids = meta.tiles.map((_, id) => id);
    expect(batchTiles(meta, ids).flat()).toEqual(ids);
    const small = batchTiles(meta, ids, 20_000);
    expect(small.length).toBeGreaterThan(10);
    expect(
      small.every(
        (batch) =>
          batch.reduce((s, id) => s + tileBytes(meta.tiles[id]!), 0) <=
            20_000 || batch.length === 1,
      ),
    ).toBe(true);
  });
});

describe("vector wire and styles", () => {
  it("decodes tile batches and rejects truncated payloads", () => {
    const buffer = new ArrayBuffer(8 + 32 + 36 + 48);
    const bytes = new Uint8Array(buffer);
    const dv = new DataView(buffer);
    bytes.set([0x4d, 0x54, 0x56, 0x31]);
    dv.setUint32(4, 1, true);
    dv.setUint32(8, 7, true);
    dv.setUint32(12, 1, true);
    dv.setUint32(16, 3, true);
    dv.setFloat64(24, 4_400_123.5, true);
    dv.setFloat64(32, 2_900_456.25, true);
    const [decoded] = decodeTileBatch(bytes);
    expect(decoded).toMatchObject({
      id: 7,
      segments: 1,
      triangleVertices: 3,
      origin: [4_400_123.5, 2_900_456.25],
    });
    expect(decoded?.segmentBytes.byteLength).toBe(36);
    expect(decoded?.triangleBytes.byteLength).toBe(48);
    expect(() => decodeTileBatch(bytes.subarray(0, 60))).toThrow();
    expect(() => decodeTileBatch(new Uint8Array(8))).toThrow(/header/);
  });

  it("maps 3-state layers case-insensitively without touching geometry", () => {
    const meta = sceneMeta();
    const styles = buildLayerStyles(meta.layers, ["wall"], ["ä-layer"]);
    expect(styles.length).toBe(256 * 4);
    expect([...styles.subarray(0, 12)]).toEqual([
      0, 0, 64, 255, 0, 0, 64, 255, 255, 0, 64, 255,
    ]);
    expect([
      ...buildLayerStyles(meta.layers, [], ["Ä-LAYER"]).subarray(8, 12),
    ]).toEqual([255, 255, 64, 255]);
    const texels = buildPatternTexels(meta.patterns);
    expect([...texels.subarray(12, 24)]).toEqual([
      2, -1, 0, 0, 0, 0, 0, 0, 2, 3, 0, 0,
    ]);
  });

  it("projects clip bounds to device scissor rects and keeps f64 camera deltas jitter-free", () => {
    const v = view(500, 500, 0.5);
    expect(
      clipToDevice({ min_x: 0, min_y: 0, max_x: 1000, max_y: 1000 }, v),
    ).toEqual([150, 50, 500, 500]);
    expect(
      clipToDevice({ min_x: 5000, min_y: 0, max_x: 6000, max_y: 10 }, v),
    ).toBeNull();
    const origin = 4_450_039.077890661;
    for (const step of [0, 0.001, 0.002, 0.003]) {
      const camera = origin + 12.5 + step;
      const delta = Math.fround(camera - origin);
      expect(Math.abs(delta - (12.5 + step)) * 4800).toBeLessThan(0.01);
      expect(Math.abs(Math.fround(camera) - camera)).toBeGreaterThan(0);
    }
  });

  it("ships comment-free GLSL ES 3.00 shaders", () => {
    for (const source of VECTOR_SHADER_SOURCES) {
      expect(source.startsWith("#version 300 es\n")).toBe(true);
      expect(source).not.toMatch(/\/\/|\/\*/);
      expect(source).toContain("void main()");
    }
  });
});
