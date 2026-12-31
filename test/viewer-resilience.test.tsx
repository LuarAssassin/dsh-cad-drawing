import type { DshClientContext, SlotViewProps } from "../src/client/index.tsx";
import type {
  PreviewArtifact,
  SyncViewerStateInput,
} from "../src/shared/types.ts";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { resetAutoFocusedToolViews } from "../src/client/cards/tool-view.tsx";
import {
  apply as applyClient,
  MiaotuSidebarPreview,
} from "../src/client/index.tsx";
import {
  clearActivePreviewArtifacts,
  emitActivePreviewArtifact,
} from "../src/client/shell/preview-bus.ts";
import { mount, artifact as sampleArtifact } from "./helpers/canvas.tsx";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

vi.mock("@deepseek-ai/dsh-client-ui-primitives/client", async () => {
  const { createPrimitivesMock } = await import("./helpers/client-mocks.ts");
  return createPrimitivesMock();
});

const cleanups: Array<() => void> = [];

function mountElement(element: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  act(() => {
    root.render(element);
  });
  return host;
}

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  clearActivePreviewArtifacts();
  resetAutoFocusedToolViews();
});

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
  clearActivePreviewArtifacts();
  resetAutoFocusedToolViews();
});

describe("viewer live markups projection, named highlight overlay, and reconnect resilience", () => {
  it("projects Agent markups, named highlights, and handle highlight onto an open drawing and syncs Clear back to Host", async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi(createMockSnapshot(false));
      const synced: SyncViewerStateInput[] = [];
      vi.mocked(api.syncSessionViewer).mockImplementation(async (payload) => {
        synced.push(payload);
        return {
          ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
          bridgeRevision: 1,
          open: payload.open,
          filePath: payload.filePath ?? null,
          updatedAt: new Date().toISOString(),
        };
      });

      emitActivePreviewArtifact(
        {
          ...sampleArtifact,
          units: "mm",
          snapSupported: false,
        },
        "sess-live-proj",
      );

      const view = mount(
        <MiaotuSidebarPreview
          api={api}
          sessionId="sess-live-proj"
          locale="en"
        />,
      );
      view.wheel(0);
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      expect(view.canvas.querySelectorAll("[data-mark]")).toHaveLength(0);

      const projected: PreviewArtifact = {
        ...sampleArtifact,
        units: "mm",
        snapSupported: false,
        highlightHandle: "A80",
        highlightBounds: { min_x: 40, min_y: 50, max_x: 120, max_y: 90 },
        highlights: [
          {
            name: "audit-hotspots",
            color: "#ef4444",
            handles: ["A80"],
            bounds: { min_x: 60, min_y: 70, max_x: 110, max_y: 95 },
          },
        ],
        marks: [
          { kind: "cloud", a: [30, 40], b: [140, 100] },
          { kind: "text", a: [35, 105], height: 14, text: "核对导气槽" },
        ],
        updatedAt: new Date().toISOString(),
      };
      act(() => {
        emitActivePreviewArtifact(projected, "sess-live-proj");
      });
      await act(async () => {
        vi.advanceTimersByTime(250);
      });

      expect(view.canvas.querySelectorAll("[data-mark]")).toHaveLength(2);
      const highlightRect = view.canvas.querySelector(
        '[data-testid="miaotu-search-highlight"]',
      );
      expect(highlightRect?.getAttribute("data-highlight-handle")).toBe("A80");
      const namedGroup = view.canvas.querySelector(
        '[data-highlight-group="audit-hotspots"]',
      );
      expect(namedGroup).not.toBeNull();
      expect(synced.at(-1)).toMatchObject({
        open: true,
        highlightHandle: "A80",
        marksCount: 2,
      });

      await act(async () => {
        view.button("Markup").click();
      });
      expect(
        view.container.querySelector('[data-testid="miaotu-mark-count"]')
          ?.textContent,
      ).toBe("2");

      await act(async () => {
        view.button("Export marked PDF").click();
      });
      await act(async () => {
        view.button("Export vector PDF").click();
      });
      expect(api.exportFromViewer).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "pdf",
          marks: projected.marks,
        }),
      );

      await act(async () => {
        view.button("Markup").click();
      });
      act(() => {
        view.button("Clear").click();
      });
      expect(view.canvas.querySelectorAll("[data-mark]")).toHaveLength(2);
      act(() => {
        view.button("Confirm").click();
      });
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      expect(view.canvas.querySelectorAll("[data-mark]")).toHaveLength(0);
      expect(synced.at(-1)?.marksCount).toBe(0);
      expect(synced.at(-1)?.marks).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("restores open drawing on F5 refresh without 0ms null clobber via openDrawingSession", async () => {
    const api = createMockApi(createMockSnapshot(false));
    const synced: SyncViewerStateInput[] = [];
    vi.mocked(api.syncSessionViewer).mockImplementation(async (payload) => {
      synced.push(payload);
      return {
        ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
        bridgeRevision: 1,
        open: payload.open,
        filePath: payload.filePath ?? null,
        updatedAt: new Date().toISOString(),
      };
    });
    vi.mocked(api.getSessionViewer).mockResolvedValue({
      sessionId: "sess-refresh",
      bridgeRevision: 1,
      open: true,
      filePath: "/tmp/evicted-cache.dwg",
      layout: "Model",
      activeSheet: 0,
      theme: "light",
      visibleBbox: [5000, 3300, 6650, 4800],
      highlightHandle: "A80",
      marks: [{ kind: "cloud", a: [5100, 3400], b: [6000, 4200] }],
      updatedAt: new Date().toISOString(),
    });

    const host = mountElement(
      <MiaotuSidebarPreview api={api} locale="en" sessionId="sess-refresh" />,
    );
    await vi.waitFor(() =>
      expect(host.querySelector("img")?.alt).toBe("evicted-cache.dwg"),
    );

    expect(synced.some((s) => s.open === false)).toBe(false);
    expect(api.openDrawingSession).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/tmp/evicted-cache.dwg",
        sessionId: "sess-refresh",
        bbox: [5000, 3300, 6650, 4800],
        theme: "light",
        highlightHandle: "A80",
      }),
    );
  });

  it("preserves Host state across background-hidden tab and re-pushes snapshot on connection reset until tab.signal aborts", async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi(createMockSnapshot(true));
      const synced: SyncViewerStateInput[] = [];
      vi.mocked(api.syncSessionViewer).mockImplementation(async (payload) => {
        synced.push(payload);
        return {
          ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
          bridgeRevision: 1,
          open: payload.open,
          filePath: payload.filePath ?? null,
          updatedAt: new Date().toISOString(),
        };
      });
      const resetListeners = new Set<() => void>();
      const slotsMap = new Map<string, React.ComponentType<SlotViewProps>>();
      const clientCtx: DshClientContext = {
        locale: { getLocale: () => "en" },
        remote: { miaotu: api },
        on(event, listener) {
          if (event === "connection/reset") resetListeners.add(listener);
          return () => resetListeners.delete(listener);
        },
        slots: {
          inject(_name, factory) {
            return factory();
          },
          register(opts, comp) {
            slotsMap.set(`${opts.name}:${opts.key ?? ""}`, comp);
            return () => {};
          },
        },
      };
      const dispose = await applyClient(clientCtx);
      const SidebarSlot = slotsMap.get(
        "sidebar.right.pane.tab:dsh-cad-drawing#preview",
      )!;

      emitActivePreviewArtifact(
        {
          ...sampleArtifact,
          title: "Persistent.dwg",
          sourceDrawing: "/tmp/persistent.dwg",
        },
        "sess-tab",
      );

      const tabAbort = new AbortController();
      let tabVisible = true;
      const useTabInfo = () => ({
        tab: {
          kind: "dsh-cad-drawing:preview",
          visible: tabVisible,
          signal: tabAbort.signal,
          navigation: { address: "" },
        },
      });

      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      act(() => {
        root.render(
          <SidebarSlot sessionId="sess-tab" useTabInfo={useTabInfo} />,
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      expect(synced.at(-1)?.open).toBe(true);

      tabVisible = false;
      act(() => {
        root.render(
          <SidebarSlot sessionId="sess-tab" useTabInfo={useTabInfo} />,
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      expect(synced.some((s) => s.open === false)).toBe(false);

      const countBeforeReconnect = synced.length;
      await act(async () => {
        for (const fn of resetListeners) fn();
      });
      expect(synced.length).toBeGreaterThan(countBeforeReconnect);
      expect(synced.at(-1)?.filePath).toBe("/tmp/persistent.dwg");

      act(() => {
        root.unmount();
      });
      expect(synced.some((s) => s.open === false)).toBe(false);

      const root2 = createRoot(host);
      tabVisible = true;
      act(() => {
        root2.render(
          <SidebarSlot sessionId="sess-tab" useTabInfo={useTabInfo} />,
        );
      });
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      await act(async () => {
        tabAbort.abort();
      });
      expect(synced.at(-1)).toMatchObject({
        sessionId: "sess-tab",
        open: false,
        filePath: null,
      });

      act(() => root2.unmount());
      host.remove();
      await dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
