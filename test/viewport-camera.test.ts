import type {
  DetailRequest,
  RenderedSurface,
} from "../src/shared/viewport-camera.ts";
import { describe, expect, it } from "vitest";
import {
  computeSurfaceTransform,
  fitCameraToBounds,
  panCameraBy,
  planDetailRefinement,
  zoomCameraAt,
} from "../src/shared/viewport-camera.ts";

const base: RenderedSurface = {
  imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
  filePath: "base.png",
  width: 800,
  height: 400,
  viewportBounds: { min_x: 0, min_y: 0, max_x: 400, max_y: 200 },
};
const size = { width: 400, height: 200 };
const home = fitCameraToBounds(base.viewportBounds, size);
const cam = zoomCameraAt(home, 4, 0, 0, 1);

function rendered({
  bbox: [a, b, c, d],
  width,
  height,
}: DetailRequest): RenderedSurface {
  const ppw = 0.88 * Math.min(width / (c - a), height / (d - b));
  return {
    ...base,
    width,
    height,
    viewportBounds: {
      min_x: (a + c - width / ppw) / 2,
      max_x: (a + c + width / ppw) / 2,
      min_y: (b + d - height / ppw) / 2,
      max_y: (b + d + height / ppw) / 2,
    },
  };
}

describe("world camera", () => {
  it("keeps a cursor's world point through zoom and clamps both modes", () => {
    expect(home).toEqual({ cx: 200, cy: 100, pxPerWorld: 1 });
    for (const factor of [0.001, 2, 1000, 20000]) {
      const next = zoomCameraAt(home, factor, -111, 45, 1, "vector");
      expect(next.cx - 111 / next.pxPerWorld).toBeCloseTo(89, 12);
      expect(next.cy - 45 / next.pxPerWorld).toBeCloseTo(55, 12);
    }
    expect(zoomCameraAt(home, 100, 0, 0, 1, "diff").pxPerWorld).toBe(12);
    expect(zoomCameraAt(home, 100, 0, 0, 1, "static").pxPerWorld).toBe(48);
    expect(zoomCameraAt(home, 5000, 0, 0, 1, "raster").pxPerWorld).toBe(2048);
    expect(zoomCameraAt(home, 20000, 0, 0, 1, "vector").pxPerWorld).toBe(10000);
    expect(zoomCameraAt(home, 0, 0, 0, 1).pxPerWorld).toBe(0.25);
    expect(panCameraBy(cam, 100, 40)).toEqual({
      cx: 175,
      cy: 110,
      pxPerWorld: 4,
    });
  });

  it("aligns the real padded viewport with the base at subpixel offsets", () => {
    const next = panCameraBy(cam, 1.25, -0.5);
    const plan = planDetailRefinement(cam, size, base, null, 1);
    expect(plan).toEqual({
      action: "render",
      bbox: [134, 67, 266, 133],
      width: 600,
      height: 300,
    });
    if (plan.action !== "render") throw new Error("missing detail");
    expect(computeSurfaceTransform(next, size, base)).toBe(
      "translate3d(-598.75px, -300.5px, 0) scale(2, 2)",
    );
    expect(computeSurfaceTransform(next, size, rendered(plan))).toBe(
      "translate3d(-98.75px, -50.5px, 0) scale(1, 1)",
    );
  });

  it("retains overscan, replaces uncovered views and clears on zoom-out", () => {
    const plan = planDetailRefinement(cam, size, base, null, 1);
    if (plan.action !== "render") throw new Error("missing detail");
    const detail = rendered(plan);
    for (const [dx, action] of [
      [100, "keep"],
      [101, "render"],
      [1500, "none"],
    ] as const) {
      expect(
        planDetailRefinement(panCameraBy(cam, dx, 0), size, base, detail, 1)
          .action,
      ).toBe(action);
    }
    expect(planDetailRefinement(home, size, base, detail, 4).action).toBe(
      "clear-detail",
    );
    expect(
      planDetailRefinement({ ...cam, pxPerWorld: 2.3 }, size, base, null, 0.5)
        .action,
    ).toBe("clear-detail");
  });

  it("converges in one pass at clipped edges, narrow sizes and capped 2x resolutions", () => {
    for (const [width, height] of [
      [40, 30],
      [400, 200],
      [960, 1440],
      [3800, 2100],
      [5200, 700],
    ] as const) {
      const viewport = { width, height };
      for (const dpr of [1, 1.5, 2, 3]) {
        for (const [cx, cy] of [
          [200, 100],
          [0, 0],
          [399, 199],
          [-0.25, 100],
        ] as const) {
          const view = { cx, cy, pxPerWorld: Math.max(4, width / 80) };
          const plan = planDetailRefinement(view, viewport, base, null, dpr);
          if (plan.action !== "render") throw new Error("missing detail");
          expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(2400);
          expect(Math.min(plan.width, plan.height)).toBeGreaterThanOrEqual(256);
          expect(plan.bbox[0]).toBeGreaterThanOrEqual(0);
          expect(plan.bbox[3]).toBeLessThanOrEqual(200);
          expect(
            planDetailRefinement(view, viewport, base, rendered(plan), dpr),
          ).toEqual({ action: "keep" });
        }
      }
    }
  });
});
