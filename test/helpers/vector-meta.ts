import type {
  VectorSceneMeta,
  VectorTileRecord,
} from "../../src/shared/vector-types.ts";

function tile(
  level: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  segs = 10,
): VectorTileRecord {
  return [level, x0, y0, x1, y1, (x0 + x1) / 2, (y0 + y1) / 2, segs, 0, 1];
}

export function sceneMeta(): VectorSceneMeta {
  const tiles: VectorTileRecord[] = [tile(0, 0, 0, 1000, 1000, 50)];
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * 500;
    const y = Math.floor(i / 2) * 500;
    tiles.push(tile(1, x, y, x + 500, y + 500, 100));
  }
  for (let i = 0; i < 16; i++) {
    const x = (i % 4) * 250;
    const y = Math.floor(i / 4) * 250;
    tiles.push(tile(2, x, y, x + 250, y + 250, 400));
  }
  return {
    origin: [500, 500],
    bounds: [0, 0, 1000, 1000],
    fitBounds: [0, 0, 1000, 1000],
    segmentCount: 6400,
    triangleVertexCount: 0,
    levels: [
      { refPpw: 2, firstTile: 0, tileCount: 1, segments: 50, triangles: 0 },
      { refPpw: 8, firstTile: 1, tileCount: 4, segments: 400, triangles: 0 },
      {
        refPpw: null,
        firstTile: 5,
        tileCount: 16,
        segments: 6400,
        triangles: 0,
      },
    ],
    tiles,
    layers: [
      { name: "Wall", color: "#fff", visible: true },
      { name: "Off", color: "#fff", visible: false },
      { name: "Ä-Layer", color: "#fff", visible: true },
    ],
    patterns: [
      { elements: [0, 0, 0, 0, 0, 0, 0, 0], count: 0, total: 0 },
      { elements: [2, -1, 0, 0, 0, 0, 0, 0], count: 2, total: 3 },
    ],
  };
}
