import type { VectorScene } from "../src/client/vector/vector-loader.ts";
import { describe, expect, it, vi } from "vitest";
import {
  base64ToBytes,
  TileLoader,
} from "../src/client/vector/vector-loader.ts";
import { sceneMeta } from "./helpers/vector-meta.ts";

function createScene(
  route: string | null,
  viewerQuery = vi.fn(async () => ({
    kind: "vectorTiles",
    data: "TVRWMQAAAAA=",
  })),
): { scene: VectorScene; viewerQuery: typeof viewerQuery } {
  return {
    scene: {
      api: { viewerQuery },
      token: "k".repeat(32),
      route,
      meta: sceneMeta(),
    },
    viewerQuery,
  };
}

describe("vector tile transport", () => {
  it("fetches uncompressed binary batches from the scoped route", async () => {
    const { scene, viewerQuery } = createScene("/api/miaotu/vector");
    const fetcher = vi.fn(
      async () =>
        new Response(new Uint8Array([77, 84, 86, 49, 0, 0, 0, 0]), {
          headers: { "content-type": "application/octet-stream" },
        }),
    );
    const loader = new TileLoader(scene, fetcher);
    const bytes = await loader.fetch([3, 1], new AbortController().signal);
    expect([...bytes]).toEqual([77, 84, 86, 49, 0, 0, 0, 0]);
    expect(fetcher).toHaveBeenCalledWith(
      `/api/miaotu/vector?t=${"k".repeat(32)}&ids=3,1`,
      expect.objectContaining({
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      }),
    );
    expect(viewerQuery).not.toHaveBeenCalled();
    expect(loader.transport).toBe("binary");
    expect(loader.stats).toMatchObject({
      requests: 1,
      rpcFallbacks: 0,
      bytes: 8,
    });
  });

  it("falls back to viewerQuery vectorTiles once the route is missing or unreachable", async () => {
    for (const fetcher of [
      vi.fn(
        async () =>
          new Response("not found", {
            status: 404,
            headers: { "content-type": "text/plain" },
          }),
      ),
      vi.fn(async () => {
        throw new TypeError("network down");
      }),
    ]) {
      const { scene, viewerQuery } = createScene("/api/miaotu/vector");
      const loader = new TileLoader(scene, fetcher);
      const bytes = await loader.fetch([0], new AbortController().signal);
      expect([...bytes.subarray(0, 4)]).toEqual([77, 84, 86, 49]);
      expect(viewerQuery).toHaveBeenCalledWith({
        kind: "vectorTiles",
        token: "k".repeat(32),
        ids: [0],
      });
      expect(loader.transport).toBe("rpc");
      await loader.fetch([1], new AbortController().signal);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(loader.stats.rpcFallbacks).toBe(2);
    }
  });

  it("surfaces tile rejections and aborts without silently switching transports", async () => {
    const { scene } = createScene("/api/miaotu/vector");
    const rejected = new TileLoader(
      scene,
      vi.fn(async () => new Response(null, { status: 422 })),
    );
    await expect(
      rejected.fetch([0], new AbortController().signal),
    ).rejects.toThrow(/rejected/);
    expect(rejected.transport).toBe("binary");
    const controller = new AbortController();
    controller.abort();
    const aborted = new TileLoader(
      scene,
      vi.fn(async () => {
        throw new DOMException("aborted", "AbortError");
      }),
    );
    await expect(aborted.fetch([0], controller.signal)).rejects.toThrow(
      /aborted/,
    );
    expect(aborted.transport).toBe("binary");
    expect([...base64ToBytes("AAEC/w==")]).toEqual([0, 1, 2, 255]);
    const { scene: none } = createScene(
      null,
      vi.fn(async () => ({ kind: "vectorTiles", data: "" })),
    );
    expect(new TileLoader(none).transport).toBe("rpc");
  });
});
