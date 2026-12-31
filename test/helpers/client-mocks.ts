import type {
  DrawingSessionDescriptor,
  ExportFromViewerInput,
  MiaotuRpcApi,
  MutateLedgerInput,
  OpenDesktopInput,
  OpenDrawingSessionInput,
  PluginSettingsPatch,
  PluginStateSnapshot,
  SyncViewerStateInput,
  ViewerExportResult,
  ViewerQueryInput,
  ViewerQueryResult,
} from "../../src/shared/types.ts";
import * as React from "react";
import { vi } from "vitest";
import {
  createEmptyDrawingLedger,
  DEFAULT_PLUGIN_SETTINGS,
  MIAOTU_INSTALL_PROMPT,
  MIAOTU_INSTALL_URL,
  PLUGIN_VERSION,
} from "../../src/shared/types.ts";

const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const MOCK_TOKEN = "mock_asset_token_0123456789abcdef";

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
      binaryPath: "/Users/dev/.dsh/cache/miaotu-cli/1.0.5/miaotu-cli",
      version: "1.0.5",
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
  };
}

export function createMockApi(snapshot: PluginStateSnapshot): MiaotuRpcApi {
  let state = snapshot;
  return {
    getPluginState: vi.fn(async () => state),
    updatePluginSettings: vi.fn(async (patch: PluginSettingsPatch) => {
      let fontDirs = patch.fontDirs ?? state.settings.fontDirs;
      if (patch.addFontDir && !fontDirs.includes(patch.addFontDir)) {
        fontDirs = [...fontDirs, patch.addFontDir];
      }
      if (patch.removeFontDir) {
        fontDirs = fontDirs.filter((d: string) => d !== patch.removeFontDir);
      }
      state = {
        ...state,
        settings: {
          ...state.settings,
          ...(patch.customBinaryPath !== undefined
            ? { customBinaryPath: patch.customBinaryPath }
            : {}),
          ...(patch.releaseBaseUrl !== undefined
            ? { releaseBaseUrl: patch.releaseBaseUrl }
            : {}),
          ...(patch.defaultPdfColor !== undefined
            ? { defaultPdfColor: patch.defaultPdfColor }
            : {}),
          ...(patch.defaultRenderTheme !== undefined
            ? { defaultRenderTheme: patch.defaultRenderTheme }
            : {}),
          fontDirs,
        },
      };
      return state;
    }),
    manageBinary: vi.fn(async () => state),
    syncSessionViewer: vi.fn(async (input: SyncViewerStateInput) => ({
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      bridgeRevision: 0,
      open: input.open,
      filePath: input.filePath ?? null,
      updatedAt: new Date().toISOString(),
    })),
    getSessionViewer: vi.fn(async () => null),
    openDrawingSession: vi.fn(
      async (
        input: OpenDrawingSessionInput,
      ): Promise<DrawingSessionDescriptor> => {
        const bounds = { min_x: 0, min_y: 0, max_x: 400, max_y: 200 };
        const viewportBounds = input.bbox
          ? {
              min_x: input.bbox[0],
              min_y: input.bbox[1],
              max_x: input.bbox[2],
              max_y: input.bbox[3],
            }
          : bounds;
        return {
          filePath: input.path,
          title: input.path.split("/").at(-1) ?? input.path,
          format: "dwg",
          units: "mm",
          activeLayout: input.layout ?? "Model",
          layouts: ["Model"],
          bounds,
          viewportBounds,
          entityCount: 120,
          layerCount: 2,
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
          docRevision: 1,
          snapSupported: true,
          theme: input.theme ?? "dark",
          activeSheet: input.sheet ?? null,
          hiddenLayers: input.hideLayers ?? [],
          dimmedLayers: input.dimLayers ?? [],
          ...(input.highlightHandle
            ? { highlightHandle: input.highlightHandle }
            : {}),
          ledger: createEmptyDrawingLedger(input.path),
          vector: { supported: false, reason: "cli" },
          raster: {
            token: MOCK_TOKEN,
            route: null,
            mediaType: "image/png",
            width: input.width ?? 800,
            height: input.height ?? 400,
          },
          elapsedMs: 2,
          updatedAt: "2026-12-28T06:00:00Z",
        };
      },
    ),
    viewerQuery: vi.fn(
      async (input: ViewerQueryInput): Promise<ViewerQueryResult> => {
        if (input.kind === "search") {
          return {
            kind: "search",
            query: input.query,
            totalMatches: 2,
            matches: [0, 1].map((i) => ({
              handle: String(i),
              text: input.query,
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
          };
        }
        if (input.kind === "snap") {
          return { kind: "snap", hit: null, elapsedMs: 0 };
        }
        if (input.kind === "pick") {
          return {
            kind: "pick",
            entities: [
              {
                handle: "3F9A",
                kind: "LWPOLYLINE",
                layer: "pipes",
                bounds: { min_x: 20, min_y: 30, max_x: 80, max_y: 70 },
                width: 60,
                height: 40,
                length: 200,
                closedArea: 2400,
                nearbyTexts: ["DN50"],
              },
            ],
            totalMatched: 1,
            aggregateBounds: { min_x: 20, min_y: 30, max_x: 80, max_y: 70 },
            elapsedMs: 1,
          };
        }
        if (input.kind === "closeVector") {
          return { kind: "closeVector", closed: true };
        }
        if (input.kind === "vectorTiles") {
          return { kind: "vectorTiles", data: "" };
        }
        if (input.kind === "rasterViewport") {
          const [a, b, c, d] = input.bbox ?? [0, 0, 400, 200];
          const w = input.width ?? 800;
          const h = input.height ?? 400;
          const ppw = Math.min(w / (c - a), h / (d - b)) * 0.88;
          return {
            kind: "rasterViewport",
            asset: {
              token: MOCK_TOKEN,
              route: null,
              mediaType: "image/png",
              width: w,
              height: h,
            },
            width: w,
            height: h,
            viewportBounds: {
              min_x: (a + c - w / ppw) / 2,
              max_x: (a + c + w / ppw) / 2,
              min_y: (b + d - h / ppw) / 2,
              max_y: (b + d + h / ppw) / 2,
            },
            elapsedMs: 1,
          };
        }
        return {
          kind: "readAsset",
          mediaType: "image/png",
          fileName: "preview.png",
          dataBase64: TINY_PNG_B64,
        };
      },
    ),
    mutateLedger: vi.fn(async (input: MutateLedgerInput) => ({
      ledger: createEmptyDrawingLedger(input.path),
      workspaceStoreDir: "/tmp/.dsh-cad",
      indexPath: "/tmp/.dsh-cad/INDEX.md",
      bridgeRevision: 1,
    })),
    exportFromViewer: vi.fn(
      async (input: ExportFromViewerInput): Promise<ViewerExportResult> => {
        if (input.kind === "pdf") {
          return {
            kind: "pdf",
            mode: input.mode,
            color: input.color ?? "paper",
            outPath: "/exports/test.pdf",
            pages: 1,
            rasterImages: 0 as const,
            bytes: 512,
            elapsedMs: 2,
            asset: {
              token: MOCK_TOKEN,
              route: null,
              mediaType: "application/pdf",
              fileName: "test.pdf",
              bytes: 512,
            },
          };
        }
        return {
          kind: "table",
          format: input.format,
          outPath: `/exports/test.${input.format}`,
          recordCount: input.records.length,
          totals: {},
          bytes: 512,
          elapsedMs: 2,
          asset: {
            token: MOCK_TOKEN,
            route: null,
            mediaType: "text/csv",
            fileName: `test.${input.format}`,
            bytes: 512,
          },
        };
      },
    ),
    openDesktopCompanion: vi.fn(async (input: OpenDesktopInput) => ({
      installed: state.desktopApp.installed,
      launched: state.desktopApp.installed && !input.isRemoteClient,
      uri: `miaotu://open?path=${encodeURIComponent(input.path)}`,
      appPath: state.desktopApp.appPath,
      installUrl: MIAOTU_INSTALL_URL,
      installPrompt: MIAOTU_INSTALL_PROMPT,
      message: state.desktopApp.installed ? "Opened" : "Not installed",
    })),
  };
}
