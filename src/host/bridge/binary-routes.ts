import type {
  AssetTokenDescriptor,
  DshPluginContext,
} from "../../shared/types.ts";
import type {
  OpenVectorInput,
  OpenVectorResult,
  VectorSceneMeta,
} from "../../shared/vector-types.ts";
import type {
  CadDocumentKernel,
  KernelDaemon,
  RawVectorOpenEnvelope,
} from "../kernel/document-kernel.ts";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { MiaotuPluginError, readCtxService } from "../../shared/types.ts";
import {
  ASSET_ROUTE_PATH,
  ASSET_ROUTE_URL,
  VECTOR_MAX_TILES_PER_REQUEST,
  VECTOR_ROUTE_PATH,
  VECTOR_ROUTE_URL,
} from "../../shared/vector-types.ts";
import {
  OpaqueTokenSchema,
  VectorSceneMetaSchema,
} from "../../typert/vector-schemas.ts";

const MAX_VECTOR_HANDLES = 12;
const MAX_ASSET_HANDLES = 32;
const HANDLE_TTL_MS = 30 * 60 * 1000;

interface VectorHandle {
  daemon: KernelDaemon;
  source: Record<string, unknown>;
  tileCount: number;
  usedAt: number;
}

interface AssetHandle {
  mediaType: string;
  fileName: string;
  bytes?: Buffer;
  filePath?: string;
  byteLength: number;
  width?: number;
  height?: number;
  usedAt: number;
}

function toVectorMeta(raw: RawVectorOpenEnvelope): VectorSceneMeta {
  return VectorSceneMetaSchema.parse({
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
    docRev: raw.doc_rev,
  });
}

export function parseTileIds(value: string | null): number[] | null {
  if (!value || value.length > 4096 || !/^\d+(?:,\d+)*$/.test(value)) {
    return null;
  }
  const ids = value.split(",").map(Number);
  if (ids.length > VECTOR_MAX_TILES_PER_REQUEST) return null;
  return ids.every(Number.isSafeInteger) ? ids : null;
}

const BINARY_HEADERS = {
  "content-type": "application/octet-stream",
  "cache-control": "no-store, no-transform",
  "x-content-type-options": "nosniff",
};

export class BinaryAssetService {
  private readonly vectors = new Map<string, VectorHandle>();
  private readonly assets = new Map<string, AssetHandle>();
  vectorRouteMounted = false;
  assetRouteMounted = false;

  constructor(private readonly kernel: CadDocumentKernel) {}

  private mintToken(): string {
    return randomBytes(24).toString("base64url");
  }

  private lookupVector(token: string): VectorHandle {
    const handle = this.vectors.get(token);
    if (!handle || Date.now() - handle.usedAt > HANDLE_TTL_MS) {
      this.vectors.delete(token);
      throw new MiaotuPluginError("INVALID_ARGS", "Unknown vector handle.");
    }
    handle.usedAt = Date.now();
    return handle;
  }

  private lookupAsset(token: string): AssetHandle {
    const handle = this.assets.get(token);
    if (!handle || Date.now() - handle.usedAt > HANDLE_TTL_MS) {
      this.assets.delete(token);
      throw new MiaotuPluginError("INVALID_ARGS", "Unknown asset token.");
    }
    handle.usedAt = Date.now();
    return handle;
  }

  async openVector(input: OpenVectorInput): Promise<OpenVectorResult> {
    const opened = await this.kernel.openVector(input.path, input.layout);
    if (!opened.supported) return opened;
    const meta = toVectorMeta(opened.raw);
    const token = this.mintToken();
    this.vectors.set(token, {
      daemon: opened.daemon,
      source: opened.source,
      tileCount: meta.tiles.length,
      usedAt: Date.now(),
    });
    while (this.vectors.size > MAX_VECTOR_HANDLES) {
      const oldest = this.vectors.keys().next().value;
      if (oldest === undefined) break;
      this.vectors.delete(oldest);
    }
    return {
      supported: true,
      token,
      route: this.vectorRouteMounted ? VECTOR_ROUTE_URL : null,
      meta,
    };
  }

