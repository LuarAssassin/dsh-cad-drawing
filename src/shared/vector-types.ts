export const VECTOR_SEGMENT_STRIDE = 36;
export const VECTOR_TRIANGLE_STRIDE = 16;
export const VECTOR_TILE_HEADER = 32;
export const VECTOR_ROUTE_PATH = "/api/miaotu/vector";
export const VECTOR_ROUTE_URL = "api/miaotu/vector";
export const VECTOR_MAX_TILES_PER_REQUEST = 256;

export type VectorTileRecord = [
  level: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  originX: number,
  originY: number,
  segments: number,
  triangleVertices: number,
  maxWidth: number,
];

export interface VectorLevelMeta {
  refPpw: number | null;
  firstTile: number;
  tileCount: number;
  segments: number;
  triangles: number;
}

export interface VectorLayerMeta {
  name: string;
  color: string;
  visible: boolean;
}

export interface VectorPatternMeta {
  elements: number[];
  count: number;
  total: number;
}

export interface VectorSceneMeta {
  origin: [number, number];
  bounds: [number, number, number, number];
  fitBounds: [number, number, number, number];
  segmentCount: number;
  triangleVertexCount: number;
  levels: VectorLevelMeta[];
  tiles: VectorTileRecord[];
  layers: VectorLayerMeta[];
  patterns: VectorPatternMeta[];
  indexMs?: number;
}

export interface OpenVectorInput {
  path: string;
  layout?: string;
}

export type OpenVectorResult =
  | { supported: false; reason: "cli" | "serve" }
  | {
      supported: true;
      token: string;
      route: string | null;
      meta: VectorSceneMeta;
    };

export interface VectorTilesInput {
  token: string;
  ids: number[];
}

export interface VectorRpcApi {
  openVector: (input: OpenVectorInput) => Promise<OpenVectorResult>;
  readVectorTiles: (input: VectorTilesInput) => Promise<{ data: string }>;
  closeVector: (input: { token: string }) => Promise<{ closed: boolean }>;
}
