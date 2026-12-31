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
  PREVIEW_SIDEBAR_TAB_KIND,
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

describe("bidirectional Agent <-> Sidebar viewer loop", () => {
  it("isolates preview bus and session restore per sessionId without cross-session hijacking", async () => {
    const snap = createMockSnapshot(true);
    const api = createMockApi(snap);
    vi.mocked(api.getSessionViewer).mockImplementation(async (q) =>
      q?.sessionId === "sess-A"
        ? {
            sessionId: "sess-A",
            bridgeRevision: 1,
            open: true,
            filePath: "/tmp/SessionA.dwg",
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
    await vi.waitFor(() =>
      expect(hostA.querySelector("img")?.alt).toBe("SessionA.dwg"),
    );

    const artA2: PreviewArtifact = {
      ...sampleArtifact,
      title: "SessionA-Sheet2.dwg",
      sourceDrawing: "/tmp/SessionA.dwg",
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

  it("auto-opens unified dsh-resource tab on live cad_viewer card or PTC bridgeRevision, ignoring stale history cards", async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi(createMockSnapshot(true));
      const openTab = vi.fn();
      const openResourceIn = vi.fn();
      const slotsMap = new Map<string, React.ComponentType<SlotViewProps>>();
      const clientCtx: DshClientContext = {
        locale: { getLocale: () => "zh" },
        remote: { miaotu: api },
        sidebarRight: { openTab, openResourceIn },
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
            details: [],
            autoFocusSidebar: true,
            previewArtifact: staleArtifact,
          }}
        />,
      );
      expect(openResourceIn).not.toHaveBeenCalled();

      const freshArtifact: PreviewArtifact = {
        ...sampleArtifact,
        title: "LiveFocused.dwg",
        sourceDrawing: "/tmp/live.dwg",
        updatedAt: new Date().toISOString(),
      };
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
              details: [],
              autoFocusSidebar: true,
              previewArtifact: freshArtifact,
            }}
          />,
        );
        await Promise.resolve();
      });

      expect(openResourceIn).toHaveBeenCalledTimes(1);
      expect(openResourceIn).toHaveBeenCalledWith(
        "sess-live",
        "dsh-resource://file/session/sess-live//tmp/live.dwg",
        { kind: PREVIEW_SIDEBAR_TAB_KIND },
      );
      expect(sidebarHost.querySelector("img")?.alt).toBe("LiveFocused.dwg");

      vi.mocked(api.getSessionViewer).mockImplementation(async (q) =>
        q?.sessionId
          ? null
          : {
              sessionId: "sess-A-high",
              bridgeRevision: 10,
              open: true,
              filePath: "/tmp/sess-a-10.dwg",
              updatedAt: new Date().toISOString(),
              command: {
                revision: 10,
                filePath: "/tmp/sess-a-10.dwg",
                requestedAt: new Date().toISOString(),
              },
            },
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1600);
      });
      expect(openResourceIn).toHaveBeenCalledWith(
        "sess-A-high",
        "dsh-resource://file/session/sess-A-high//tmp/sess-a-10.dwg",
        { kind: PREVIEW_SIDEBAR_TAB_KIND },
      );

      vi.mocked(api.getSessionViewer).mockResolvedValue({
        sessionId: "sess-ptc",
        bridgeRevision: 1,
        open: true,
        filePath: "/tmp/ptc-repl.dwg",
        updatedAt: new Date().toISOString(),
        command: {
          revision: 1,
          filePath: "/tmp/ptc-repl.dwg",
          requestedAt: new Date().toISOString(),
        },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1600);
      });
      expect(openResourceIn).toHaveBeenCalledWith(
        "sess-ptc",
        "dsh-resource://file/session/sess-ptc//tmp/ptc-repl.dwg",
        { kind: PREVIEW_SIDEBAR_TAB_KIND },
      );

      await dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("syncs human canvas measurements (active + recorded) and redlines to Host and persists to .dsh-cad ledger", async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi(createMockSnapshot(false));
      const synced: SyncViewerStateInput[] = [];
      vi.mocked(api.syncSessionViewer).mockImplementation(async (payload) => {
        synced.push(payload);
        return {
          ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
          bridgeRevision: 0,
          open: payload.open,
          filePath: payload.filePath ?? null,
          updatedAt: new Date().toISOString(),
        };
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
        vi.advanceTimersByTime(350);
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
      expect(api.mutateLedger).toHaveBeenCalledWith(
        expect.objectContaining({
          path: "/tmp/sample.dwg",
          sessionId: "sess-draw",
          author: "human",
          measurements: [
            expect.objectContaining({
              category: "General",
              kind: "distance",
              value: 5,
            }),
          ],
        }),
      );

      await act(async () => {
        view.button("Markup").click();
      });
      view.pointer("pointerdown", 30, 40);
      view.pointer("pointermove", 150, 90);
      view.pointer("pointerup", 150, 90);
      await act(async () => {
        vi.advanceTimersByTime(350);
      });

      const markupSync = synced.at(-1);
      expect(markupSync?.marksCount).toBe(1);
      expect(markupSync?.marks).toEqual([
        expect.objectContaining({ kind: "cloud" }),
      ]);
      expect(api.mutateLedger).toHaveBeenLastCalledWith(
        expect.objectContaining({
          path: "/tmp/sample.dwg",
          sessionId: "sess-draw",
          author: "human",
          annotations: [expect.objectContaining({ kind: "cloud" })],
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