  async readVectorTilesBinary(
    token: string,
    ids: readonly number[],
    signal?: AbortSignal,
  ): Promise<Buffer> {
    const handle = this.lookupVector(token);
    if (ids.some((id) => id < 0 || id >= handle.tileCount)) {
      throw new MiaotuPluginError("INVALID_ARGS", "Unknown vector tile.");
    }
    return this.kernel.readVectorTiles(
      handle.daemon,
      handle.source,
      ids,
      signal,
    );
  }

  closeVector(token: string): boolean {
    return this.vectors.delete(token);
  }

  registerMemoryAsset(options: {
    bytes: Buffer;
    mediaType: string;
    fileName: string;
    width?: number;
    height?: number;
  }): AssetTokenDescriptor {
    const token = this.mintToken();
    this.assets.set(token, {
      mediaType: options.mediaType,
      fileName: options.fileName,
      bytes: options.bytes,
      byteLength: options.bytes.byteLength,
      ...(options.width !== undefined ? { width: options.width } : {}),
      ...(options.height !== undefined ? { height: options.height } : {}),
      usedAt: Date.now(),
    });
    this.pruneAssets();
    return {
      token,
      route: this.assetRouteMounted ? ASSET_ROUTE_URL : null,
      mediaType: options.mediaType,
      fileName: options.fileName,
      bytes: options.bytes.byteLength,
      ...(options.width !== undefined ? { width: options.width } : {}),
      ...(options.height !== undefined ? { height: options.height } : {}),
    };
  }

  registerFileAsset(options: {
    filePath: string;
    mediaType: string;
    bytes?: number;
    width?: number;
    height?: number;
  }): AssetTokenDescriptor {
    const absPath = path.resolve(options.filePath);
    const byteLength =
      options.bytes ?? (fs.existsSync(absPath) ? fs.statSync(absPath).size : 0);
    const fileName = path.basename(absPath) || "deliverable.bin";
    const token = this.mintToken();
    this.assets.set(token, {
      mediaType: options.mediaType,
      fileName,
      filePath: absPath,
      byteLength,
      ...(options.width !== undefined ? { width: options.width } : {}),
      ...(options.height !== undefined ? { height: options.height } : {}),
      usedAt: Date.now(),
    });
    this.pruneAssets();
    return {
      token,
      route: this.assetRouteMounted ? ASSET_ROUTE_URL : null,
      mediaType: options.mediaType,
      fileName,
      bytes: byteLength,
      ...(options.width !== undefined ? { width: options.width } : {}),
      ...(options.height !== undefined ? { height: options.height } : {}),
    };
  }

  private pruneAssets(): void {
    while (this.assets.size > MAX_ASSET_HANDLES) {
      const oldest = this.assets.keys().next().value;
      if (oldest === undefined) break;
      this.assets.delete(oldest);
    }
  }

  readAssetBytes(token: string): {
    bytes: Buffer;
    mediaType: string;
    fileName: string;
  } {
    const handle = this.lookupAsset(token);
    if (handle.bytes) {
      return {
        bytes: handle.bytes,
        mediaType: handle.mediaType,
        fileName: handle.fileName,
      };
    }
    if (handle.filePath && fs.existsSync(handle.filePath)) {
      return {
        bytes: fs.readFileSync(handle.filePath),
        mediaType: handle.mediaType,
        fileName: handle.fileName,
      };
    }
    this.assets.delete(token);
    throw new MiaotuPluginError("FILE_NOT_FOUND", "Asset file is unavailable.");
  }

  private readAssetHeadMeta(token: string): {
    byteLength: number;
    mediaType: string;
    fileName: string;
  } {
    const handle = this.lookupAsset(token);
    if (handle.bytes) {
      return {
        byteLength: handle.bytes.byteLength,
        mediaType: handle.mediaType,
        fileName: handle.fileName,
      };
    }
    if (handle.filePath && fs.existsSync(handle.filePath)) {
      return {
        byteLength: fs.statSync(handle.filePath).size,
        mediaType: handle.mediaType,
        fileName: handle.fileName,
      };
    }
    this.assets.delete(token);
    throw new MiaotuPluginError("FILE_NOT_FOUND", "Asset file is unavailable.");
  }

