import type { CliBaseEnvelope } from "../shared/cli-types.ts";
import type { DshPluginContext } from "../shared/types.ts";
import type {
  OpenVectorInput,
  OpenVectorResult,
  VectorRpcApi,
  VectorSceneMeta,
  VectorTilesInput,
} from "../shared/vector-types.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { RenderSession, RenderSessionPool } from "./render-session.ts";
import { randomBytes } from "node:crypto";
import { MiaotuPluginError, readCtxService } from "../shared/types.ts";
import {
  VECTOR_MAX_TILES_PER_REQUEST,
  VECTOR_ROUTE_PATH,
  VECTOR_ROUTE_URL,
} from "../shared/vector-types.ts";
import {
  CloseVectorInputSchema,
  OpenVectorInputSchema,
  VectorSceneMetaSchema,
  VectorTilesInputSchema,
  VectorTokenSchema,
} from "../typert/vector-schemas.ts";
import { drawingPath } from "./preview-loader.ts";
import { parseToolInput } from "./tools/schemas-read.ts";
import { sourceOptions } from "./viewer-options.ts";

const MAX_HANDLES = 8;
const HANDLE_TTL_MS = 30 * 60 * 1000;

interface Handle {
  session: RenderSession;
  source: Record<string, unknown>;
  tileCount: number;
  usedAt: number;
}

interface RawVectorMeta extends CliBaseEnvelope {
  origin: [number, number];
  bounds: [number, number, number, number];
  fit_bounds: [number, number, number, number];
  segment_count: number;
  triangle_vertex_count: number;
  levels: Array<{
    ref_ppw: number | null;
    first_tile: number;
    tile_count: number;
    segments: number;
    triangles: number;
  }>;
  tiles: VectorSceneMeta["tiles"];
  layers: VectorSceneMeta["layers"];
  patterns: VectorSceneMeta["patterns"];
  index_ms?: number;
}

function toMeta(raw: RawVectorMeta): VectorSceneMeta {
  return parseToolInput(VectorSceneMetaSchema, {
    origin: raw.origin,
    bounds: raw.bounds,
    fitBounds: raw.fit_bounds,
    segmentCount: raw.segment_count,
    triangleVertexCount: raw.triangle_vertex_count,
    levels: raw.levels.map((level) => ({
      refPpw: level.ref_ppw,
      firstTile: level.first_tile,
      tileCount: level.tile_count,
      segments: level.segments,
      triangles: level.triangles,
    })),
    tiles: raw.tiles,
    layers: raw.layers,
    patterns: raw.patterns,
    indexMs: raw.index_ms,
  });
}

export function parseTileIds(value: string | null): number[] | null {
  if (!value || value.length > 4096 || !/^\d+(?:,\d+)*$/.test(value))
    return null;
  const ids = value.split(",").map(Number);
  if (ids.length > VECTOR_MAX_TILES_PER_REQUEST) return null;
  return ids.every(Number.isSafeInteger) ? ids : null;
}

const BINARY_HEADERS = {
  "content-type": "application/octet-stream",
  "cache-control": "no-store, no-transform",
  "x-content-type-options": "nosniff",
};

export class VectorService implements VectorRpcApi {
  private readonly handles = new Map<string, Handle>();
  routeMounted = false;

  constructor(
    private readonly cli: CliRunner,
    private readonly pool: RenderSessionPool,
  ) {}

  private lookup(token: string): Handle {
    const handle = this.handles.get(token);
    if (!handle || Date.now() - handle.usedAt > HANDLE_TTL_MS) {
      this.handles.delete(token);
      throw new MiaotuPluginError("INVALID_ARGS", "Unknown vector handle.");
    }
    handle.usedAt = Date.now();
    return handle;
  }

  async openVector(raw: OpenVectorInput): Promise<OpenVectorResult> {
    const input = parseToolInput(OpenVectorInputSchema, raw);
    const file = drawingPath(input.path);
    const signal = AbortSignal.timeout(120000);
    const session = await this.pool.acquire(signal);
    if (!session) return { supported: false, reason: "serve" };
    if (session.capabilities.vector < 1)
      return { supported: false, reason: "cli" };
    const source = sourceOptions(this.cli, file, input.layout);
    const meta = toMeta(
      await session.request<RawVectorMeta>(
        { method: "vector_open", ...source },
        signal,
      ),
    );
    const token = randomBytes(24).toString("base64url");
    this.handles.set(token, {
      session,
      source,
      tileCount: meta.tiles.length,
      usedAt: Date.now(),
    });
    while (this.handles.size > MAX_HANDLES) {
      const oldest = this.handles.keys().next().value;
      if (oldest === undefined) break;
      this.handles.delete(oldest);
    }
    return {
      supported: true,
      token,
      route: this.routeMounted ? VECTOR_ROUTE_URL : null,
      meta,
    };
  }

  async tiles(token: string, ids: number[], signal: AbortSignal) {
    const handle = this.lookup(token);
    if (ids.some((id) => id >= handle.tileCount))
      throw new MiaotuPluginError("INVALID_ARGS", "Unknown vector tile.");
    const { binary } = await handle.session.requestBinary(
      { method: "vector_tiles", ...handle.source, ids },
      signal,
    );
    return binary;
  }

  async readVectorTiles(raw: VectorTilesInput) {
    const input = parseToolInput(VectorTilesInputSchema, raw);
    const binary = await this.tiles(
      input.token,
      input.ids,
      AbortSignal.timeout(120000),
    );
    return { data: binary.toString("base64") };
  }

  async closeVector(raw: { token: string }) {
    const { token } = parseToolInput(CloseVectorInputSchema, raw);
    return { closed: this.handles.delete(token) };
  }

  async respond(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const token = url.searchParams.get("t") ?? "";
    const ids = parseTileIds(url.searchParams.get("ids"));
    if (!VectorTokenSchema.safeParse(token).success || !ids)
      return new Response(null, { status: 400, headers: BINARY_HEADERS });
    try {
      const binary = await this.tiles(token, ids, request.signal);
      const headers = {
        ...BINARY_HEADERS,
        "content-length": String(binary.length),
      };
      if (request.method === "HEAD")
        return new Response(null, { status: 200, headers });
      return new Response(new Uint8Array(binary), { status: 200, headers });
    } catch (err) {
      if (!this.handles.has(token))
        return new Response(null, { status: 404, headers: BINARY_HEADERS });
      const status =
        err instanceof MiaotuPluginError && err.code === "INVALID_ARGS"
          ? 422
          : 503;
      return new Response(null, { status, headers: BINARY_HEADERS });
    }
  }

  dispose() {
    this.handles.clear();
    this.routeMounted = false;
  }
}

export function mountVectorRoute(
  ctx: DshPluginContext,
  service: VectorService,
): () => void {
  const connection = readCtxService(ctx, "connection");
  if (typeof connection?.fetch?.register !== "function") return () => {};
  let off: (() => void | Promise<void>) | void;
  try {
    off = connection.fetch.register({
      path: VECTOR_ROUTE_PATH,
      methods: ["GET", "HEAD"],
      requestBody: "buffered",
      fetch: (request) => service.respond(request),
    });
  } catch (err) {
    readCtxService(ctx, "logger")?.warn?.(
      `[dsh-cad-drawing] binary vector route unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
    return () => {};
  }
  service.routeMounted = true;
  return () => {
    service.routeMounted = false;
    if (typeof off === "function") void off();
  };
}
