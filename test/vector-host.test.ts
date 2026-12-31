import type { DshConnectionFetchRoute } from "../src/shared/types.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTileIds } from "../src/host/bridge/binary-routes.ts";
import { FrameReader } from "../src/host/kernel/frame-protocol.ts";
import { createMiaotuPlugin } from "../src/index.ts";
import { decodeTileBatch } from "../src/shared/vector-wire.ts";
import { OpenVectorResultSchema } from "../src/typert/vector-schemas.ts";
import { MOCK_VECTOR_SERVE } from "./helpers/mock-vector-serve.ts";

const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "miaotu-vector-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function requests(): Array<Record<string, unknown>> {
  const file = path.join(home, "requests");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

function setup(
  options: { vector?: boolean; connection?: boolean; abandonMs?: number } = {},
) {
  const binary = path.join(home, "cli.mjs");
  fs.writeFileSync(binary, MOCK_VECTOR_SERVE, { mode: 0o755 });
  const routes: DshConnectionFetchRoute[] = [];
  let unregistered = 0;
  const ctx = options.connection
    ? {
        connection: {
          fetch: {
            register: (route: DshConnectionFetchRoute) => {
              routes.push(route);
              return () => {
                unregistered += 1;
              };
            },
          },
        },
      }
    : {};
  const plugin = createMiaotuPlugin(ctx, {
    dshHome: home,
    abandonedReplyMs: options.abandonMs,
    env: {
      ...process.env,
      MIAOTU_CLI_BIN: binary,
      MIAOTU_CLI_DISABLE_SERVE: "0",
      MOCK_LOG: path.join(home, "requests"),
      MOCK_PREVIEW_DATA: png.toString("base64"),
      MOCK_NO_VECTOR: options.vector === false ? "1" : "",
    },
  });
  return { plugin, routes, unregistered: () => unregistered };
}

describe("binary frame reader", () => {
  it("reads binary_length beyond the first 4096 header bytes", () => {
    const reader = new FrameReader(8192, 16);
    const line = JSON.stringify({ pad: "x".repeat(4096), binary_length: 3 });
    const binary = Buffer.from([1, 2, 3]);
    expect(reader.push(Buffer.from(`${line}\n`))).toBeUndefined();
    expect(reader.push(binary)).toEqual({ line, binary });
  });

  it("reassembles split headers and payloads and rejects oversized frames", () => {
    const reader = new FrameReader(64, 16);
    const body = Buffer.from([1, 2, 3, 4, 5]);
    const frame = Buffer.concat([
      Buffer.from('{"ok":true,"binary_length":5}\n'),
      body,
    ]);
    const parts = [
      frame.subarray(0, 3),
      frame.subarray(3, 31),
      frame.subarray(31),
    ];
    expect(reader.push(parts[0]!)).toBeUndefined();
    expect(reader.push(parts[1]!)).toBeUndefined();
    const reply = reader.push(parts[2]!);
    expect(reply?.line).toBe('{"ok":true,"binary_length":5}');
    expect([...(reply?.binary ?? [])]).toEqual([1, 2, 3, 4, 5]);
    expect(reader.push(Buffer.from('{"ok":true}\n'))).toEqual({
      line: '{"ok":true}',
    });
    expect(() => reader.push(Buffer.from('{"binary_length":99}\n'))).toThrow(
      /transfer limit/,
    );
    reader.reset();
    expect(() => reader.push(Buffer.alloc(80, 32))).toThrow(/output limit/);
    expect(parseTileIds("1,2,3")).toEqual([1, 2, 3]);
    for (const bad of [null, "", "1,,2", "../etc", "-1", "1e3", "1,2,"])
      expect(parseTileIds(bad)).toBeNull();
    expect(
      parseTileIds(Array.from({ length: 300 }).fill("1").join(",")),
    ).toBeNull();
  });
});

