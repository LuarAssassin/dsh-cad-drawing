import type * as React from "react";
import type { PreviewArtifact } from "../../src/shared/types.ts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, expect, vi } from "vitest";

export const artifact: PreviewArtifact = {
  kind: "render",
  updatedAt: "today",
  filePath: "/tmp/sample.png",
  sourceDrawing: "/tmp/sample.dwg",
  layout: "Model",
  title: "sample.dwg",
  assetUrl: "data:image/png;base64,iVBORw0KGgo=",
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

const originalGetBoundingClientRect =
  HTMLElement.prototype.getBoundingClientRect;
const cleanups: Array<() => void> = [];

export function mount(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  let mounted = true;
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    act(() => root.unmount());
    container.remove();
  };
  cleanups.push(unmount);
  const getCanvas = () =>
    container.querySelector<HTMLDivElement>('[data-testid="miaotu-canvas"]')!;
  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (item) =>
        item.textContent === label || item.getAttribute("aria-label") === label,
    )!;
  function wheel(deltaY: number, clientX = 210, clientY = 120) {
    const event = wheelEvent(deltaY, clientX, clientY);
    act(() => {
      getCanvas().dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
  }
  function pointer(
    type: string,
    clientX: number,
    clientY: number,
    mouseButton = 0,
    shiftKey = false,
  ) {
    act(() => {
      getCanvas().dispatchEvent(
        new PointerEvent(type, {
          clientX,
          clientY,
          pointerId: 1,
          button: mouseButton,
          shiftKey,
          bubbles: true,
        }),
      );
    });
  }
  return {
    unmount,
    container,
    get canvas() {
      return getCanvas();
    },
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
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this.getAttribute("data-testid") === "miaotu-canvas") {
      return new DOMRect(10, 20, 400, 200);
    }
    return originalGetBoundingClientRect.call(this);
  };
});

afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
});

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  vi.useRealTimers();
});
