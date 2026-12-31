import * as React from "react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { MiaotuSidebarPreview } from "../src/client/index.tsx";
import { artifact, mount } from "./helpers/canvas.tsx";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

function open(serve: boolean) {
  const api = createMockApi(createMockSnapshot(false));
  const view = mount(
    <MiaotuSidebarPreview
      api={api}
      artifact={{
        ...artifact,
        units: "mm",
        snapSupported: serve,
        hiddenLayers: ["A"],
        dimmedLayers: ["B"],
      }}
    />,
  );
  const { container, button, wheel, pointer } = view;
  wheel(0);
  const click = async (label: string) =>
    act(async () => {
      button(label).click();
    });
  const point = async (x: number, y: number) => {
    pointer("pointerdown", x, y);
    pointer("pointerup", x, y);
    await act(async () => {
      await Promise.resolve();
    });
  };
  function fill(selector: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(selector)!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  return { ...view, api, click, point, fill };
}

describe("sidebar CAD gestures", () => {
  for (const serve of [true, false]) {
    it(`records distance, polyline and area, persists to ledger and exports both tables (serve=${serve})`, async () => {
      const { click, point, api, container, canvas } = open(serve);
      await click("Measure");
      expect(canvas.style.cursor).toBe("crosshair");
      await point(10, 20);
      await point(13, 24);
      await click("Add to list");
      await click("Polyline");
      await point(10, 20);
      await point(13, 24);
      await point(13, 20);
      await click("Finish");
      await click("Add to list");
      await click("Area");
      await point(10, 20);
      await point(13, 24);
      await point(13, 20);
      await act(async () => {
        canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      });
      expect(container.querySelector("polygon")).toBeTruthy();
      await click("Add to list");
      expect(
        container.querySelector('[data-testid="miaotu-measure-total"]')
          ?.textContent,
      ).toContain("14 mm · 6 mm²");
      for (const format of ["xlsx", "csv"] as const) {
        await click(format === "xlsx" ? "Export Excel" : "Export CSV");
        expect(api.exportFromViewer).toHaveBeenLastCalledWith(
          expect.objectContaining({
            kind: "table",
            format,
            records: [
              expect.objectContaining({ kind: "distance", value: 5 }),
              expect.objectContaining({
                kind: "polyline",
                value: 9,
                segments: [5, 4],
              }),
              expect.objectContaining({ kind: "area", value: 6 }),
            ],
          }),
        );
        expect(
          container.querySelector('[data-testid="miaotu-export-path"]')
            ?.textContent,
        ).toContain(format);
      }
      const snapCalls = vi
        .mocked(api.viewerQuery)
        .mock.calls.filter(([q]) => q.kind === "snap");
      expect(snapCalls.length).toBe(serve ? 8 : 0);
      await click("Remove");
      expect(
        container.querySelector('[data-testid="miaotu-measure-total"]')
          ?.textContent,
      ).toContain("9 mm");
    });

    it(`draws and exports redlines using the exact visible world bbox (serve=${serve})`, async () => {
      const { api, canvas, container, click, pointer, point, fill, wheel } =
        open(serve);
      await click("Markup");
      pointer("pointerdown", 30, 40);
      pointer("pointermove", 150, 90);
      expect(canvas.querySelector('[data-mark="cloud"]')).toBeTruthy();
      pointer("pointerup", 150, 90);
      await click("Arrow");
      pointer("pointerdown", 50, 60);
      pointer("pointerup", 70, 70);
      await click("Text");
      fill('[data-testid="miaotu-mark-text"]', "review");
      await point(70, 80);
      expect(canvas.querySelectorAll("[data-mark]")).toHaveLength(3);
      wheel(-Math.log(2) * 500);
      await click("Export marked PDF");
      expect(container.querySelectorAll(".mt-drawer")).toHaveLength(1);
      await click("Export vector PDF");
      expect(api.exportFromViewer).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "pdf",
          mode: "view",
          color: "paper",
          bbox: [100, 50, 300, 150],
          hideLayers: ["A"],
          dimLayers: ["B"],
          marks: [
            { kind: "cloud", a: [20, 180], b: [140, 130] },
            { kind: "arrow", a: [40, 160], b: [60, 150] },
            { kind: "text", a: [60, 140], height: 18, text: "review" },
          ],
        }),
      );
      expect(container.querySelector('[data-rasters="0"]')).toBeTruthy();
      await click("Markup");
      await click("Undo");
      expect(canvas.querySelectorAll("[data-mark]")).toHaveLength(2);
      await click("Clear");
      expect(canvas.querySelectorAll("[data-mark]")).toHaveLength(2);
      await click("Confirm");
      expect(canvas.querySelectorAll("[data-mark]")).toHaveLength(0);
    });
  }

  it("snaps the pointer at 12 CSS pixels, keeps middle pan and releases tools with Escape", async () => {
    vi.useFakeTimers();
    const { api, canvas, click, pointer, transform, wheel } = open(true);
    const baseQuery = api.viewerQuery;
    vi.mocked(api.viewerQuery).mockImplementation(async (input) => {
      if (input.kind === "snap") {
        return {
          kind: "snap",
          hit: { kind: "intersection", x: 200, y: 100, distance: 0 },
          elapsedMs: 1,
        };
      }
      return baseQuery(input);
    });
    await click("Measure");
    wheel(-Math.log(2) * 500);
    pointer("pointermove", 209, 120);
    pointer("pointermove", 210, 120);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(35);
    });
    const snapCalls = vi
      .mocked(api.viewerQuery)
      .mock.calls.filter(([q]) => q.kind === "snap");
    expect(snapCalls).toHaveLength(1);
    expect(snapCalls[0]?.[0]).toEqual(
      expect.objectContaining({
        kind: "snap",
        tolerance: 6,
        hideLayers: ["A"],
      }),
    );
    expect(canvas.querySelector('[data-kind="intersection"]')).toBeTruthy();
    const before = transform();
    pointer("pointerdown", 60, 60, 1);
    pointer("pointermove", 90, 90, 1);
    pointer("pointerup", 90, 90, 1);
    expect(transform()).not.toBe(before);
    act(() => {
      canvas.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(canvas.style.cursor).toBe("grab");
  });

  it("supports Shift+drag marquee entity picking and status bar selection clearing", async () => {
    const { api, canvas, container, pointer } = open(true);
    pointer("pointerdown", 30, 40, 0, true);
    pointer("pointermove", 120, 100, 0, true);
    expect(
      canvas.querySelector('[data-testid="miaotu-select-marquee"]'),
    ).toBeTruthy();
    pointer("pointerup", 120, 100, 0, true);
    await vi.waitFor(() =>
      expect(api.viewerQuery).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "pick",
          path: "/tmp/sample.dwg",
          hideLayers: ["A"],
        }),
      ),
    );
    await vi.waitFor(() =>
      expect(
        canvas
          .querySelector('[data-testid="miaotu-selected-entity"]')
          ?.getAttribute("data-selected-handle"),
      ).toBe("3F9A"),
    );
    const pill = container.querySelector<HTMLButtonElement>(
      '[data-testid="miaotu-selected-pill"]',
    )!;
    expect(pill.textContent).toContain("1");
    act(() => pill.click());
    expect(
      canvas.querySelector('[data-testid="miaotu-selected-entity"]'),
    ).toBeNull();
  });
});
