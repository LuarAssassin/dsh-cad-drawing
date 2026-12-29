import type { Point } from "../src/shared/types.ts";
import { describe, expect, it } from "vitest";
import {
  buildArrowPath,
  buildCloudPath,
  computeMeasurement,
  focusCameraOnBounds,
  measurementTotals,
  screenToWorld,
  visibleBbox,
  worldToScreen,
} from "../src/shared/viewer-tools.ts";

describe("world viewer tools", () => {
  const size = { width: 800, height: 400 };
  it("round-trips offsets with inverted y and exports the full unclamped view", () => {
    const camera = { cx: -120003.5, cy: 57000.25, pxPerWorld: 2.5 };
    expect(visibleBbox(camera, size)).toEqual([
      -120163.5, 56920.25, -119843.5, 57080.25,
    ]);
    for (const [x, y] of [
      [0, 0],
      [252, 123],
      [800, 400],
    ] as const) {
      const [u, v] = screenToWorld(camera, size, x, y);
      const actual = worldToScreen(camera, size, u, v);
      expect(actual[0]).toBeCloseTo(x, 9);
      expect(actual[1]).toBeCloseTo(y, 9);
    }
  });
  it("centers and pads text, keeping a finite scale for point hits", () => {
    const base = { min_x: 0, min_y: 0, max_x: 800, max_y: 400 };
    const hit = { min_x: 100, min_y: 40, max_x: 140, max_y: 50 };
    const camera = focusCameraOnBounds(hit, size, base, 2);
    expect(camera).toEqual({ cx: 120, cy: 45, pxPerWorld: 10 });
    expect(worldToScreen(camera, size, 120, 45)).toEqual([400, 200]);
    expect(
      focusCameraOnBounds({ ...hit, max_x: 100, max_y: 40 }, size, base)
        .pxPerWorld,
    ).toBe(48);
    const tiny = { min_x: 100, min_y: 40, max_x: 101, max_y: 40.5 };
    expect(focusCameraOnBounds(tiny, size, base, 2, 10000).pxPerWorld).toBe(
      400,
    );
  });
  it("uses local deltas for large-coordinate shoelace area and separate category units", () => {
    const points: Point[] = [
      [1e10, 1e10],
      [1e10 + 3, 1e10 + 4],
      [1e10 + 3, 1e10],
    ];
    const distance = computeMeasurement("distance", points.slice(0, 2))!;
    const length = computeMeasurement("polyline", points)!;
    const area = computeMeasurement("area", points)!;
    expect(distance).toMatchObject({ value: 5, segments: [5] });
    expect(length).toMatchObject({ value: 9, segments: [5, 4] });
    expect(area).toMatchObject({ value: 6, segments: [] });
    expect(
      computeMeasurement("area", [points[2]!, points[1]!, points[0]!]),
    ).toEqual(area);
    expect(computeMeasurement("distance", points)).toBeNull();
    expect(computeMeasurement("area", points.slice(0, 2))).toBeNull();
    expect(
      computeMeasurement("polyline", [
        [1, 1],
        [1, 1],
      ]),
    ).toBeNull();
    expect(
      measurementTotals([
        { ...distance, category: "one" },
        { ...length, category: "two" },
        { ...area, category: "one" },
      ]),
    ).toEqual({
      one: { count: 2, length: 5, area: 6 },
      two: { count: 1, length: 9, area: 0 },
    });
  });
  it("draws a closed cloud in either direction and a proportional two-sided arrow", () => {
    const cloud = buildCloudPath([0, 0], [100, 80]);
    expect(buildCloudPath([100, 80], [0, 0])).toBe(cloud);
    expect(cloud.match(/A/g)).toHaveLength(36);
    expect(cloud.endsWith("Z")).toBe(true);
    expect(buildCloudPath([1, 2], [1, 4])).toBe("");
    expect(buildArrowPath([0, 0], [100, 0])).toMatch(
      /^M0 0L100 0M100 0L83 5\.8\d*M100 0L83 -5\.8/,
    );
  });
});
