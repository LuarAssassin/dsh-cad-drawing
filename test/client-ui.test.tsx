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
  MiaotuSettingsPage,
  MiaotuSidebarPreview,
  PREVIEW_SIDEBAR_TAB_KIND,
} from "../src/client/index.tsx";
import { MIAOTU_INSTALL_URL, PLUGIN_ID } from "../src/shared/types.ts";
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
});

describe("dsh-miaotu client UI", () => {
  it("renders settings page 3 groups and handles font dir & PDF color actions", async () => {
    const snap = createMockSnapshot(false);
    const api = createMockApi(snap);
    const host = mountElement(
      React.createElement(MiaotuSettingsPage, {
        api,
        locale: "zh",
        initialSnapshot: snap,
      }),
    );

    expect(host.textContent).toContain("100% 离线");
    expect(host.textContent).toContain("引擎版本");
    expect(host.textContent).toContain("/Library/Fonts/CAD");
    expect(host.textContent).toContain(MIAOTU_INSTALL_URL);
    expect(
      host.querySelector('[data-testid="miaotu-download-btn"]'),
    ).toBeNull();
    expect(
      host.querySelector('[data-testid="miaotu-detect-desktop-btn"]'),
    ).toBeNull();

    const idleSnap = {
      ...snap,
      binary: { ...snap.binary, state: "idle" as const },
    };
    const idleHost = mountElement(
      React.createElement(MiaotuSettingsPage, {
        api,
        locale: "zh",
        initialSnapshot: idleSnap,
      }),
    );
    expect(
      idleHost.querySelector('[data-testid="miaotu-download-btn"]'),
    ).not.toBeNull();

    const monoBtn = host.querySelector(
      '[data-testid="miaotu-pdf-color-mono"]',
    ) as HTMLButtonElement;
    await act(async () => {
      monoBtn.click();
    });
    expect(api.updateSettings).toHaveBeenCalledWith({
      defaultPdfColor: "mono",
    });

    const removeBtn = host.querySelector(
      '[data-testid="miaotu-remove-font-/Library/Fonts/CAD"]',
    ) as HTMLButtonElement;
    await act(async () => {
      removeBtn.click();
    });
    expect(api.removeFontDir).toHaveBeenCalledWith("/Library/Fonts/CAD");
  });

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
      tool: "miaotu_diff",
      title: "Diff A-101.dwg → A-102.dwg",
      kpiLine: "+18 added · -14 removed · 2 hotspots",
      offline: true,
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

  it("renders sidebar preview for PDF and mounts plugins.bundle.config, sidebar, and 12 tool.call.toolview slots", async () => {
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
    const clientCtx: DshClientContext = {
      locale: {
        register: vi.fn(),
        getLocale: () => ({ active: "zh" }),
      },
      remote: {
        $mount: vi.fn(async () => () => {}),
        miaotu: api,
      },
      sidebarRight: { openTab },
      sidebarRightTabs: {
        register(tab) {
          registeredTabKind = String(tab.kind ?? "");
          expect(tab.priority).toBe("extension");
          expect(tab.patterns).toEqual([
            "*.dwg",
            "*.dxf",
            "*.ncad",
            "*.dwg..octet-stream",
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
    expect(registeredToolKeys).toHaveLength(12);
    expect(registeredToolKeys).toContain("miaotu_inspect");
    expect(registeredToolKeys).toContain("miaotu_open");

    const ToolSlot = registeredSlots.get("tool.call.toolview")!;
    const runningHost = mountElement(
      React.createElement(ToolSlot, {
        toolName: "miaotu_inspect",
        phase: "start",
        locale: "zh",
      }),
    );
    expect(
      runningHost.querySelector(
        '[data-testid="miaotu-tool-running-miaotu_inspect"]',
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
    expect(api.previewDrawing).toHaveBeenCalledWith({ path: "/tmp/A 1.dwg" });
    expect(treeHost?.querySelector("img")?.alt).toBe("A 1.dwg");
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
    let guide: HTMLDivElement | undefined;
    await act(async () => {
      guide = mountElement(<SidebarSlot />);
    });
    expect(
      guide?.querySelector('[data-testid="miaotu-drawing-path"]'),
    ).not.toBeNull();
    const previewArtifact: PreviewArtifact = {
      kind: "render",
      title: "A",
      sourceDrawing: "/tmp/A.dwg",
      filePath: "/tmp/A.png",
      viewportBounds: { min_x: 0, min_y: 0, max_x: 10, max_y: 5 },
      updatedAt: "today",
    };
    const hydrated = {
      ...previewArtifact,
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
    };
    vi.mocked(api.setLastPreview).mockResolvedValueOnce(hydrated);
    const resultHost = mountElement(
      <ToolSlot
        phase="result"
        presentationMeta={{
          tool: "miaotu_render",
          title: "Rendered",
          offline: true,
          kpiLine: "10×5",
          details: [],
          previewArtifact,
        }}
      />,
    );
    await act(async () => {
      resultHost
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-card-preview-btn"]',
        )!
        .click();
    });
    expect(openTab).toHaveBeenCalledWith(PREVIEW_SIDEBAR_TAB_KIND);
    expect(api.setLastPreview).toHaveBeenCalledWith(previewArtifact);
    expect(guide?.querySelector("img")?.src).toBe(hydrated.imageDataUrl);
    expect(treeHost?.querySelector("img")?.alt).toBe("A 1.dwg");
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
    expect(PLUGIN_ID).toBe("dsh-miaotu");
  });
});