  async respondVector(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const token = url.searchParams.get("t") ?? "";
    const ids = parseTileIds(url.searchParams.get("ids"));
    if (!OpaqueTokenSchema.safeParse(token).success || !ids) {
      return new Response(null, { status: 400, headers: BINARY_HEADERS });
    }
    try {
      const binary = await this.readVectorTilesBinary(
        token,
        ids,
        request.signal,
      );
      const headers = {
        ...BINARY_HEADERS,
        "content-length": String(binary.length),
      };
      if (request.method === "HEAD") {
        return new Response(null, { status: 200, headers });
      }
      return new Response(new Uint8Array(binary), { status: 200, headers });
    } catch (err) {
      if (!this.vectors.has(token)) {
        return new Response(null, { status: 404, headers: BINARY_HEADERS });
      }
      const status =
        err instanceof MiaotuPluginError && err.code === "INVALID_ARGS"
          ? 422
          : 503;
      return new Response(null, { status, headers: BINARY_HEADERS });
    }
  }

  async respondAsset(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const token = url.searchParams.get("t") ?? "";
    const wantDownload = url.searchParams.get("download") === "1";
    if (!OpaqueTokenSchema.safeParse(token).success) {
      return new Response(null, { status: 400, headers: BINARY_HEADERS });
    }
    try {
      let bodyBytes: Buffer | null = null;
      let byteLength = 0;
      let mediaType = "application/octet-stream";
      let fileName = "cad-asset";
      if (request.method === "HEAD") {
        const meta = this.readAssetHeadMeta(token);
        byteLength = meta.byteLength;
        mediaType = meta.mediaType;
        fileName = meta.fileName;
      } else {
        const full = this.readAssetBytes(token);
        bodyBytes = full.bytes;
        byteLength = full.bytes.byteLength;
        mediaType = full.mediaType;
        fileName = full.fileName;
      }
      const safeAscii = fileName.replace(/[^\x20-\x7E]+/g, "_") || "cad-asset";
      const headers: Record<string, string> = {
        "content-type": mediaType,
        "content-length": String(byteLength),
        "cache-control": "no-store, no-transform",
        "x-content-type-options": "nosniff",
        ...(wantDownload
          ? {
              "content-disposition": `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
            }
          : {}),
      };
      if (!bodyBytes) {
        return new Response(null, { status: 200, headers });
      }
      return new Response(new Uint8Array(bodyBytes), { status: 200, headers });
    } catch {
      return new Response(null, { status: 404, headers: BINARY_HEADERS });
    }
  }

  dispose(): void {
    this.vectors.clear();
    this.assets.clear();
    this.vectorRouteMounted = false;
    this.assetRouteMounted = false;
  }
}

export function mountBinaryRoutes(
  ctx: DshPluginContext,
  service: BinaryAssetService,
): () => void {
  const connection = readCtxService(ctx, "connection");
  if (typeof connection?.fetch?.register !== "function") return () => {};
  const offs: Array<() => void | Promise<void>> = [];

  try {
    const offVector = connection.fetch.register({
      path: VECTOR_ROUTE_PATH,
      methods: ["GET", "HEAD"],
      requestBody: "buffered",
      fetch: (request) => service.respondVector(request),
    });
    if (typeof offVector === "function") offs.push(offVector);
    service.vectorRouteMounted = true;
  } catch (err) {
    readCtxService(ctx, "logger")?.warn?.(
      `[dsh-cad-drawing] vector binary route unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  try {
    const offAsset = connection.fetch.register({
      path: ASSET_ROUTE_PATH,
      methods: ["GET", "HEAD"],
      requestBody: "buffered",
      fetch: (request) => service.respondAsset(request),
    });
    if (typeof offAsset === "function") offs.push(offAsset);
    service.assetRouteMounted = true;
  } catch (err) {
    readCtxService(ctx, "logger")?.warn?.(
      `[dsh-cad-drawing] asset binary route unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return () => {
    service.vectorRouteMounted = false;
    service.assetRouteMounted = false;
    for (const off of offs) {
      void Promise.resolve(off()).catch(() => {});
    }
  };
}
