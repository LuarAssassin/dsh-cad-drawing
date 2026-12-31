import type { DshClientContext, SlotViewProps } from "../src/client/index.tsx";
import * as React from "react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  apply as applyClient,
  MiaotuSidebarPreview,
  MiaotuToolView,
  PREVIEW_SIDEBAR_TAB_KIND,
} from "../src/client/index.tsx";
import { artifact as baseArtifact, mount } from "./helpers/canvas.tsx";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

vi.mock("@deepseek-ai/dsh-client-ui-primitives/client", async () => {
  const { createPrimitivesMock } = await import("./helpers/client-mocks.ts");
  return createPrimitivesMock();
});

describe("project ECHO v2.0 P1 + P2 shell, empty stage, and direct canvas gestures", () => {
  it("renders P1 acoustic shimmer verbs, EchoGuideIcon, and right-sidebar tab title + context menu slots", async () => {
    const zhRunning = mount(
      <MiaotuToolView toolName="cad_audit" phase="start" locale="zh" />,
    );
    expect(zhRunning.container.textContent).toContain("听诊尺寸与变更偏差");
    expect(
      zhRunning.container.querySelector('[data-shimmer="true"]'),
    ).toBeTruthy();

    const enViewer = mount(
      <MiaotuToolView toolName="cad_viewer" phase="start" locale="en" />,
    );
    expect(enViewer.container.textContent).toContain("Aligning viewport");
    const enFallback = mount(
      <MiaotuToolView toolName="cad_draw" phase="start" locale="en" />,
    );
    expect(enFallback.container.textContent).toContain("Sounding blueprint");
    const enQuery = mount(
      <MiaotuToolView toolName="cad_query" phase="start" locale="en" />,
    );
    expect(enQuery.container.textContent).toContain("Tracing geometry");
    const enExport = mount(
      <MiaotuToolView toolName="cad_export" phase="start" locale="en" />,
    );
    expect(enExport.container.textContent).toContain(
      "Crystallizing deliverable",
    );

    const api = createMockApi(createMockSnapshot(true));
    const slots = new Map<string, React.ComponentType<SlotViewProps>>();
    let guideIconComp: React.ComponentType | undefined;

    const ctx: DshClientContext = {
      locale: { getLocale: () => "zh" },
      remote: { miaotu: api },
      sidebarRightTabs: {
        register(tab) {
          guideIconComp = tab.guide[0]?.icon;
          return () => {};
        },
      },
      slots: {
        inject(_name, factory) {
          return factory();
        },
        register(opts, comp) {
          slots.set(String(opts.name), comp);
          return () => {};
        },
      },
    };
    const dispose = await applyClient(ctx);

    expect(guideIconComp).toBeTruthy();
    const GuideIcon = guideIconComp!;
    const iconHost = mount(<GuideIcon />);
    const svg = iconHost.container.querySelector("svg")!;
    expect(svg.getAttribute("width")).toBe("36");

    const TitleSlot = slots.get("sidebar.right.pane.tab.title")!;
    const titleHost = mount(
      <TitleSlot
        tab={{
          kind: PREVIEW_SIDEBAR_TAB_KIND,
          contentId: "dsh-resource://file/session/s1//workspace/A-101.dwg",
        }}
      />,
    );
    expect(titleHost.container.textContent).toContain("A-101.dwg");
    expect(titleHost.container.querySelector("svg")).toBeTruthy();

    const dismiss = vi.fn();
    const MenuSlot = slots.get("sidebar.right.tab.menu.item")!;
    const menuHost = mount(
      <MenuSlot
        dismiss={dismiss}
        tab={{
          kind: PREVIEW_SIDEBAR_TAB_KIND,
          contentId: "dsh-resource://file/session/s1//workspace/A-101.dwg",
        }}
      />,
    );
    const items = menuHost.container.querySelectorAll('[role="menuitem"]');
    expect(items.length).toBe(2);
    act(() => (items[1] as HTMLButtonElement).click());
    expect(api.openDesktopCompanion).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/workspace/A-101.dwg" }),
    );
    expect(dismiss).toHaveBeenCalledTimes(1);

    await dispose();
  });

  it("renders P2 Silent Depths empty stage (<=14 chars), workspace quick-pick list, and drop-to-open", async () => {
    const api = createMockApi(createMockSnapshot(false));
    vi.mocked(api.viewerQuery).mockImplementation(async (input) => {
      if (input.kind === "listWorkspaceDrawings") {
        return {
          kind: "listWorkspaceDrawings",
          workspaceRoot: "/workspace",
          drawings: [
            {
              name: "建施-01.dwg",
              path: "/workspace/建施-01.dwg",
              displayPath: "建施-01.dwg",
              bytes: 204800,
              updatedAtMs: 1700000000000,
              hasOriginalBackup: true,
              takeoffCount: 5,
              openAuditIssueCount: 1,
              annotationCount: 2,
              measurementCount: 0,
            },
          ],
        };
      }
      return {
        kind: "readAsset",
        mediaType: "image/png",
        fileName: "preview.png",
        dataBase64:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      };
    });

    const view = mount(<MiaotuSidebarPreview api={api} locale="zh" />);
    const headline = view.container.querySelector(
      '[data-testid="miaotu-empty-headline"]',
    )!;
    expect((headline.textContent ?? "").trim().length).toBeLessThanOrEqual(14);

    await vi.waitFor(() =>
      expect(
        view.container.querySelector(
          '[data-testid="miaotu-quick-file-建施-01.dwg"]',
        ),
      ).toBeTruthy(),
    );
    expect(
      view.container.querySelector('[data-testid="miaotu-drawing-path"]'),
    ).toBeNull();

    await act(async () => {
      view.container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-quick-file-建施-01.dwg"]',
        )!
        .click();
    });
    expect(api.openDrawingSession).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/workspace/建施-01.dwg" }),
    );
  });

  it("supports P2 <4px single-click pick + Echo Ping + EntityInspectorCard, Window vs Crossing marquee, Solo/unlock layers, and 3-level Esc LIFO", async () => {
    const api = createMockApi(createMockSnapshot(false));
    const customLayers = [
      { name: "pipes", visible: true, entityCount: 8 },
      { name: "walls", visible: true, entityCount: 4 },
      { name: "defpoints", visible: false, entityCount: 3 },
    ];
    const baseOpen = api.openDrawingSession;
    vi.mocked(api.openDrawingSession).mockImplementation(async (inp) => {
      const desc = await baseOpen(inp);
      return { ...desc, layers: customLayers, layerCount: 3 };
    });
    const view = mount(
      <MiaotuSidebarPreview
        api={api}
        locale="en"
        artifact={{
          ...baseArtifact,
          layouts: ["Model", "A1-Sheet"],
          layers: customLayers,
        }}
      />,
    );
    view.wheel(0);

    expect(
      view.container.querySelector('[data-testid="miaotu-scale-bar"]'),
    ).toBeTruthy();
    expect(
      view.container
        .querySelector('[data-testid="miaotu-space-trigger"]')
        ?.textContent?.trim(),
    ).toBe("Model · All");

    act(() => {
      view.container
        .querySelector<HTMLButtonElement>('[data-testid="miaotu-btn-more"]')!
        .click();
    });
    act(() => {
      view.container
        .querySelector<HTMLElement>('[data-testid="miaotu-more-export-btn"]')!
        .closest("button")!
        .click();
    });
    expect(
      view.container.querySelector('[data-testid="miaotu-export-drawer"]'),
    ).toBeTruthy();
    act(() => {
      view.container
        .querySelector<HTMLButtonElement>('[data-testid="miaotu-btn-export"]')!
        .click();
    });

    view.pointer("pointerdown", 60, 70);
    view.pointer("pointerup", 61, 71);
    await vi.waitFor(() =>
      expect(
        view.container.querySelector('[data-testid="miaotu-entity-inspector"]'),
      ).toBeTruthy(),
    );
    expect(
      view.container.querySelector('[data-testid="miaotu-echo-ping"]'),
    ).toBeTruthy();
    expect(
      view.container.querySelector('[data-testid="miaotu-entity-inspector"]')
        ?.textContent,
    ).toContain("DN50");

    await act(async () => {
      view.container
        .querySelector<HTMLButtonElement>(
          '[data-testid="miaotu-entity-solo-layer"]',
        )!
        .click();
    });
    expect(api.openDrawingSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ dimLayers: ["walls", "defpoints"] }),
    );

    view.pointer("pointerdown", 40, 50, 0, true);
    view.pointer("pointermove", 140, 110, 0, true);
    expect(
      view.canvas
        .querySelector('[data-testid="miaotu-select-marquee"]')
        ?.getAttribute("data-marquee-mode"),
    ).toBe("window");
    view.pointer("pointerup", 140, 110, 0, true);
    await vi.waitFor(() =>
      expect(api.viewerQuery).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "pick", mode: "window" }),
      ),
    );

    view.pointer("pointerdown", 160, 120, 0, true);
    view.pointer("pointermove", 50, 60, 0, true);
    expect(
      view.canvas
        .querySelector('[data-testid="miaotu-select-marquee"]')
        ?.getAttribute("data-marquee-mode"),
    ).toBe("crossing");
    view.pointer("pointerup", 50, 60, 0, true);
    await vi.waitFor(() =>
      expect(api.viewerQuery).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "pick", mode: "crossing" }),
      ),
    );

    await act(async () => view.button("Layers").click());
    const hiddenSourceRow = view.container.querySelector(
      '[data-layer-name="defpoints"]',
    )!;
    expect(hiddenSourceRow.getAttribute("data-layer-state")).toBe("hidden");
    await act(async () => {
      hiddenSourceRow
        .querySelector<HTMLButtonElement>('[data-state="visible"]')!
        .click();
    });
    expect(
      view.container
        .querySelector('[data-layer-name="defpoints"]')
        ?.getAttribute("data-layer-state"),
    ).toBe("visible");

    await act(async () => view.button("Measure").click());
    await act(async () => {
      view.pointer("pointerdown", 40, 40);
      view.pointer("pointerup", 40, 40);
    });
    expect(
      view.container.querySelector('[data-testid="miaotu-measure-drawer"]'),
    ).toBeTruthy();

    const root = view.container.querySelector(".mt-viewer")!;
    act(() => {
      root.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(
      view.container.querySelector('[data-testid="miaotu-measure-drawer"]'),
    ).toBeTruthy();

    act(() => {
      root.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(
      view.container.querySelector('[data-testid="miaotu-selected-pill"]'),
    ).toBeNull();
    expect(
      view.container.querySelector('[data-testid="miaotu-measure-drawer"]'),
    ).toBeTruthy();

    act(() => {
      root.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(
      view.container.querySelector('[data-testid="miaotu-measure-drawer"]'),
    ).toBeNull();
  });
});
