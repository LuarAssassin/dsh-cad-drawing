import type { DshClientContext, SlotViewProps } from "../src/client/index.tsx";
import type {
  MiaotuRpcApi,
  PluginStateSnapshot,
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
import {
  DEFAULT_PLUGIN_SETTINGS,
  MIAOTU_INSTALL_PROMPT,
  MIAOTU_INSTALL_URL,
  PLUGIN_ID,
} from "../src/shared/types.ts";

vi.mock("@deepseek-ai/dsh-client-ui-primitives/client", () => {
  const Button = React.forwardRef<
    HTMLButtonElement,
    React.ButtonHTMLAttributes<HTMLButtonElement> & {
      variant?: string;
      size?: string;
      icon?: React.ReactNode;
    }
  >(({ children, icon, variant, size, ...rest }, ref) =>
    React.createElement(
      "button",
      {
        ref,
        type: "button",
        "data-variant": variant,
        "data-size": size,
        ...rest,
      },
      icon,
      children,
    ),
  );
  const Input = React.forwardRef<
    HTMLInputElement,
    React.InputHTMLAttributes<HTMLInputElement>
  >((props, ref) => React.createElement("input", { ref, ...props }));
  const SegmentedControl = ({
    id,
    value,
    options,
    onChange,
  }: {
    id: string;
    value: string;
    options: Array<{ value: string; label: string }>;
    onChange: (next: string) => void;
  }) =>
    React.createElement(
      "div",
      { role: "radiogroup", id },
      options.map((opt) =>
        React.createElement(
          "button",
          {
            key: opt.value,
            type: "button",
            role: "radio",
            "aria-checked": value === opt.value,
            "data-testid": `${id}-${opt.value}`,
            onClick: () => onChange(opt.value),
          },
          opt.label,
        ),
      ),
    );
  const StateDot = ({ state }: { state: string }) =>
    React.createElement("span", {
      "data-testid": "state-dot",
      "data-state": state,
    });
  const Tag = ({
    children,
    tone,
  }: {
    children?: React.ReactNode;
    tone?: string;
  }) => React.createElement("span", { "data-tag-tone": tone }, children);
  const Icon = () => React.createElement("svg", { width: 12, height: 12 });
  return {
    Button,
    Input,
    SegmentedControl,
    StateDot,
    Tag,
    IconCheckOutlineRegular: Icon,
    IconCopyOutlineRegular: Icon,
    IconLinkOutlineRegular: Icon,
    IconShieldOutlineRegular: Icon,
  };
});

const containers: HTMLDivElement[] = [];

function mountElement(element: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  containers.push(host);
  const root = createRoot(host);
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
  while (containers.length > 0) {
    containers.pop()?.remove();
  }
});

function createMockSnapshot(installed = false): PluginStateSnapshot {
  return {
    pluginVersion: "1.0.1",
    settings: {
      ...DEFAULT_PLUGIN_SETTINGS,
      fontDirs: ["/Library/Fonts/CAD"],
    },
    binary: {
      state: "ready",
      binaryPath: "/Users/dev/.dsh/cache/miaotu-cli/1.0.1/miaotu-cli",
      version: "1.0.1",
      source: "cache",
      sha256:
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      downloadedBytes: 0,
      totalBytes: null,
      percent: 100,
      error: null,
    },
    desktopApp: {
      installed,
      appPath: installed ? "/Applications/Miaotu.app" : null,
      platform: "darwin",
      installUrl: MIAOTU_INSTALL_URL,
      installPrompt: MIAOTU_INSTALL_PROMPT,
    },
    lastPreview: null,
  };
}

function createMockApi(snapshot: PluginStateSnapshot): MiaotuRpcApi {
  let state = snapshot;
  return {
    getState: vi.fn(async () => state),
    updateSettings: vi.fn(async (patch) => {
      state = { ...state, settings: { ...state.settings, ...patch } };
      return state;
    }),
    addFontDir: vi.fn(async (dir) => {
      state = {
        ...state,
        settings: {
          ...state.settings,
          fontDirs: [...state.settings.fontDirs, dir],
        },
      };
      return state;
    }),
    removeFontDir: vi.fn(async (dir) => {
      state = {
        ...state,
        settings: {
          ...state.settings,
          fontDirs: state.settings.fontDirs.filter((d) => d !== dir),
        },
      };
      return state;
    }),
    checkBinary: vi.fn(async () => state),
    downloadBinary: vi.fn(async () => state),
    detectDesktopApp: vi.fn(async () => state),
    openInDesktop: vi.fn(async (input) => ({
      installed: state.desktopApp.installed,
      launched: state.desktopApp.installed,
      uri: `miaotu://open?path=${encodeURIComponent(input.path)}`,
      appPath: state.desktopApp.appPath,
      installUrl: MIAOTU_INSTALL_URL,
      installPrompt: MIAOTU_INSTALL_PROMPT,
      message: state.desktopApp.installed ? "Opened" : "Not installed",
    })),
    getLastPreview: vi.fn(async () => state.lastPreview),
    setLastPreview: vi.fn(async (artifact) => {
      state = { ...state, lastPreview: artifact };
      return artifact;
    }),
  };
}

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
    expect(host.textContent).toContain("/Library/Fonts/CAD");
    expect(host.textContent).toContain(MIAOTU_INSTALL_URL);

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

  it("renders sidebar preview for PDF and empty states and mounts client slots", async () => {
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
    let registeredTabKind = "";
    const clientCtx: DshClientContext = {
      locale: {
        register: vi.fn(),
        getLocale: () => ({ active: "zh" }),
      },
      remote: {
        $mount: vi.fn(async () => () => {}),
        miaotu: api,
      },
      sidebarRightTabs: {
        register(tab) {
          registeredTabKind = String(tab.kind ?? "");
          return () => {};
        },
      },
      slots: {
        inject(_slotName, factory) {
          return factory();
        },
        register(options, component) {
          registeredSlots.set(String(options.name), component);
          return () => {};
        },
      },
    };

    const dispose = await applyClient(clientCtx);
    expect(registeredTabKind).toBe(PREVIEW_SIDEBAR_TAB_KIND);
    expect(registeredSlots.has("plugins.bundle.config")).toBe(true);
    expect(registeredSlots.has("sidebar.right.pane.tab")).toBe(true);
    expect(registeredSlots.has("tool.result.card")).toBe(true);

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
