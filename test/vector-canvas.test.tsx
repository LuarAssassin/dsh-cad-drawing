import type { MiaotuRpcApi } from "../src/shared/types.ts";
import type { VectorSceneMeta } from "../src/shared/vector-types.ts";
import * as React from "react";
import { act } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MiaotuSidebarPreview } from "../src/client/sidebar-preview.tsx";
import { artifact as base, mount } from "./helpers/canvas.tsx";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

type Call = [name: string, args: unknown[]];
const calls: Call[] = [];
let lose = vi.fn();

function fakeGl() {
  return new Proxy(
    {},
    {
      get(_, key) {
        if (typeof key !== "string") return undefined;
        if (/^[A-Z0-9_]+$/.test(key)) return key.length;
        if (key === "isContextLost") return () => false;
        if (key === "getShaderParameter" || key === "getProgramParameter")
          return () => true;
        if (key === "getExtension")
          return () => ({ loseContext: () => lose() });
        if (key === "getUniformLocation")
          return (_program: unknown, name: string) => ({ name });
        return (...args: unknown[]) => {
          calls.push([key, args]);
          return {};
        };
      },
    },
  );
}

const ORIGIN: [number, number] = [4_450_039.0779, 2_993_605.7178];
const [x, y] = ORIGIN;
const bounds: VectorSceneMeta["bounds"] = [x - 200, y - 100, x + 200, y + 100];
const [min_x, min_y, max_x, max_y] = bounds;
const artifact = { ...base, viewportBounds: { min_x, min_y, max_x, max_y } };
const meta: VectorSceneMeta = {
  origin: ORIGIN,
  bounds,
  fitBounds: bounds,
  segmentCount: 2,
  triangleVertexCount: 3,
  levels: [
    { refPpw: null, firstTile: 0, tileCount: 1, segments: 2, triangles: 1 },
  ],
  tiles: [[0, ...bounds, ...ORIGIN, 2, 3, 1]],
  layers: [
    { name: "pipes", color: "#fff", visible: true },
    { name: "walls", color: "#fff", visible: true },
  ],
  patterns: [{ elements: [0, 0, 0, 0, 0, 0, 0, 0], count: 0, total: 0 }],
};

function batch() {
  const bytes = new Uint8Array(8 + 32 + 2 * 36 + 3 * 16);
  const view = new DataView(bytes.buffer);
  bytes.set([0x4d, 0x54, 0x56, 0x31]);
  view.setUint32(4, 1, true);
  view.setUint32(12, 2, true);
  view.setUint32(16, 3, true);
  view.setFloat64(24, x, true);
  view.setFloat64(32, y, true);
  view.setFloat32(40, -200, true);
  view.setFloat32(40 + 36, 200, true);
  return Buffer.from(bytes).toString("base64");
}

function vectorApi(failTiles = false): MiaotuRpcApi {
  return {
    ...createMockApi(createMockSnapshot(false)),
    openVector: vi.fn(async () => ({
      supported: true as const,
      token: "t".repeat(32),
      route: null,
      meta,
    })),
    readVectorTiles: vi.fn(async () => {
      if (failTiles) throw new Error("tile transport down");
      return { data: batch() };
    }),
    closeVector: vi.fn(async () => ({ closed: true })),
  };
}

const names = (name: string) => calls.filter(([n]) => n === name);
const original = HTMLCanvasElement.prototype.getContext;
let available = true;

beforeAll(() => {
  Object.assign(globalThis, { WebGL2RenderingContext: class {} });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: (kind: string) => (kind === "webgl2" && available ? fakeGl() : null),
  });
});
afterAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: original,
  });
});

