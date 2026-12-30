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
import {
  apply as applyClient,
  MiaotuSidebarPreview,
  PREVIEW_SIDEBAR_TAB_KIND,
} from "../src/client/index.tsx";
import {
  clearActivePreviewArtifacts,
  emitActivePreviewArtifact,
} from "../src/client/preview-bus.ts";
import { resetAutoFocusedToolViews } from "../src/client/tool-view.tsx";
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

describe("bidirectional Agent <-> Sidebar viewer loop", () => {
  it("isolates preview bus per sessionId and prevents fresh sessions from hijacking another session's lastPreview", async () => {
    const snap = createMockSnapshot(true);
    const api = createMockApi(snap);
    const artA: PreviewArtifact = {
      ...sampleArtifact,
      title: "SessionA.dwg",
      sourceDrawing: "/tmp/session-a.dwg",
      filePath: "/tmp/session-a.png",
    };
    vi.mocked(api.getLastPreview).mockResolvedValue(artA);
    vi.mocked(api.getViewerState!).mockImplementation(async (q) =>
      q?.sessionId === "sess-A"
        ? {
            sessionId: "sess-A",
            open: true,
            filePath: "/tmp/session-a.dwg",
            updatedAt: new Date().toISOString(),
          }
        : null,
    );

    const hostB = mountElement(
      <MiaotuSidebarPreview api={api} locale="en" sessionId="sess-B" />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      hostB.querySelector('[data-testid="miaotu-sidebar-empty"]'),
    ).not.toBeNull();

    const hostA = mountElement(
      <MiaotuSidebarPreview api={api} locale="en" sessionId="sess-A" />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(hostA.querySelector("img")?.alt).toBe("SessionA.dwg");

    const artA2: PreviewArtifact = {
      ...artA,
      title: "SessionA-Sheet2.dwg",
      activeSheet: 1,
    };
    act(() => {
      emitActivePreviewArtifact(artA2, "sess-A");
    });
    expect(hostA.querySelector("img")?.alt).toBe("SessionA-Sheet2.dwg");
    expect(
      hostB.querySelector('[data-testid="miaotu-sidebar-empty"]'),
    ).not.toBeNull();
  });

  it("auto-opens and focuses the session sidebar on live cad_viewer open, but ignores stale historical replay cards", async () => {
    const api = createMockApi(createMockSnapshot(true));
    const openTab = vi.fn();
    const slotsMap = new Map<string, React.ComponentType<SlotViewProps>>();
    const clientCtx: DshClientContext = {
      locale: { getLocale: () => "zh" },
      remote: { miaotu: api },
      sidebarRight: { openTab },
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
    const ViewerToolSlot = slotsMap.get("tool.call.toolview:cad_viewer")!;
    const SidebarSlot = slotsMap.get(
      "sidebar.right.pane.tab:dsh-cad-drawing#preview",
    )!;

    const sidebarHost = mountElement(<SidebarSlot sessionId="sess-live" />);
    expect(
      sidebarHost.querySelector('[data-testid="miaotu-sidebar-empty"]'),
    ).not.toBeNull();

    const staleArtifact: PreviewArtifact = {
      ...sampleArtifact,
      title: "OldHistory.dwg",
      sourceDrawing: "/tmp/old.dwg",
      updatedAt: "2020-01-01T00:00:00.000Z",
    };
    mountElement(
      <ViewerToolSlot
        toolName="cad_viewer"
        phase="result"
        sessionId="sess-live"
        block={{ callId: "old-call-1", phase: "result" }}
        presentationMeta={{
          tool: "cad_viewer",
          title: "OldHistory.dwg",
          kpiLine: "layout Model",
          offline: true,
          details: [],
          autoFocusSidebar: true,
          previewArtifact: staleArtifact,
        }}
      />,
    );
    expect(openTab).not.toHaveBeenCalled();

    const freshArtifact: PreviewArtifact = {
      ...sampleArtifact,
      title: "LiveFocused.dwg",
      sourceDrawing: "/tmp/live.dwg",
      updatedAt: new Date().toISOString(),
    };
    vi.mocked(api.setLastPreview).mockResolvedValue(freshArtifact);
    await act(async () => {
      mountElement(
        <ViewerToolSlot
          toolName="cad_viewer"
          phase="result"
          sessionId="sess-live"
          block={{ callId: "live-call-1", phase: "result" }}
          presentationMeta={{
            tool: "cad_viewer",
            title: "LiveFocused.dwg",
            kpiLine: "layout Model · sheet #0",
            offline: true,
            details: [],
            autoFocusSidebar: true,
            previewArtifact: freshArtifact,
          }}
        />,
      );
      await Promise.resolve();
    });

    expect(openTab).toHaveBeenCalledTimes(1);
    expect(openTab).toHaveBeenCalledWith(PREVIEW_SIDEBAR_TAB_KIND);
    expect(sidebarHost.querySelector("img")?.alt).toBe("LiveFocused.dwg");

    await dispose();
  });

  it("syncs human canvas measurements (active + recorded) and redline markups with world coordinates to Host", async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi(createMockSnapshot(false));
      const synced: SyncViewerStateInput[] = [];
      vi.mocked(api.syncViewerState!).mockImplementation(async (payload) => {
        synced.push(payload);
        return null;
      });

      const view = mount(
        <MiaotuSidebarPreview
          api={api}
          sessionId="sess-draw"
          locale="en"
          artifact={{
            ...sampleArtifact,
            units: "mm",
            snapSupported: false,
          }}
        />,
      );
      view.wheel(0);
      await act(async () => {
        vi.advanceTimersByTime(250);
      });

      await act(async () => {
        view.button("Measure").click();
      });
      view.pointer("pointerdown", 10, 20);
      view.pointer("pointerup", 10, 20);
      view.pointer("pointerdown", 13, 24);
      view.pointer("pointerup", 13, 24);
      await act(async () => {
        vi.advanceTimersByTime(250);
      });

      const activeSync = synced.at(-1);
      expect(activeSync?.measurements).toEqual([
        expect.objectContaining({
          kind: "distance",
          value: 5,
          active: true,
        }),
      ]);
      expect(activeSync?.measurements?.[0]?.points).toHaveLength(2);

      act(() => {
        view.button("Add to list").click();
      });
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      const recordedSync = synced.at(-1);
      expect(recordedSync?.measurements).toEqual([
        expect.objectContaining({
          category: "General",
          kind: "distance",
          value: 5,
        }),
      ]);
      expect(recordedSync?.measurements?.[0]?.active).toBeUndefined();
      expect(recordedSync?.measurements?.[0]?.points).toHaveLength(2);

      await act(async () => {
        view.button("Markup").click();
      });
      view.pointer("pointerdown", 30, 40);
      view.pointer("pointermove", 150, 90);
      view.pointer("pointerup", 150, 90);
      await act(async () => {
        vi.advanceTimersByTime(250);
      });

      const markupSync = synced.at(-1);
      expect(markupSync?.marksCount).toBe(1);
      expect(markupSync?.marks).toEqual([
        expect.objectContaining({ kind: "cloud" }),
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});
