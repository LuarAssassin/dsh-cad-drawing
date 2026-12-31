import type {
  VectorSceneMeta,
  VectorTileFallbackReader,
  VectorTilesInput,
} from "../../shared/vector-types.ts";

export interface VectorFallbackApi {
  readVectorTiles?: (input: VectorTilesInput) => Promise<{ data: string }>;
  viewerQuery?: (input: {
    kind: "vectorTiles";
    token: string;
    ids: number[];
  }) => Promise<{ kind: string; data?: string }>;
}

export interface VectorScene {
  token: string;
  route: string | null;
  meta: VectorSceneMeta;
  readTiles?: VectorTileFallbackReader;
  api?: VectorFallbackApi;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface TransferStats {
  requests: number;
  rpcFallbacks: number;
  bytes: number;
  lastMs: number;
  maxMs: number;
}

export function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export class TileLoader {
  private routeUsable: boolean;
  readonly stats: TransferStats = {
    requests: 0,
    rpcFallbacks: 0,
    bytes: 0,
    lastMs: 0,
    maxMs: 0,
  };

  constructor(
    private readonly scene: VectorScene,
    private readonly doFetch: FetchLike = (input, init) =>
      globalThis.fetch(input, init),
  ) {
    this.routeUsable = scene.route !== null;
  }

  get transport() {
    return this.routeUsable ? "binary" : "rpc";
  }

  private async viaRoute(
    ids: readonly number[],
    signal: AbortSignal,
  ): Promise<Uint8Array | null> {
    const query = `t=${encodeURIComponent(this.scene.token)}&ids=${ids.join(",")}`;
    try {
      const response = await this.doFetch(`${this.scene.route}?${query}`, {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        signal,
      });
      const type = response.headers.get("content-type") ?? "";
      if (response.ok && type.startsWith("application/octet-stream"))
        return new Uint8Array(await response.arrayBuffer());
      if (response.status === 422) throw new Error("Vector tiles rejected.");
    } catch (err) {
      if (signal.aborted) throw err;
      if (err instanceof Error && err.message === "Vector tiles rejected.")
        throw err;
    }
    this.routeUsable = false;
    return null;
  }

  private async readFallbackBase64(ids: readonly number[]): Promise<string> {
    if (this.scene.readTiles) {
      return this.scene.readTiles(this.scene.token, [...ids]);
    }
    if (this.scene.api?.viewerQuery) {
      const res = await this.scene.api.viewerQuery({
        kind: "vectorTiles",
        token: this.scene.token,
        ids: [...ids],
      });
      if (res.kind === "vectorTiles" && typeof res.data === "string") {
        return res.data;
      }
    }
    if (this.scene.api?.readVectorTiles) {
      const res = await this.scene.api.readVectorTiles({
        token: this.scene.token,
        ids: [...ids],
      });
      return res.data;
    }
    throw new Error("Vector tile transport unavailable.");
  }

  async fetch(
    ids: readonly number[],
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    const start = performance.now();
    let bytes: Uint8Array | null = this.routeUsable
      ? await this.viaRoute(ids, signal)
      : null;
    if (!bytes) {
      const data = await this.readFallbackBase64(ids);
      signal.throwIfAborted();
      bytes = base64ToBytes(data);
      this.stats.rpcFallbacks += 1;
    }
    const ms = performance.now() - start;
    this.stats.requests += 1;
    this.stats.bytes += bytes.byteLength;
    this.stats.lastMs = ms;
    this.stats.maxMs = Math.max(this.stats.maxMs, ms);
    return bytes;
  }
}

let supported: boolean | undefined;

export function webgl2Available(): boolean {
  if (supported !== undefined) return supported;
  if (
    typeof document === "undefined" ||
    typeof WebGL2RenderingContext === "undefined"
  ) {
    supported = false;
    return supported;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    supported = gl !== null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    supported = false;
  }
  return supported;
}