describe("webGL2 vector viewport", () => {
  it("renders resident vector tiles with zero RPCs for zoom, pan, theme and layers", async () => {
    calls.length = 0;
    lose = vi.fn();
    const api = vectorApi();
    const { container, canvas, wheel, pointer, button } = mount(
      <MiaotuSidebarPreview api={api} artifact={artifact} />,
    );
    wheel(0);
    await vi.waitFor(() => expect(canvas.dataset.renderer).toBe("webgl2"));
    expect(api.openVector).toHaveBeenCalledWith({
      path: "/tmp/sample.dwg",
      layout: undefined,
    });
    expect(api.readVectorTiles).toHaveBeenCalledWith({
      token: "t".repeat(32),
      ids: [0],
    });
    const host = container.querySelector<HTMLElement>(".mt-gl-host")!;
    expect(host.style.visibility).toBe("visible");
    expect(host.dataset.vectorResident).toBe("1");
    expect(container.querySelector<HTMLElement>("img")?.style.visibility).toBe(
      "hidden",
    );
    const rpc = () =>
      vi.mocked(api.previewDrawing).mock.calls.length +
      vi.mocked(api.readVectorTiles!).mock.calls.length +
      vi.mocked(api.openVector!).mock.calls.length;
    const before = rpc();
    for (let i = 0; i < 6; i++) wheel(-120, 200, 120);
    pointer("pointerdown", 100, 50);
    pointer("pointermove", 180, 90);
    pointer("pointerup", 180, 90);
    await new Promise((resolve) => setTimeout(resolve, 120));
    const instanced = names("drawArraysInstanced");
    expect(instanced.length).toBeGreaterThan(1);
    expect(instanced.at(-1)?.[1]).toEqual(["TRIANGLES".length, 0, 6, 2]);
    const cam = names("uniform2f").filter(
      ([, [loc]]) => (loc as { name: string }).name === "u_cam",
    );
    const [, [, camX, camY]] = cam.at(-1)!;
    expect(Math.abs(Number(camX))).toBeLessThan(400);
    expect(Math.abs(Number(camY))).toBeLessThan(400);
    await act(async () => button("Paper").click());
    expect(container.querySelector('[data-paper="true"]')).toBeTruthy();
    await act(async () => button("Layers").click());
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-state="hidden"]')!
        .click(),
    );
    const uploads = names("texImage2D").length;
    await act(async () => button("Apply").click());
    await new Promise((resolve) => setTimeout(resolve, 60));
    const layerUpload = names("texImage2D").slice(uploads).at(-1)?.[1];
    expect(layerUpload?.at(-1)).toBeInstanceOf(Uint8Array);
    expect([...(layerUpload?.at(-1) as Uint8Array).subarray(0, 8)]).toEqual([
      0, 0, 64, 255, 255, 0, 64, 255,
    ]);
    const themes = names("uniform1i").filter(
      ([, [loc]]) => (loc as { name: string }).name === "u_theme",
    );
    expect(themes.at(-1)?.[1][1]).toBe(1);
    expect(rpc()).toBe(before);
    expect(canvas.dataset.renderer).toBe("webgl2");
    wheel(-2300, 0, 0);
    expect(
      Number.parseInt(
        container.querySelector("output")?.textContent ?? "0",
        10,
      ),
    ).toBeGreaterThan(4800);
    expect(button("Zoom in").disabled).toBe(false);
    wheel(-5000, 0, 0);
    expect(container.querySelector("output")?.textContent).toBe("1000000%");
    expect(button("Zoom in").disabled).toBe(true);
    expect(rpc()).toBe(before);
    act(() => {
      canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(container.querySelector("output")?.textContent).toBe("100%");
  });

  it("restores after context loss and disposes every GPU resource on unmount", async () => {
    calls.length = 0;
    lose = vi.fn();
    const api = vectorApi();
    const { container, canvas, wheel, unmount } = mount(
      <MiaotuSidebarPreview api={api} artifact={artifact} />,
    );
    wheel(0);
    await vi.waitFor(() => expect(canvas.dataset.renderer).toBe("webgl2"));
    const gl = container.querySelector("canvas.mt-gl")!;
    const beforeLoss = names("createBuffer").length;
    act(() => {
      gl.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    });
    act(() => {
      gl.dispatchEvent(new Event("webglcontextrestored"));
    });
    await vi.waitFor(() =>
      expect(api.readVectorTiles).toHaveBeenCalledTimes(2),
    );
    const live = names("createBuffer").length - beforeLoss;
    expect(live).toBe(2);
    unmount();
    expect(names("deleteBuffer")).toHaveLength(live);
    expect(names("deleteProgram")).toHaveLength(2);
    expect(lose).toHaveBeenCalled();
    expect(container.querySelector("canvas.mt-gl")).toBeNull();
    await vi.waitFor(() =>
      expect(api.closeVector).toHaveBeenCalledWith({ token: "t".repeat(32) }),
    );
  });

  it("falls back to the raster viewer when tiles fail or WebGL2 is unavailable", async () => {
    const failing = vectorApi(true);
    const first = mount(
      <MiaotuSidebarPreview api={failing} artifact={artifact} />,
    );
    await act(async () => first.wheel(0));
    await act(async () => {
      await vi.waitFor(() =>
        expect(failing.readVectorTiles).toHaveBeenCalledTimes(2),
      );
    });
    expect(first.container.querySelector(".mt-gl-host")).toBeNull();
    expect(first.canvas.dataset.renderer).toBe("raster");
    expect(
      first.container.querySelector<HTMLElement>("img")?.style.visibility,
    ).toBe("");
    first.unmount();
    vi.resetModules();
    const api = vectorApi();
    available = false;
    const { MiaotuSidebarPreview: FreshPreview } = await import(
      "../src/client/sidebar-preview.tsx"
    );
    const second = mount(<FreshPreview api={api} artifact={artifact} />);
    try {
      await act(async () => second.wheel(0));
      expect(api.openVector).not.toHaveBeenCalled();
      expect(api.readVectorTiles).not.toHaveBeenCalled();
      expect(second.container.querySelector(".mt-gl-host")).toBeNull();
      expect(second.canvas.dataset.renderer).toBe("raster");
      expect(second.container.querySelector("img")?.style.visibility).toBe("");
    } finally {
      second.unmount();
      available = true;
    }
    const diff = vectorApi();
    const third = mount(
      <MiaotuSidebarPreview
        api={diff}
        artifact={{ ...artifact, kind: "diff" }}
      />,
    );
    await act(async () => third.wheel(0));
    expect(diff.openVector).not.toHaveBeenCalled();
    expect(third.canvas.dataset.renderer).toBe("raster");
  });
});
