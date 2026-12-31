import type { DshClientContext, SlotViewProps } from "../src/client/index.tsx";
import type {
  PreviewArtifact,
  ToolPresentationMeta,
} from "../src/shared/types.ts";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  apply as applyClient,
  MiaotuResultCard,
  MiaotuSidebarPreview,
  PREVIEW_SIDEBAR_TAB_KIND,
} from "../src/client/index.tsx";
import { clearActivePreviewArtifacts } from "../src/client/shell/preview-bus.ts";
import { PLUGIN_ID } from "../src/shared/types.ts";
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

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
  clearActivePreviewArtifacts();
});

describe("dsh-cad-drawing client UI", () => {
  it("renders concise result card with amber warning, max 2 actions, and inline toggle", () => {
    const onPreview = vi.fn();
    const onOpenDesktop = vi.fn();
    const artifact: PreviewArtifact = {
      kind: "diff",
      title: "Diff · A-102.dwg",
      filePath: "/tmp/diff.png",
      sourceDrawing: "/tmp/A-102.dwg",
      addedSegments: 18,
      removedSegments: 14,
      hotspotsCount: 2,
      updatedAt: "2026-12-28T06:00:00Z",
    };
    const meta: ToolPresentationMeta = {
      tool: "cad_audit",
      title: "Diff A-101.dwg → A-102.dwg",
      kpiLine: "+18 added · -14 removed · 2 hotspots",
      elapsedMs: 9,
      warning: {
        missingXrefs: ["GRID_BASE.dwg"],
        missingFontCount: 1,
        truncated: false,
      },
      details: [{ label: "Unchanged", value: "9,000" }],
      previewArtifact: artifact,
      sourcePath: "/tmp/A-102.dwg",
    };

    const host = mountElement(
      React.createElement(MiaotuResultCard, {
        meta,
        locale: "zh",
        onPreview,
        onOpenDesktop,
      }),
    );

    expect(host.textContent).not.toContain("离线");
    expect(host.textContent).not.toContain("9ms");
    expect(
      host.querySelector('[data-testid="miaotu-card-warning"]')?.textContent,
    ).toContain("GRID_BASE.dwg");
    expect(
      host.querySelector('[data-testid="miaotu-card-details"]'),
    ).toBeNull();

    const actionButtons = host.querySelectorAll(
      '[data-testid="miaotu-card-actions"] button',
    );
    expect(actionButtons.length).toBe(2);

    act(() => {
      (
        host.querySelector(
          '[data-testid="miaotu-card-toggle-details"]',
        ) as HTMLButtonElement
      ).click();
    });
    expect(
      host.querySelector('[data-testid="miaotu-card-details"]')?.textContent,
    ).toContain("9,000");

    act(() => {
      (
        host.querySelector(
          '[data-testid="miaotu-card-preview-btn"]',
        ) as HTMLButtonElement
      ).click();
      (
        host.querySelector(
          '[data-testid="miaotu-card-open-btn"]',
        ) as HTMLButtonElement
      ).click();
    });
    expect(onPreview).toHaveBeenCalledWith(artifact);
    expect(onOpenDesktop).toHaveBeenCalledWith(meta);
  });

  it("mounts keepMounted unified dsh-resource sidebar tab, config slot, and all 28 current + legacy toolview slots", async () => {
    const snap = createMockSnapshot(true);
    const api = createMockApi(snap);
    const pdfArtifact: PreviewArtifact = {
      kind: "pdf",
      title: "A-102-review.pdf",
      filePath: "/tmp/A-102-review.pdf",
      sourceDrawing: "/tmp/A-102.dwg",
      bytes: 128400,
      pages: 3,
      rasterImages: 0,
      updatedAt: "2026-12-28T06:00:00Z",
    };

    const sidebarHost = mountElement(
      React.createElement(MiaotuSidebarPreview, {
        api,
        artifact: pdfArtifact,
        locale: "zh",
      }),
    );
    expect(
      sidebarHost.querySelector('[data-testid="miaotu-sidebar-pdf-card"]'),
    ).not.toBeNull();
    expect(sidebarHost.textContent).toContain("A-102-review.pdf");

    const registeredSlots = new Map<
      string,
      React.ComponentType<SlotViewProps>
    >();
    const registeredToolKeys: string[] = [];
    let registeredTabKind = "";
    const address = "dsh-resource://file/session/abc//tmp/A%201.dwg";
    const openTab = vi.fn();
    const openResourceIn = vi.fn();
    const clientCtx: DshClientContext = {
      locale: {
        register: vi.fn(),
        getLocale: () => ({ active: "zh" }),
      },
      remote: {
        $mount: vi.fn(async () => () => {}),
        miaotu: api,
      },
      sidebarRight: { openTab, openResourceIn },
      sidebarRightTabs: {
        register(tab) {
          registeredTabKind = String(tab.kind ?? "");
          expect(tab.keepMounted).toBe(true);
          expect(tab.multiple).toBe(false);
          expect(tab.priority).toBe("extension");
          expect(tab.patterns).toEqual([
            "*.dwg",
            "*.dxf",
            "*.ncad",
            "*.dwg..octet-stream",
            "dsh-resource://file/[\\s\\S]+",
          ]);
          expect(tab.canOpen(address)).toBe(true);
          expect(tab.canOpen(`${address}?host=vm`)).toBe(false);
          expect(tab.canOpen("dsh-resource://file/absolute/a.pdf")).toBe(false);
          expect(tab.title(address)).toBe("A 1.dwg");
          expect(tab.title("")).toBe("图纸预览");
          return () => {};
        },
      },
      slots: {
        inject(_slotName, factory) {
          return factory();
        },
        register(options, component) {
          const slotName = String(options.name);
          registeredSlots.set(slotName, component);
          if (slotName === "tool.call.toolview" && options.key) {
            registeredToolKeys.push(String(options.key));
          }
          return () => {};
        },
      },
    };

    const dispose = await applyClient(clientCtx);
    expect(registeredTabKind).toBe(PREVIEW_SIDEBAR_TAB_KIND);
    expect(registeredSlots.has("plugins.bundle.config")).toBe(true);
    expect(registeredSlots.has("sidebar.right.pane.tab")).toBe(true);
    expect(registeredSlots.has("tool.call.toolview")).toBe(true);
    expect(registeredToolKeys).toHaveLength(28);
    expect(registeredToolKeys).toContain("cad_viewer");
    expect(registeredToolKeys).toContain("cad_inspect");
    expect(registeredToolKeys).toContain("cad_query");
    expect(registeredToolKeys).toContain("cad_audit");
    expect(registeredToolKeys).toContain("cad_annotate");
    expect(registeredToolKeys).toContain("cad_export");
    expect(registeredToolKeys).toContain("cad_open_desktop");
    expect(registeredToolKeys).toContain("miaotu_inspect");
    expect(registeredToolKeys).toContain("miaotu_open");

    const ToolSlot = registeredSlots.get("tool.call.toolview")!;
    const runningHost = mountElement(
      React.createElement(ToolSlot, {
        toolName: "cad_inspect",
        phase: "start",
        locale: "zh",
      }),
    );
    expect(
      runningHost.querySelector(
        '[data-testid="miaotu-tool-running-cad_inspect"]',
      ),
    ).not.toBeNull();

    const SidebarSlot = registeredSlots.get("sidebar.right.pane.tab")!;
    let treeHost: HTMLDivElement | undefined;
    await act(async () => {
      treeHost = mountElement(
        <SidebarSlot
          useTabInfo={() => ({
            tab: { kind: PREVIEW_SIDEBAR_TAB_KIND, navigation: { address } },
          })}
        />,
      );
    });
    expect(api.openDrawingSession).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/tmp/A 1.dwg",
        sessionId: "abc",
      }),
    );
    await vi.waitFor(() =>
      expect(treeHost?.querySelector("img")?.alt).toBe("A 1.dwg"),
    );
    for (const name of ["search", "measure", "markup", "export"]) {
      const trigger = treeHost!.querySelector<HTMLButtonElement>(
        `[data-testid="miaotu-btn-${name}"]`,
      )!;
      act(() => trigger.click());
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect(treeHost!.querySelectorAll(".mt-drawer")).toHaveLength(1);
      expect(
        treeHost!.querySelector(`[data-testid="miaotu-${name}-drawer"]`),
      ).not.toBeNull();
    }
    act(() => {
      treeHost!
        .querySelector(".mt-drawer")!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
    });
    expect(treeHost!.querySelector(".mt-drawer")).toBeNull();

    const guide = mountElement(<SidebarSlot sessionId="abc" />);
    expect(
      guide.querySelector('[data-testid="miaotu-drawing-path"]'),
    ).not.toBeNull();

    const legacyResultHost = mountElement(
      <ToolSlot
        phase="result"
        sessionId="abc"
        block={{
          phase: "result",
          meta: {
            tool: "cad_render",
            title: "Rendered",
            offline: true,
            kpiLine: "10×5",
            details: [],
            previewArtifact: {
              kind: "render",
              title: "A.dwg",
              sourceDrawing: "/tmp/A.dwg",
              filePath: "/tmp/A.png",
              imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
              viewportBounds: { min_x: 0, min_y: 0, max_x: 10, max_y: 5 },
              updatedAt: "2020-01-01T00:00:00Z",
            },
          },
        }}
      />,
    );
    await act(async () => {
      legacyResultHost
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-card-preview-btn"]',
        )!
        .click();
    });
    expect(openResourceIn).toHaveBeenCalledWith(
      "abc",
      "dsh-resource://file/session/abc//tmp/A.dwg",
      { kind: PREVIEW_SIDEBAR_TAB_KIND },
    );
    expect(openTab).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(guide.querySelector("img")?.alt).toBe("A.dwg"),
    );

    const ConfigSlot = registeredSlots.get("plugins.bundle.config")!;
    const summaryHost = mountElement(
      React.createElement(ConfigSlot, { view: "summary", locale: "zh" }),
    );
    expect(
      summaryHost.querySelector('[data-testid="miaotu-summary"]'),
    ).not.toBeNull();
    expect(
      summaryHost.querySelector('[data-testid="miaotu-settings-page"]'),
    ).toBeNull();

    await dispose();
    expect(PLUGIN_ID).toBe("dsh-cad-drawing");
  });
});
