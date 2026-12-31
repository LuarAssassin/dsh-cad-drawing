import type {
  DrawingLedger,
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
  MiaotuToolView,
} from "../src/client/index.tsx";
import {
  DEFAULT_PLUGIN_SETTINGS,
  MIAOTU_INSTALL_PROMPT,
  MIAOTU_INSTALL_URL,
  PLUGIN_VERSION,
} from "../src/shared/types.ts";
import {
  buildBlueprintSvg,
  buildRenderArtifact,
  buildSampleLedger,
  INSPECT_META,
  PDF_ARTIFACT,
  PDF_META,
  PROOF_WORKSPACE_DRAWINGS,
} from "./proof-fixtures.ts";

function ProofWorkspace(): React.ReactElement {
  const initialStage =
    document.body.getAttribute("data-stage-theme") === "light"
      ? "light"
      : "dark";
  const rawLayout = document.body.getAttribute("data-layout");
  const layoutMode =
    rawLayout === "sidebar" || rawLayout === "empty" ? rawLayout : "full";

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

  const ledgerRef = React.useRef<DrawingLedger>(buildSampleLedger());
  const baseRender = React.useMemo(
    () => buildRenderArtifact(initialStage, ledgerRef.current),
    [initialStage],
  );
  const [activeArtifact, setActiveArtifact] =
    React.useState<PreviewArtifact | null>(
      layoutMode === "empty" ? null : baseRender,
    );

  const diffMeta = React.useMemo<ToolPresentationMeta>(
    () => ({
      tool: "cad_audit",
      title: "双版比对 V1 → V2",
      kpiLine: "+18 added · -14 removed · 2 hotspots",
      elapsedMs: 9.2,
      details: [
        { label: "Unchanged", value: "9,420" },
        { label: "Tolerance", value: "0.0 mm" },
      ],
      previewArtifact: baseRender,
      sourcePath: "/Users/engineer/project/A-102-v2.dwg",
      handle: "3F9A",
    }),
    [baseRender],
  );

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
      openDrawingSession: async (input) => {
        const nextTheme = input.theme ?? initialStage;
        const art = buildRenderArtifact(nextTheme, ledgerRef.current);
        return {
          filePath: input.path,
          title: art.title,
          format: "dwg",
          units: "mm",
          activeLayout: input.layout ?? "Model",
          layouts: art.layouts ?? ["Model"],
          bounds: art.viewportBounds!,
          viewportBounds: art.viewportBounds!,
          entityCount: 128420,
          layerCount: 34,
          sheets: art.sheets ?? [],
          layers: art.layers ?? [],
          docRevision: 1,
          snapSupported: true,
          theme: nextTheme,
          activeSheet: input.sheet ?? null,
          hiddenLayers: input.hideLayers ?? [],
          dimmedLayers: input.dimLayers ?? [],
          hasOriginalBackup: true,
          originalBackupPath: art.originalBackupPath,
          ledger: ledgerRef.current,
          vector: { supported: false, reason: "proof" },
          raster: {
            token:
              nextTheme === "light"
                ? "proof_paper_svg_0123456789"
                : "proof_dark_svg_0123456789",
            route: null,
            mediaType: "image/svg+xml",
            width: 1920,
            height: 1080,
          },
          elapsedMs: 2,
          updatedAt: art.updatedAt,
        };
      },
      viewerQuery: async (input) => {
        if (input.kind === "listWorkspaceDrawings") {
          return {
            kind: "listWorkspaceDrawings",
            workspaceRoot: "/Users/engineer/project",
            drawings: PROOF_WORKSPACE_DRAWINGS,
          };
        }
        if (input.kind === "search") {
          return {
            kind: "search",
            query: input.query,
            totalMatches: 0,
            matches: [],
            elapsedMs: 1,
          };
        }
        if (input.kind === "snap") {
          return { kind: "snap", hit: null, elapsedMs: 0 };
        }
        if (input.kind === "pick") {
          const leftBox = {
            min_x: 2250,
            min_y: 2550,
            max_x: 3350,
            max_y: 3500,
          };
          const rightBox = {
            min_x: 5900,
            min_y: 1700,
            max_x: 7400,
            max_y: 3600,
          };
          const multi = Boolean(input.handles && input.handles.length > 0);
          return {
            kind: "pick",
            entities: multi
              ? [
                  {
                    handle: "3F9A",
                    kind: "LWPOLYLINE",
                    layer: "S-COL",
                    bounds: leftBox,
                    width: 600,
                    height: 600,
                    length: 2400,
                    closedArea: 360000,
                    nearbyTexts: ["GZ1"],
                  },
                  {
                    handle: "3F9B",
                    kind: "LWPOLYLINE",
                    layer: "A-WALL",
                    bounds: rightBox,
                    width: 1500,
                    height: 1900,
                    length: 6800,
                    closedArea: 0,
                    nearbyTexts: ["WL-2"],
                  },
                ]
              : [
                  {
                    handle: "3F9A",
                    kind: "LWPOLYLINE",
                    layer: "S-COL",
                    bounds: leftBox,
                    width: 600,
                    height: 600,
                    length: 2400,
                    closedArea: 360000,
                    nearbyTexts: ["GZ1"],
                  },
                ],
            totalMatched: multi ? 2 : 1,
            aggregateBounds: multi
              ? { min_x: 1500, min_y: 1100, max_x: 9100, max_y: 4700 }
              : leftBox,
            elapsedMs: 1,
          };
        }
        const isPaperToken =
          input.kind === "readAsset" && input.token.includes("paper");
        return {
          kind: "readAsset",
          mediaType: "image/svg+xml",
          fileName: "preview.svg",
          dataBase64: btoa(buildBlueprintSvg(isPaperToken)),
        };
      },
      mutateLedger: async (input) => {
        if (input.verifyTakeoffItem) {
          ledgerRef.current = {
            ...ledgerRef.current,
            takeoffItems: ledgerRef.current.takeoffItems.map((it) =>
              it.id === input.verifyTakeoffItem!.id
                ? { ...it, verifiedByHuman: input.verifyTakeoffItem!.verified }
                : it,
            ),
          };
        }
        if (input.updateAuditIssue) {
          ledgerRef.current = {
            ...ledgerRef.current,
            auditIssues: ledgerRef.current.auditIssues.map((it) =>
              it.id === input.updateAuditIssue!.id
                ? { ...it, status: input.updateAuditIssue!.status }
                : it,
            ),
          };
        }
        return {
          ledger: ledgerRef.current,
          workspaceStoreDir: "/Users/engineer/project/.dsh-cad",
          indexPath: "/Users/engineer/project/.dsh-cad/INDEX.md",
          bridgeRevision: 1,
        };
      },
      exportFromViewer: async () => ({
        kind: "pdf",
        mode: "all",
        color: "paper",
        outPath: PDF_ARTIFACT.filePath,
        pages: 3,
        rasterImages: 0,
        bytes: 214016,
        elapsedMs: 5,
        asset: {
          token: "proof_token_0123456789abcdef",
          route: null,
          mediaType: "application/pdf",
          fileName: "A-102-review.pdf",
          bytes: 214016,
        },
      }),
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
  }, [initialStage, snapshot]);

  if (layoutMode === "sidebar" || layoutMode === "empty") {
    return React.createElement(
      "div",
      { className: "proof-sidebar-bleed" },
      React.createElement(MiaotuSidebarPreview, {
        api,
        ...(layoutMode === "empty" ? {} : { artifact: activeArtifact }),
        locale: "zh",
      }),
    );
  }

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
      React.createElement(MiaotuToolView, {
        toolName: "cad_audit",
        phase: "start",
        locale: "zh",
      }),
      React.createElement(MiaotuResultCard, {
        meta: INSPECT_META,
        locale: "zh",
        onOpenDesktop: () => {},
      }),
      React.createElement(MiaotuResultCard, {
        meta: diffMeta,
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

const mountNode = document.getElementById("root");
if (mountNode) {
  createRoot(mountNode).render(React.createElement(ProofWorkspace));
}