describe("vector & binary asset transport host", () => {
  it("negotiates vector capability on openDrawingSession and streams tiles over RPC fallback when no route is mounted", async () => {
    const { plugin } = setup();
    try {
      const opened = await plugin.assets.openVector({ path: "/tmp/plan.dwg" });
      expect(OpenVectorResultSchema.parse(opened)).toEqual(opened);
      if (!opened.supported) throw new Error("expected vector support");
      expect(opened.route).toBeNull();
      expect(opened.meta.origin).toEqual([1e6 + 50, 2e6 + 25]);
      expect(opened.meta.levels.at(-1)?.refPpw).toBeNull();
      expect(opened.token).toMatch(/^[\w-]{32}$/);

      const tileRes = await plugin.rpc.viewerQuery({
        kind: "vectorTiles",
        token: opened.token,
        ids: [0, 1],
      });
      if (tileRes.kind !== "vectorTiles") throw new Error("expected tiles");
      const tiles = decodeTileBatch(
        new Uint8Array(Buffer.from(tileRes.data, "base64")),
      );
      expect(
        tiles.map((tile) => [tile.id, tile.segments, tile.triangleVertices]),
      ).toEqual([
        [0, 2, 3],
        [1, 3, 0],
      ]);
      expect(tiles[0]?.origin).toEqual([1e6 + 50, 2e6 + 25]);

      await expect(
        plugin.rpc.viewerQuery({
          kind: "vectorTiles",
          token: opened.token,
          ids: [7],
        }),
      ).rejects.toThrow(/Unknown vector tile/);
      await expect(
        plugin.rpc.viewerQuery({
          kind: "vectorTiles",
          token: "x".repeat(32),
          ids: [0],
        }),
      ).rejects.toThrow(/Unknown vector handle/);
      expect(
        await plugin.rpc.viewerQuery({
          kind: "closeVector",
          token: opened.token,
        }),
      ).toEqual({
        kind: "closeVector",
        closed: true,
      });

      const viewport = await plugin.rpc.viewerQuery({
        kind: "rasterViewport",
        path: "/tmp/plan.dwg",
        width: 300,
        height: 300,
      });
      if (viewport.kind !== "rasterViewport")
        throw new Error("expected rasterViewport");
      const readBack = await plugin.rpc.viewerQuery({
        kind: "readAsset",
        token: viewport.asset.token,
      });
      expect(readBack).toMatchObject({
        kind: "readAsset",
        dataBase64: png.toString("base64"),
      });

      const methods = requests().filter((r) => r.method);
      expect(methods.find((r) => r.method === "render")?.binary_png).toBe(true);
      expect(new Set(methods.map((r) => r.pid)).size).toBe(1);
    } finally {
      await plugin.dispose();
    }
  });

  it("serves owner-scoped binary vector tiles and binary assets on /api/miaotu/{vector,asset}", async () => {
    const { plugin, routes, unregistered } = setup({ connection: true });
    try {
      expect(routes.map((r) => r.path)).toEqual([
        "/api/miaotu/vector",
        "/api/miaotu/asset",
      ]);
      const vectorRoute = routes[0]!;
      const assetRoute = routes[1]!;

      const opened = await plugin.assets.openVector({ path: "/tmp/plan.dwg" });
      if (!opened.supported) throw new Error("expected vector support");
      expect(opened.route).toBe("api/miaotu/vector");

      const getVec = (query: string, method = "GET") =>
        vectorRoute.fetch(
          new Request(`http://host/api/miaotu/vector?${query}`, { method }),
        );
      const ok = await getVec(`t=${opened.token}&ids=1,0`);
      expect(ok.status).toBe(200);
      expect(ok.headers.get("content-type")).toBe("application/octet-stream");
      expect(ok.headers.get("cache-control")).toBe("no-store, no-transform");
      const bytes = new Uint8Array(await ok.arrayBuffer());
      expect(decodeTileBatch(bytes).map((tile) => tile.id)).toEqual([1, 0]);
      expect((await getVec(`t=${opened.token}&ids=0`, "HEAD")).status).toBe(
        200,
      );
      expect((await getVec(`t=${"y".repeat(32)}&ids=0`)).status).toBe(404);
      expect((await getVec(`t=${opened.token}&ids=a`)).status).toBe(400);
      expect((await getVec(`t=${opened.token}&ids=9`)).status).toBe(422);

      const memAsset = plugin.assets.registerMemoryAsset({
        bytes: png,
        mediaType: "image/png",
        fileName: "审图截图.png",
      });
      expect(memAsset.route).toBe("api/miaotu/asset");
      const assetRes = await assetRoute.fetch(
        new Request(
          `http://host/api/miaotu/asset?t=${memAsset.token}&download=1`,
        ),
      );
      expect(assetRes.status).toBe(200);
      expect(assetRes.headers.get("content-type")).toBe("image/png");
      expect(assetRes.headers.get("content-disposition")).toContain(
        "filename*=UTF-8''",
      );
      expect(Buffer.from(await assetRes.arrayBuffer())).toEqual(png);
    } finally {
      await plugin.dispose();
    }
    expect(unregistered()).toBe(2);
  });

  it("falls back cleanly without vector capability and recovers from wedged daemon requests", async () => {
    const noVec = setup({ vector: false });
    try {
      expect(
        await noVec.plugin.assets.openVector({ path: "/tmp/plan.dwg" }),
      ).toEqual({
        supported: false,
        reason: "cli",
      });
    } finally {
      await noVec.plugin.dispose();
    }

    const { plugin } = setup({ abandonMs: 400 });
    try {
      const renders = () => requests().filter((r) => r.method === "render");
      const waitForRender = (file: string) =>
        vi.waitFor(() => expect(renders().map((r) => r.file)).toContain(file), {
          timeout: 3000,
        });

      const superseded = plugin.rpc.viewerQuery({
        kind: "rasterViewport",
        requestKey: "canvas",
        width: 300,
        path: "/tmp/slow.dwg",
      });
      const aborted = expect(superseded).rejects.toMatchObject({
        name: "AbortError",
      });
      await waitForRender("/tmp/slow.dwg");
      const latest = await plugin.rpc.viewerQuery({
        kind: "rasterViewport",
        requestKey: "canvas",
        width: 300,
        path: "/tmp/latest.dwg",
      });
      await aborted;
      if (latest.kind !== "rasterViewport") throw new Error("expected raster");
      expect(latest.width).toBe(300);

      const wedged = plugin.rpc.viewerQuery({
        kind: "rasterViewport",
        requestKey: "canvas",
        width: 300,
        path: "/tmp/wedge.dwg",
      });
      const wedgeAbort = expect(wedged).rejects.toMatchObject({
        name: "AbortError",
      });
      await waitForRender("/tmp/wedge.dwg");
      const recovered = await plugin.rpc.viewerQuery({
        kind: "rasterViewport",
        requestKey: "canvas",
        width: 300,
        path: "/tmp/after.dwg",
      });
      await wedgeAbort;
      if (recovered.kind !== "rasterViewport")
        throw new Error("expected raster");
      expect(recovered.width).toBe(300);
      const after = renders();
      expect(after.at(-1)?.file).toBe("/tmp/after.dwg");
      expect(after.at(-1)?.pid).not.toBe(after.at(0)?.pid);
    } finally {
      await plugin.dispose();
    }
  });
});
