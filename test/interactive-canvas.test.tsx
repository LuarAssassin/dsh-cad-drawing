import type { PreviewArtifact } from "../src/shared/types.ts";
import type { DetailRequest } from "../src/shared/viewport-camera.ts";
import * as React from "react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { getLocaleBundle } from "../src/client/i18n.ts";
import { MiaotuInteractiveCanvas } from "../src/client/interactive-canvas.tsx";
import { MiaotuSidebarPreview } from "../src/client/sidebar-preview.tsx";
import { artifact, mount } from "./helpers/canvas.tsx";

import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

function response({ bbox: [a, b, c, d], width, height }: DetailRequest) {
  const ppw = Math.min(width / (c - a), height / (d - b)) * 0.88;
  return {
    ...artifact,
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
    expect(api.searchDrawing).toHaveBeenCalledWith(
      expect.objectContaining({ query: "pipe" }),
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
  it("sharpens automatically, keeps covered pans local and never removes the base", async () => {
    vi.useFakeTimers();
    const onRequestDetail = vi.fn(async (plan: DetailRequest) =>
      response(plan),
    );
    const { wheel, pointer, container, transform, canvas, button } = mount(
      <MiaotuInteractiveCanvas
        artifact={artifact}
        t={getLocaleBundle("en")}
        onRequestDetail={onRequestDetail}
      />,
    );
    const baseImage = container.querySelector(baseSelector);
    expect(baseImage?.getAttribute("alt")).toBe("sample.dwg");
    expect(container.querySelector('[data-testid="miaotu-crisp"]')).toBeNull();
    wheel(-Math.log(2) * 500, 110, 70);
    expect(transform()).toBe("translate3d(-100px, -50px, 0) scale(1, 1)");
    act(() => button("Fit").click());
    wheel(-Math.log(4) * 500);
    await advance(179);
    expect(onRequestDetail).not.toHaveBeenCalled();
    await advance(1);
    expect(onRequestDetail).toHaveBeenCalledTimes(1);
    expect(container.querySelector(detailSelector)).toBeTruthy();
    pointer("pointerdown", 10, 10, 2);
    pointer("pointermove", 100, 100);
    expect(transform()).toContain("-600px, -300px");
    pointer("pointerdown", 100, 50);
    expect(canvas.style.cursor).toBe("grabbing");
    pointer("pointermove", 140, 30);
    pointer("pointerup", 140, 30);
    expect(canvas.style.cursor).toBe("grab");
    expect(transform()).toContain("-560px, -320px");
    await advance(300);
    expect(onRequestDetail).toHaveBeenCalledTimes(1);
    pointer("pointerdown", 140, 30);
    pointer("pointermove", 260, 30);
    await advance(500);
    expect(container.querySelector(baseSelector)).toBe(baseImage);
    pointer("pointerup", 260, 30);
    await advance(119);
    expect(onRequestDetail).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(onRequestDetail).toHaveBeenCalledTimes(2);
    wheel(Math.log(2) * 500);
    expect(container.querySelector(detailSelector)).toBeNull();
    await advance(500);
    expect(onRequestDetail).toHaveBeenCalledTimes(2);
    wheel(-Math.log(2) * 500);
    await advance(180);
    expect(container.querySelector(detailSelector)).toBeTruthy();
    act(() => {
      canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(container.querySelector(detailSelector)).toBeNull();
    expect(container.querySelector("output")?.textContent).toBe("100%");
    await advance(300);
    expect(onRequestDetail).toHaveBeenCalledTimes(3);
  });

  it("cancels debounce on pointerdown and ignores superseded and post-Fit results", async () => {
    vi.useFakeTimers();
    const pending: Array<(image: PreviewArtifact) => void> = [];
    const request = vi.fn(
      () => new Promise<PreviewArtifact>((resolve) => pending.push(resolve)),
    );
    const refining = vi.fn();
    const { wheel, button, container, pointer } = mount(
      <MiaotuInteractiveCanvas
        artifact={artifact}
        t={getLocaleBundle("en")}
        onRequestDetail={request}
        onRefining={refining}
      />,
    );
    wheel(-700);
    pointer("pointerdown", 10, 10);
    await advance(250);
    expect(request).not.toHaveBeenCalled();
    pointer("pointerup", 10, 10);
    await advance(339);
    expect(refining).not.toHaveBeenCalledWith(true);
    await advance(1);
    expect(refining).toHaveBeenLastCalledWith(true);
    wheel(-300);
    await advance(180);
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => pending[1]?.({ ...artifact, width: 1024 }));
    await act(async () => pending[0]?.(artifact));
    expect(
      container.querySelector<HTMLImageElement>(detailSelector)?.style.width,
    ).toBe("1024px");
    wheel(-500);
    await advance(180);
    expect(request).toHaveBeenCalledTimes(3);
    act(() => button("Fit").click());
    await act(async () => pending[2]?.(artifact));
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
      expect(api.previewDrawing).not.toHaveBeenCalled();
      wheel(5000);
      expect(zoom()).toBe("25%");
      act(() => button("1:1").click());
      expect(zoom()).toBe("200%");
      act(() => button("Fit").click());
      act(() => button("Zoom in").click());
      expect(zoom()).toBe("125%");
      act(() => button("Zoom out").click());
      expect(zoom()).toBe("100%");
    }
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
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-state="hidden"]')!
        .click(),
    );
    act(() =>
      container
        .querySelectorAll<HTMLButtonElement>('[data-state="dimmed"]')[1]!
        .click(),
    );
    await click("Apply");
    expect(transform()).toBe(before);
    await advance(180);
    expect(api.previewDrawing).toHaveBeenLastCalledWith(
      expect.objectContaining({
        theme: "light",
        hideLayers: ["pipes"],
        dimLayers: ["walls"],
        includeMetadata: false,
        viewportOnly: true,
        width: 600,
        height: 300,
        requestKey: expect.any(String),
      }),
    );
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    await click("#0");
    expect(container.querySelector("output")?.textContent).toBe("100%");
    await advance(500);
    expect(api.previewDrawing).toHaveBeenLastCalledWith(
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
