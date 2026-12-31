import type {
  MiaotuRpcApi,
  PluginStateSnapshot,
  PreviewArtifact,
  ToolPresentationMeta,
} from "../src/shared/types.ts";
import * as React from "react";
import { createRoot } from "react-dom/client";
import {
  MiaotuResultCard,
  MiaotuSettingsPage,
  MiaotuSidebarPreview,
} from "../src/client/index.tsx";
import {
  DEFAULT_PLUGIN_SETTINGS,
  MIAOTU_INSTALL_PROMPT,
  MIAOTU_INSTALL_URL,
  PLUGIN_VERSION,
} from "../src/shared/types.ts";

const SAMPLE_DIFF_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="280" viewBox="0 0 520 280" fill="none">
  <rect width="520" height="280" fill="#0A101D"/>
  <path d="M40 40H480V240H40Z" stroke="#64748B" stroke-width="2"/>
  <path d="M40 140H260M260 40V240" stroke="#475569" stroke-width="1.4"/>
  <line x1="340" y1="40" x2="340" y2="240" stroke="#FB7185" stroke-width="2.5" stroke-dasharray="6 4"/>
  <line x1="378" y1="40" x2="378" y2="240" stroke="#38BDF8" stroke-width="2.8"/>
  <path d="M378 190A30 30 0 0 1 408 160" stroke="#38BDF8" stroke-width="2"/>
  <rect x="322" y="64" width="102" height="154" rx="8" fill="#2563EB" fill-opacity="0.14" stroke="#60A5FA" stroke-width="1.5" stroke-dasharray="5 3"/>
