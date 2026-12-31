import type { RefineDetailSurfaceInput } from "../src/client/canvas/use-viewport-refine.ts";
import type { DetailRequest } from "../src/shared/viewport-camera.ts";
import * as React from "react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { MiaotuInteractiveCanvas } from "../src/client/canvas/interactive-canvas.tsx";
import { MiaotuSidebarPreview } from "../src/client/index.tsx";
import { getLocaleBundle } from "../src/client/shell/i18n.ts";
import { artifact, mount } from "./helpers/canvas.tsx";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

function response({
  bbox: [a, b, c, d],
  width,
  height,
}: DetailRequest): RefineDetailSurfaceInput {
  const ppw = Math.min(width / (c - a), height / (d - b)) * 0.88;
  return {
    imageDataUrl: artifact.assetUrl!,
    filePath: artifact.filePath,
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

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const detailSelector = '[data-testid="miaotu-surface-detail"]';
const baseSelector = '[data-testid="miaotu-surface-base"]';

describe("interactive CAD viewport", () => {
  it("flies to the selected text bounds, sharpens and steps through results", async () => {
    vi.useFakeTimers();
    const api = createMockApi(createMockSnapshot(false));
    const { container, button, transform } = mount(
      <MiaotuSidebarPreview api={api} artifact={{ ...artifact, sheets: [] }} />,
    );
    act(() => button("Search").click());
    const input = container.querySelector<HTMLInputElement>(
      '[data-testid="miaotu-search-input"]',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "pipe");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await advance(225);
    expect(api.viewerQuery).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "search", query: "pipe" }),
    );
    await advance(300);
    await advance(5);
    expect(
      container.querySelector('[data-testid="miaotu-search-highlight"]'),
    ).toBeTruthy();
    expect(container.querySelector(detailSelector)).toBeTruthy();
    const first = transform();
    act(() => button("Next").click());
    await advance(300);
    expect(transform()).not.toBe(first);
    expect(
      container.querySelector('[data-testid="miaotu-search-count"]')
        ?.textContent,
    ).toBe("2 / 2");
  });

  it("refines during drags with one coalesced in-flight request and never removes the base", async () => {
    vi.useFakeTimers();
    const pending: Array<(image: RefineDetailSurfaceInput) => void> = [];
    const plans: DetailRequest[] = [];
    const request = vi.fn(
      (plan: DetailRequest) =>
        new Promise<RefineDetailSurfaceInput>((resolve) => {
          plans.push(plan);
          pending.push(resolve);
        }),
    );
    const { wheel, pointer, container, transform, canvas } = mount(
      <MiaotuInteractiveCanvas
        artifact={artifact}
        t={getLocaleBundle("en")}
        onRequestDetail={request}
      />,
    );
    const baseImage = container.querySelector(baseSelector);
    expect(canvas.dataset.renderer).toBe("raster");
    wheel(-Math.log(4) * 500);
    await advance(16);
    expect(request).toHaveBeenCalledTimes(1);
    wheel(-Math.log(1.5) * 500);
    pointer("pointerdown", 100, 50);
    pointer("pointermove", 160, 30);
    await advance(400);
    expect(request).toHaveBeenCalledTimes(1);
    expect(transform()).toContain("translate3d(");
    await act(async () => pending[0]?.(response(plans[0]!)));
    expect(request).toHaveBeenCalledTimes(2);
    expect(plans[1]?.bbox).not.toEqual(plans[0]?.bbox);
    expect(container.querySelector(detailSelector)).toBeTruthy();
    pointer("pointermove", 560, 30);
    pointer("pointerup", 560, 30);
    await advance(400);
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => pending[1]?.(response(plans[1]!)));
    await advance(100);
    expect(request).toHaveBeenCalledTimes(3);
    await act(async () => pending[2]?.(response(plans[2]!)));
    await advance(400);
    expect(request).toHaveBeenCalledTimes(3);
    expect(container.querySelector(baseSelector)).toBe(baseImage);
    wheel(Math.log(8) * 500);
    expect(container.querySelector(detailSelector)).toBeNull();
    await advance(500);
    expect(request).toHaveBeenCalledTimes(3);
    act(() => {
      canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(container.querySelector("output")?.textContent).toBe("100%");
  });

  it("never aborts in-flight refinements and drops results after Fit", async () => {
    vi.useFakeTimers();
    const pending: Array<(image: RefineDetailSurfaceInput) => void> = [];
    const request = vi.fn(
      () =>
        new Promise<RefineDetailSurfaceInput>((resolve) =>
          pending.push(resolve),
        ),
    );
    const refining = vi.fn();
    const baseDetail: RefineDetailSurfaceInput = {
      imageDataUrl: artifact.assetUrl!,
      filePath: artifact.filePath,
      width: artifact.width!,
      height: artifact.height!,
      viewportBounds: artifact.viewportBounds!,
    };
    const { wheel, button, container } = mount(
      <MiaotuInteractiveCanvas
        artifact={artifact}
        t={getLocaleBundle("en")}
        onRequestDetail={request}
        onRefining={refining}
      />,
    );
    wheel(-700);
    await advance(16);
    expect(request).toHaveBeenCalledTimes(1);
    await advance(219);
    expect(refining).not.toHaveBeenCalledWith(true);
    await advance(1);
    expect(refining).toHaveBeenLastCalledWith(true);
    wheel(-300);
    await advance(400);
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => pending[0]?.({ ...baseDetail, width: 1024 }));
    expect(
      container.querySelector<HTMLImageElement>(detailSelector)?.style.width,
    ).toBe("1024px");
    expect(request).toHaveBeenCalledTimes(2);
    act(() => button("Fit").click());
    await act(async () => pending[1]?.(baseDetail));
    expect(container.querySelector(detailSelector)).toBeNull();
    expect(refining).toHaveBeenLastCalledWith(false);
  });

  it("bounds diff zoom and supports unreferenced images without requesting detail", async () => {
    vi.useFakeTimers();
    for (const input of [
      {
        ...artifact,
        kind: "diff" as const,
        addedSegments: 10,
        removedSegments: 4,
        hotspotsCount: 2,
      },
      { ...artifact, viewportBounds: null },
    ]) {
      const api = createMockApi(createMockSnapshot(false));
      const { wheel, button, container } = mount(
        <MiaotuSidebarPreview artifact={input} api={api} />,
      );
      const zoom = () => container.querySelector("output")?.textContent;
      wheel(-5000);
      expect(zoom()).toBe(input.kind === "diff" ? "1200%" : "4800%");
      await advance(500);
      expect(api.openDrawingSession).not.toHaveBeenCalled();
      expect(
        vi
          .mocked(api.viewerQuery)
          .mock.calls.filter(([q]) => q.kind === "rasterViewport"),
      ).toHaveLength(0);
      wheel(5000);
      expect(zoom()).toBe("25%");
      act(() => button("Fit").click());
      act(() => button("Zoom in").click());
      expect(zoom()).toBe("125%");
      act(() => button("Zoom out").click());
      expect(zoom()).toBe("100%");
    }
  });

  it("shows drawing technical info in a popover and uses a compact sheet dropdown for 4+ sheets", async () => {
    const api = createMockApi(createMockSnapshot(false));
    const manySheets = Array.from({ length: 5 }, (_, index) => ({
      index,
      title: `Plan ${index}`,
      width: 200,
      height: 100,
      entityCount: 50,
    }));
    const { container } = mount(
      <MiaotuSidebarPreview
        api={api}
        artifact={{
          ...artifact,
          entityCount: 168110,
          elapsedMs: 37,
          units: "mm",
          sheets: manySheets,
        }}
      />,
    );
    const status = container.querySelector(".mt-status");
    expect(status?.textContent).not.toContain("37 ms");
    expect(status?.textContent).not.toContain("400×200");
    expect(
      container.querySelector('[data-testid="miaotu-drawing-info-panel"]'),
    ).toBeNull();
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-drawing-info-btn"]',
        )!
        .click();
    });
    const info = container.querySelector(
      '[data-testid="miaotu-drawing-info-panel"]',
    );
    expect(info?.textContent).toContain("168,110");
    expect(info?.textContent).toContain("mm");

    const spaceTrigger = container.querySelector<HTMLButtonElement>(
      '[data-testid="miaotu-space-trigger"]',
    )!;
    expect(spaceTrigger).toBeTruthy();
    act(() => spaceTrigger.click());
    const menu = container.querySelector('[data-testid="miaotu-space-menu"]')!;
    expect(menu).toBeTruthy();
    const sheetBtn = Array.from(menu.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("#3 Plan 3"),
    )!;
    await act(async () => {
      sheetBtn.click();
    });
    expect(api.openDrawingSession).toHaveBeenCalledWith(
      expect.objectContaining({ sheet: 3 }),
    );
  });

  it("preserves the camera on theme and layer changes, but resets on a sheet switch", async () => {
    vi.useFakeTimers();
    const api = createMockApi(createMockSnapshot(false));
    const { button, container, wheel, transform } = mount(
      <MiaotuSidebarPreview api={api} artifact={artifact} />,
    );
    const click = async (label: string) =>
      act(async () => {
        button(label).click();
      });
    wheel(-Math.log(4) * 500, 180, 90);
    const before = transform();
    await advance(180);
    expect(container.querySelector(detailSelector)).toBeTruthy();
    await click("Paper");
    expect(transform()).toBe(before);
    expect(container.querySelector(detailSelector)).toBeNull();
    await advance(180);
    expect(container.querySelector(detailSelector)).toBeTruthy();
    await click("Layers");
    expect(
      container.querySelector(
        '[data-testid="miaotu-layers-drawer"] .mt-primary',
      ),
    ).toBeNull();
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-state="hidden"]')!
        .click();
    });
    await act(async () => {
      container
        .querySelectorAll<HTMLButtonElement>('[data-state="dimmed"]')[1]!
        .click();
    });
    expect(transform()).toBe(before);
    await advance(180);
    expect(api.viewerQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "rasterViewport",
        theme: "light",
        hideLayers: ["pipes"],
        dimLayers: ["walls"],
        width: 600,
        height: 300,
        requestKey: expect.any(String),
      }),
    );
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-space-trigger"]',
        )!
        .click();
    });
    await click("#0");
    expect(container.querySelector("output")?.textContent).toBe("100%");
    await advance(500);
    expect(api.openDrawingSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sheet: 0,
        theme: "light",
        hideLayers: ["pipes"],
        dimLayers: ["walls"],
      }),
    );
    expect(container.querySelector(detailSelector)).toBeNull();
  });
});
