import type { PreviewArtifact } from "../src/shared/types.ts";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { getLocaleBundle } from "../src/client/i18n.ts";
import { MiaotuInteractiveCanvas } from "../src/client/interactive-canvas.tsx";
import { MiaotuSidebarPreview } from "../src/client/sidebar-preview.tsx";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

const artifact: PreviewArtifact = {
  kind: "render",
  updatedAt: "today",
  filePath: "/tmp/sample.png",
  sourceDrawing: "/tmp/sample.dwg",
  title: "sample.dwg",
  imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
  width: 800,
  height: 400,
  viewportBounds: { min_x: 0, min_y: 0, max_x: 400, max_y: 200 },
  sheets: [0, 1].map((index) => ({
    index,
    width: 100,
    height: 50,
    entityCount: 5,
  })),
  layers: [
    { name: "pipes", visible: true, entityCount: 8 },
    { name: "walls", visible: true, entityCount: 4 },
  ],
};
function wheelEvent(deltaY: number, clientX: number, clientY: number) {
  return Object.assign(
    new MouseEvent("wheel", { clientX, clientY, cancelable: true }),
    { deltaY, deltaMode: 0 },
  );
}

const cleanups: Array<() => void> = [];
function mount(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const canvas = container.querySelector<HTMLDivElement>(
    '[data-testid="miaotu-canvas"]',
  )!;
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
    new DOMRect(10, 20, 400, 200),
  );
  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (item) =>
        item.textContent === label || item.getAttribute("aria-label") === label,
    )!;
  function wheel(deltaY: number, clientX = 210, clientY = 120) {
    const event = wheelEvent(deltaY, clientX, clientY);
    act(() => {
      canvas.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
  }
  function pointer(
    type: string,
    clientX: number,
    clientY: number,
    mouseButton = 0,
  ) {
    act(() => {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          clientX,
          clientY,
          pointerId: 1,
          button: mouseButton,
          bubbles: true,
        }),
      );
    });
  }
  return {
    container,
    canvas,
    button,
    wheel,
    pointer,
    transform: () => container.querySelector("img")?.style.transform,
  };
}

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

describe("interactive CAD viewport", () => {
  it("keeps the cursor fixed, pans on left drag and crops the exact visible world box", () => {
    const onResampleBbox = vi.fn();
    const { wheel, pointer, button, transform, canvas } = mount(
      React.createElement(MiaotuInteractiveCanvas, {
        artifact,
        t: getLocaleBundle("en"),
        canResample: true,
        onResampleBbox,
      }),
    );
    expect(button("Re-render Crisp")).toBeUndefined();
    wheel(-Math.log(2) * 500, 110, 70);
    expect(transform()).toBe("translate(100px, 50px) scale(2)");
    pointer("pointerdown", 10, 10, 2);
    pointer("pointermove", 100, 100);
    expect(transform()).toBe("translate(100px, 50px) scale(2)");
    pointer("pointerdown", 100, 50);
    expect(canvas.style.cursor).toBe("grabbing");
    pointer("pointermove", 140, 30);
    pointer("pointerup", 140, 30);
    expect(canvas.style.cursor).toBe("grab");
    expect(transform()).toBe("translate(140px, 30px) scale(2)");
    act(() => button("Re-render Crisp").click());
    expect(onResampleBbox).toHaveBeenCalledWith(
      [30, 65, 230, 165].map((value) => expect.closeTo(value, 10)),
    );
    act(() => {
      canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(transform()).toBe("translate(0px, 0px) scale(1)");
  });

  it("bounds diff zoom and supports actual size, buttons and fit without re-rendering a diff", () => {
    const { wheel, button, container, transform } = mount(
      <MiaotuSidebarPreview
        artifact={{
          ...artifact,
          kind: "diff",
          addedSegments: 10,
          removedSegments: 4,
          hotspotsCount: 2,
        }}
        api={createMockApi(createMockSnapshot(false))}
      />,
    );
    expect(container.textContent).toContain("+10 / −4 · Diff Hotspots 2");
    wheel(-5000);
    expect(container.querySelector("output")?.textContent).toBe("1200%");
    expect(button("Re-render Crisp")).toBeUndefined();
    wheel(5000);
    expect(container.querySelector("output")?.textContent).toBe("25%");
    act(() => button("1:1").click());
    expect(transform()).toContain("scale(2)");
    act(() => button("Fit").click());
    act(() => button("Zoom in").click());
    expect(transform()).toContain("scale(1.25)");
    act(() => button("Zoom out").click());
    expect(transform()).toContain("scale(1)");
  });

  it("preserves layer, theme and sheet selection across crisp renders and reset", async () => {
    const api = createMockApi(createMockSnapshot(false));
    const { button, container } = mount(
      <MiaotuSidebarPreview api={api} artifact={artifact} />,
    );
    const click = async (label: string) =>
      act(async () => {
        button(label).click();
      });
    await click("Paper");
    await click("#0");
    await click("Layers");
    const first = container.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    )!;
    act(() => first.click());
    await click("Apply");
    expect(api.previewDrawing).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sheet: 0,
        theme: "light",
        hideLayers: ["pipes"],
        includeMetadata: false,
      }),
    );
    expect(
      container.querySelector('[data-testid="miaotu-layer-drawer"]'),
    ).toBeNull();
    const area = container.querySelector<HTMLDivElement>(
      '[data-testid="miaotu-canvas"]',
    )!;
    vi.spyOn(area, "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 20, 400, 200),
    );
    act(() => {
      area.dispatchEvent(wheelEvent(-Math.log(2) * 500, 210, 120));
    });
    await click("Re-render Crisp");
    expect(api.previewDrawing).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sheet: 0,
        bbox: [100, 50, 300, 150],
        hideLayers: ["pipes"],
        width: 2560,
        height: 1280,
      }),
    );
    await click("Reset View");
    expect(api.previewDrawing).toHaveBeenLastCalledWith(
      expect.objectContaining({ sheet: 0, bbox: undefined, theme: "light" }),
    );
    await click("All");
    expect(api.previewDrawing).toHaveBeenLastCalledWith(
      expect.objectContaining({ sheet: undefined }),
    );
  });
});
