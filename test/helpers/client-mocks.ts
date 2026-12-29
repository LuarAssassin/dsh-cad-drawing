import type {
  MiaotuRpcApi,
  PluginStateSnapshot,
} from "../../src/shared/types.ts";
import * as React from "react";
import { vi } from "vitest";
import {
  DEFAULT_PLUGIN_SETTINGS,
  MIAOTU_INSTALL_PROMPT,
  MIAOTU_INSTALL_URL,
  PLUGIN_VERSION,
} from "../../src/shared/types.ts";

export function createPrimitivesMock(): Record<string, unknown> {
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
}

export function createMockSnapshot(installed = false): PluginStateSnapshot {
  return {
    pluginVersion: PLUGIN_VERSION,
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

export function createMockApi(snapshot: PluginStateSnapshot): MiaotuRpcApi {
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
    searchDrawing: vi.fn(async ({ query }) => ({
      query,
      totalMatches: 2,
      matches: [0, 1].map((i) => ({
        handle: String(i),
        text: query,
        layer: "pipes",
        sheetIndex: i,
        bounds: {
          min_x: 40 + 100 * i,
          min_y: 50,
          max_x: 50 + 100 * i,
          max_y: 55,
        },
      })),
      elapsedMs: 1,
    })),
    snapDrawing: vi.fn(async () => ({ hit: null, elapsedMs: 0 })),
    exportDrawingPdf: vi.fn(async ({ mode, color }) => ({
      mode,
      color: color ?? "paper",
      outPath: "/exports/test.pdf",
      pages: 1,
      rasterImages: 0 as const,
      bytes: 512,
      elapsedMs: 2,
    })),
    exportMeasurements: vi.fn(async ({ format, records }) => ({
      format,
      outPath: `/exports/test.${format}`,
      recordCount: records.length,
      totals: {},
      bytes: 512,
      elapsedMs: 2,
    })),
    previewDrawing: vi.fn(async (input) => ({
      kind: "render" as const,
      sourceDrawing: input.path,
      width: input.width ?? 800,
      height: input.height ?? 400,
      viewportBounds: { min_x: 0, min_y: 0, max_x: 400, max_y: 200 },
      title: input.path.split("/").at(-1) ?? input.path,
      filePath: "/tmp/preview.png",
      updatedAt: "2026-12-28",
      imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      theme: input.theme ?? "dark",
      activeSheet: input.sheet ?? null,
      hiddenLayers: input.hideLayers ?? [],
      dimmedLayers: input.dimLayers ?? [],
      bbox: input.bbox,
    })),
    getLastPreview: vi.fn(async () => state.lastPreview),
    setLastPreview: vi.fn(async (artifact) => {
      state = { ...state, lastPreview: artifact };
      return artifact;
    }),
    getViewerState: vi.fn(async () => null),
    syncViewerState: vi.fn(async () => null),
  };
}
