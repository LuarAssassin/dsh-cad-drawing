import type { PreviewArtifact } from "../src/shared/types.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPngDataUrl } from "../src/host/preview-loader.ts";
import {
  createMiaotuPlugin,
  DEFAULT_CLI_VERSION,
  TYPERT_INVOCATIONS,
} from "../src/index.ts";
import {
  PreviewArtifactSchema,
  PreviewDrawingInputSchema,
} from "../src/typert/contract.ts";
import { MOCK_CLI_SCRIPT } from "./helpers/mock-cli.ts";

const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const expected = `data:image/png;base64,${png.toString("base64")}`;
let home: string;
let filePath: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "miaotu-preview-"));
  filePath = path.join(home, "output.png");
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function setup() {
  const binary = path.join(home, "cli.mjs");
  fs.writeFileSync(binary, MOCK_CLI_SCRIPT, { mode: 0o755 });
  return createMiaotuPlugin(
    {},
    {
      dshHome: home,
      initialConfig: { defaultRenderTheme: "light" },
      env: {
        ...process.env,
        MIAOTU_CLI_BIN: binary,
        MOCK_PREVIEW_DATA: png.toString("base64"),
      },
    },
  );
}

describe("bounded PNG hydration", () => {
  it("checks file type, all eight signature bytes and the exact cap", () => {
    expect(readPngDataUrl(filePath)).toBeUndefined();
    expect(readPngDataUrl(home)).toBeUndefined();
    fs.writeFileSync(filePath, png);
    expect(readPngDataUrl(filePath, png.length)).toBe(expected);
    expect(readPngDataUrl(filePath, png.length - 1)).toBeUndefined();
    fs.truncateSync(filePath, 12 * 1024 * 1024 + 1);
    expect(readPngDataUrl(filePath)).toBeUndefined();
    fs.writeFileSync(filePath, Buffer.from("89504e470d0a1a0b", "hex"));
    expect(readPngDataUrl(filePath)).toBeUndefined();
  });
  it("hydrates render and diff on record, set or late read while leaving PDFs alone", async () => {
    const plugin = setup();
    const artifact: PreviewArtifact = {
      filePath,
      title: "diff",
      kind: "diff",
      updatedAt: "now",
    };
    expect(await plugin.rpc.setLastPreview(artifact)).toEqual(artifact);
    fs.writeFileSync(filePath, png);
    expect((await plugin.rpc.getLastPreview())?.imageDataUrl).toBe(expected);
    expect(
      (await plugin.rpc.setLastPreview({ ...artifact, kind: "pdf" }))
        ?.imageDataUrl,
    ).toBeUndefined();
    expect((await plugin.rpc.setLastPreview(artifact))?.imageDataUrl).toBe(
      expected,
    );
    await plugin.tools
      .find((tool) => tool.name === "miaotu_render")!
      .execute({ file: "/tmp/a.dwg", out: filePath }, {});
    expect((await plugin.rpc.getState()).lastPreview).toMatchObject({
      kind: "render",
      imageDataUrl: expected,
      theme: "light",
    });
    await plugin.rpc.setLastPreview(null);
    expect(await plugin.rpc.getLastPreview()).toBeNull();
    await plugin.dispose();
  });
});

describe("previewDrawing", () => {
  it("has a strict direct codec and rejects malformed, non-CAD and remote requests", async () => {
    expect(DEFAULT_CLI_VERSION).toBe("1.0.1");
    const inv = TYPERT_INVOCATIONS.find(
      (item) => item.method === "previewDrawing",
    );
    expect(inv?.parameters[0]?.codec.schema).toBe(PreviewDrawingInputSchema);
    expect(inv?.result.schema).toBe(PreviewArtifactSchema);
    const plugin = setup();
    const run = vi.spyOn(plugin.cliRunner, "runJson");
    const input = { path: "/a.dwg", width: 256, height: 4096, sheet: 0 };
    expect(PreviewDrawingInputSchema.parse(input)).toEqual(input);
    for (const patch of [
      { width: 255 },
      { height: 4097 },
      { sheet: -1 },
      { sheet: 0.3 },
      { bbox: [1, 2, 3] },
      { extra: true },
      { path: "" },
    ]) {
      expect(
        PreviewDrawingInputSchema.safeParse({ ...input, ...patch }).success,
      ).toBe(false);
    }
    await expect(
      plugin.rpc.previewDrawing({
        path: "dsh-resource://file/session/s/file.dwg?host=vm",
      }),
    ).rejects.toThrow(/remote host/i);
    await expect(
      plugin.rpc.previewDrawing({ path: "file.txt" }),
    ).rejects.toThrow(/local/);
    await expect(
      plugin.rpc.previewDrawing({ ...input, bbox: [1, 1, 0, 0] }),
    ).rejects.toThrow(/bounds/);
    expect(run).not.toHaveBeenCalled();
    await plugin.dispose();
  });
  it("forwards options, keeps partial metadata, caps layers and prunes only old PNGs", async () => {
    const plugin = setup();
    const run = vi.spyOn(plugin.cliRunner, "runJson");
    const dir = path.join(home, "cache", "miaotu-preview");
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 10; i++) {
      const p = path.join(dir, `${i}.png`);
      fs.writeFileSync(p, png);
      fs.utimesSync(p, i + 1, i + 1);
    }
    fs.writeFileSync(path.join(dir, "keep.txt"), "keep");
    const preview = await plugin.rpc.previewDrawing({
      path: "dsh-resource://file/session/s//tmp/sample%20plan.dwg",
      layout: "Model",
      width: 1024,
      height: 768,
      hideLayers: ["WALL", "A 1"],
      sheet: 0,
      bbox: [-3, -2, 4, 5],
    });
    expect(PreviewArtifactSchema.parse(preview)).toMatchObject({
      sourceDrawing: "/tmp/sample plan.dwg",
      title: "sample plan.dwg",
      theme: "light",
      imageDataUrl: expected,
      activeSheet: 0,
      hiddenLayers: ["WALL", "A 1"],
      units: "mm",
      layerCount: 34,
      warning: { missingFontCount: 1 },
      sheets: [{ index: 0, entityCount: 3000 }],
    });
    expect(run).toHaveBeenCalledWith([
      "render",
      "/tmp/sample plan.dwg",
      "--out",
      preview.filePath,
      "--theme",
      "light",
      "--width",
      "1024",
      "--height",
      "768",
      "--layout",
      "Model",
      "--sheet",
      "0",
      "--bbox",
      "-3,-2,4,5",
      "--hide-layer",
      "WALL",
      "--hide-layer",
      "A 1",
    ]);
    expect(await plugin.rpc.getLastPreview()).toEqual(preview);
    expect(fs.readdirSync(dir).sort()).toEqual(
      [
        "3.png",
        "4.png",
        "5.png",
        "6.png",
        "7.png",
        "8.png",
        "9.png",
        "keep.txt",
        path.basename(preview.filePath),
      ].sort(),
    );
    const partial = await plugin.rpc.previewDrawing({
      path: "/tmp/partial.dwg",
    });
    expect(partial.sheets).toBeUndefined();
    expect(partial.layers).toHaveLength(60);
    expect(partial.layers?.[0]?.entityCount).toBe(70);
    expect(partial.layers?.at(-1)?.entityCount).toBe(11);
    expect(partial.units).toBe("mm");
    run.mockClear();
    const light = await plugin.rpc.previewDrawing({
      path: "/tmp/fast.dxf",
      includeMetadata: false,
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(light.layers).toBeUndefined();
    expect(light.imageDataUrl).toBe(expected);
    await plugin.dispose();
  });
});
