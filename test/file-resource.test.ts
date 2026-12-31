import { describe, expect, it } from "vitest";
import {
  computeVisibleWorldBbox,
  isCadDrawingPath,
  parseDshFileResourceAddress,
} from "../src/shared/file-resource.ts";

describe("local DSH resources", () => {
  const prefix = "dsh-resource://file/";
  it.each([
    ["absolute/Users/me/A%20%231.dwg", "/Users/me/A #1.dwg", undefined],
    [
      "session/id//work/%E7%A7%92%E5%9B%BE.dxf?view=1#layer",
      "/work/秒图.dxf",
      "id",
    ],
    ["session/id/%2Ftmp%2Ffile%2520.dwg", "/tmp/file%20.dwg", "id"],
    ["absolute/%2Ftmp%2Fa.dwg", "/tmp/a.dwg", undefined],
    ["session/id/C%3A%5CPlan.dxf", "C:/Plan.dxf", "id"],
    ["session/id/sub%20dir/Plan%20A.dwg", "sub dir/Plan A.dwg", "id"],
    ["absolute/C:/Plan.dxf", "C:/Plan.dxf", undefined],
    ["absolute//server/share/a.ncad", "//server/share/a.ncad", undefined],
    ["session/id///nas/a.dwg", "//nas/a.dwg", "id"],
    ["absolute/%2F%2Fnas%2Fa.dwg", "//nas/a.dwg", undefined],
  ])("decodes %s once", (address, path, sessionId) => {
    expect(parseDshFileResourceAddress(prefix + address)).toEqual({
      path,
      isRemoteHost: false,
      ...(sessionId ? { sessionId } : {}),
    });
  });
  it("flags remote hosts and excludes malformed addresses", () => {
    for (const address of [
      "session/id/t.dxf?view=1&host=vm%201",
      "absolute/t.dwg?host=box#p",
    ]) {
      expect(parseDshFileResourceAddress(prefix + address)?.isRemoteHost).toBe(
        true,
      );
    }
    for (const address of [
      "absolute/",
      "session//a.dwg",
      "session/no-path",
      "session/%xy/test",
      "absolute/%ZZ",
      "session/id/file?host=%A",
      "workspace/x",
      "absolute/%00",
    ]) {
      expect(parseDshFileResourceAddress(prefix + address)).toBeNull();
    }
    expect(parseDshFileResourceAddress("file:///tmp/a.dwg")).toBeNull();
    for (const name of ["a.DwG", "b.DXF", "c.ncad", "d.DWG..OCTET-stream"])
      expect(isCadDrawingPath(name)).toBe(true);
    for (const name of [
      "a.dwg.bak",
      "a.dwg.octet-stream",
      "dir.dwg/a",
      "pic.png",
    ])
      expect(isCadDrawingPath(name)).toBe(false);
  });
});

describe("world coordinates for a centered contain transform", () => {
  const frame = {
    containerWidth: 400,
    containerHeight: 200,
    naturalWidth: 800,
    naturalHeight: 400,
    scale: 1,
    tx: 0,
    ty: 0,
    viewportBounds: { min_x: -50, min_y: -20, max_x: 150, max_y: 80 },
  };
  it("clamps both axes including letterboxing and flips screen y", () => {
    expect(computeVisibleWorldBbox(frame)).toEqual([-50, -20, 150, 80]);
    expect(
      computeVisibleWorldBbox({ ...frame, scale: 2, tx: 100, ty: 50 }),
    ).toEqual([-25, 17.5, 75, 67.5]);
    expect(
      computeVisibleWorldBbox({ ...frame, containerHeight: 400, scale: 2 }),
    ).toEqual([0, -20, 100, 80]);
    expect(
      computeVisibleWorldBbox({ ...frame, containerWidth: 800, scale: 2 }),
    ).toEqual([-50, 5, 150, 55]);
    expect(computeVisibleWorldBbox({ ...frame, scale: 0.25 })).toEqual([
      -50, -20, 150, 80,
    ]);
    expect(computeVisibleWorldBbox({ ...frame, tx: 200, ty: -100 })).toEqual([
      -50, -20, 50, 30,
    ]);
  });
  it("rejects empty or offscreen views", () => {
    for (const patch of [
      { tx: 400 },
      { ty: -1000 },
      { naturalHeight: 0 },
      { containerWidth: 0 },
      { scale: NaN },
      { scale: -1 },
      { tx: Infinity },
      { viewportBounds: { ...frame.viewportBounds, max_y: -20 } },
    ]) {
      expect(computeVisibleWorldBbox({ ...frame, ...patch })).toBeNull();
    }
  });
});