</svg>`;

const SAMPLE_DIFF_DATA_URL = `data:image/svg+xml;base64,${btoa(SAMPLE_DIFF_SVG)}`;

const DIFF_ARTIFACT: PreviewArtifact = {
  kind: "diff",
  title: "Diff · 建施-02-施工图.dwg",
  filePath: "/Users/engineer/project/out/A-102-diff.png",
  sourceDrawing: "/Users/engineer/project/A-102-v2.dwg",
  assetUrl: SAMPLE_DIFF_DATA_URL,
  width: 1920,
  height: 1080,
  bytes: 184320,
  viewportBounds: { min_x: 1200, min_y: 800, max_x: 9600, max_y: 5000 },
  hotspotsCount: 2,
  addedSegments: 18,
  removedSegments: 14,
  updatedAt: "2026-12-28T06:00:00Z",
};

const PDF_ARTIFACT: PreviewArtifact = {
  kind: "pdf",
  title: "建施-02-审图批注.pdf",
  filePath: "/Users/engineer/project/out/A-102-review.pdf",
  sourceDrawing: "/Users/engineer/project/A-102-v2.dwg",
  bytes: 214016,
  pages: 3,
  rasterImages: 0,
  updatedAt: "2026-12-28T06:00:00Z",
};

const INSPECT_META: ToolPresentationMeta = {
  tool: "cad_inspect",
  title: "建施-02-施工图.dwg",
  kpiLine: "128,420 entities · 34 layers · 3 sheets · mm",
  elapsedMs: 4.8,
  warning: {
    missingXrefs: ["GRID_BASE.dwg"],
    missingFontCount: 2,
    truncated: false,
  },
  details: [
    { label: "Format", value: "DWG (AC1032)" },
    { label: "Segments", value: "240,100" },
    { label: "Block Refs", value: "420" },
  ],
  sourcePath: "/Users/engineer/project/A-102-v2.dwg",
  layout: "Model",
};

const DIFF_META: ToolPresentationMeta = {
  tool: "cad_audit",
  title: "双版比对 V1 → V2",
  kpiLine: "+18 added · -14 removed · 2 hotspots",
  elapsedMs: 9.2,
  details: [
    { label: "Unchanged", value: "9,420" },
    { label: "Tolerance", value: "0.0 mm" },
    { label: "Aligned Sheets", value: "Yes" },
  ],
  previewArtifact: DIFF_ARTIFACT,
  sourcePath: "/Users/engineer/project/A-102-v2.dwg",
  handle: "3F9A",
};

const PDF_META: ToolPresentationMeta = {
  tool: "cad_export_pdf",
  title: "PDF · 建施-02-审图批注.pdf",
  kpiLine: "3 pages · 209.0 KB · paper",
  elapsedMs: 18.5,
  details: [
    { label: "Output", value: PDF_ARTIFACT.filePath },
    { label: "Raster Images", value: "0" },
  ],
  previewArtifact: PDF_ARTIFACT,
  sourcePath: "/Users/engineer/project/A-102-v2.dwg",
};

function ProofWorkspace(): React.ReactElement {
  const [snapshot, setSnapshot] = React.useState<PluginStateSnapshot>({
    pluginVersion: PLUGIN_VERSION,
    settings: {
      ...DEFAULT_PLUGIN_SETTINGS,
      fontDirs: ["/Library/Fonts/GB-SHX", "/Users/engineer/cad-fonts"],
    },
    binary: {
      state: "ready",
      binaryPath: "/Users/engineer/.dsh/cache/miaotu-cli/1.0.5/miaotu-cli",
      version: "1.0.5",
      source: "cache",
      sha256:
        "9b74c9897bac770ffc029102a200c5de9b74c9897bac770ffc029102a200c5de",
      downloadedBytes: 0,
      totalBytes: null,
      percent: 100,
      error: null,
    },
    desktopApp: {
      installed: false,
      appPath: null,
      platform: "darwin",
      installUrl: MIAOTU_INSTALL_URL,
      installPrompt: MIAOTU_INSTALL_PROMPT,
    },
  });

  const [activeArtifact, setActiveArtifact] =
    React.useState<PreviewArtifact | null>(DIFF_ARTIFACT);

  const unavailable = async (): Promise<never> => {
    throw new Error("Requires a live host");
  };

  const api = React.useMemo<MiaotuRpcApi>(() => {
    let current = snapshot;
    const commit = (next: PluginStateSnapshot) => {
      current = next;
      setSnapshot(next);
      return next;
    };
    return {
      getPluginState: async () => current,
      updatePluginSettings: async (patch) => {
        let fontDirs = current.settings.fontDirs;
        if (patch.fontDirs) fontDirs = patch.fontDirs;
        if (patch.addFontDir && !fontDirs.includes(patch.addFontDir)) {
          fontDirs = [...fontDirs, patch.addFontDir];
        }
        if (patch.removeFontDir) {
          fontDirs = fontDirs.filter((item) => item !== patch.removeFontDir);
        }
        return commit({
          ...current,
          settings: {
            ...current.settings,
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
        });
      },
      manageBinary: async () => current,
      syncSessionViewer: async (input) => ({
        bridgeRevision: 1,
        open: input.open,
        filePath: input.filePath ?? null,
        updatedAt: new Date().toISOString(),
      }),
      getSessionViewer: async () => null,
      openDrawingSession: unavailable,
      viewerQuery: unavailable,
      mutateLedger: unavailable,
      exportFromViewer: unavailable,
      openDesktopCompanion: async (input) => ({
        installed: false,
        launched: false,
        uri: `miaotu://open?path=${encodeURIComponent(input.path)}`,
        appPath: null,
        installUrl: MIAOTU_INSTALL_URL,
        installPrompt: MIAOTU_INSTALL_PROMPT,
        message: `Follow ${MIAOTU_INSTALL_URL}`,
      }),
    };
  }, [snapshot]);

  return React.createElement(
    "div",
    { className: "proof-grid" },
    React.createElement(
      "section",
      { className: "proof-panel" },
      React.createElement(MiaotuSettingsPage, {
        api,
        locale: "zh",
        initialSnapshot: snapshot,
      }),
    ),
    React.createElement(
      "section",
      { className: "proof-panel proof-cards" },
      React.createElement(MiaotuResultCard, {
        meta: INSPECT_META,
        locale: "zh",
        onOpenDesktop: () => {},
      }),
      React.createElement(MiaotuResultCard, {
        meta: DIFF_META,
        locale: "zh",
        onPreview: (art) => setActiveArtifact(art),
        onOpenDesktop: () => {},
      }),
      React.createElement(MiaotuResultCard, {
        meta: PDF_META,
        locale: "zh",
        onPreview: (art) => setActiveArtifact(art),
        onOpenDesktop: () => {},
      }),
    ),
    React.createElement(
      "aside",
      { className: "proof-panel" },
      React.createElement(MiaotuSidebarPreview, {
        api,
        artifact: activeArtifact,
        locale: "zh",
      }),
    ),
  );
}

const mount = document.getElementById("root");
if (mount) {
  createRoot(mount).render(React.createElement(ProofWorkspace));
}
