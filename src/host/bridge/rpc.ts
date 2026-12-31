import type {
  ActiveViewerState,
  DrawingSessionDescriptor,
  ExportFromViewerInput,
  ManageBinaryInput,
  MiaotuRpcApi,
  MutateLedgerInput,
  MutateLedgerResult,
  OpenDesktopInput,
  OpenDesktopResult,
  OpenDrawingSessionInput,
  PluginSettingsPatch,
  PluginSettingsState,
  PluginStateSnapshot,
  SyncViewerStateInput,
  ViewerExportResult,
  ViewerQueryInput,
  ViewerQueryResult,
} from "../../shared/types.ts";
import type { BinaryManager } from "../bootstrap/binary-manager.ts";
import type { DesktopAppManager } from "../bootstrap/desktop-app.ts";
import type { PluginSettingsStore } from "../bootstrap/settings.ts";
import type { CadDocumentKernel } from "../kernel/document-kernel.ts";
import type { DshCadWorkspaceStore } from "../workspace/dsh-cad-store.ts";
import type { ViewerOpsContext } from "./rpc-viewer-ops.ts";
import type { CadSessionCoordinator } from "./session-coordinator.ts";
import type { SessionCwdResolver } from "./session-cwd.ts";
import * as path from "node:path";
import { hasDiagnosticsWarning } from "../../shared/types.ts";
import {
  ManageBinaryInputSchema,
  OpenDesktopInputSchema,
  PluginSettingsPatchSchema,
} from "../../typert/contract.ts";
import {
  OpenDrawingSessionInputSchema,
  SyncViewerStateInputSchema,
  ViewerSessionQuerySchema,
} from "../../typert/schemas.ts";
import { resolveSafeDrawingPath } from "../kernel/document-kernel.ts";
import { BinaryAssetService } from "./binary-routes.ts";
import {
  executeExportFromViewer,
  executeMutateLedger,
} from "./rpc-ledger-export.ts";
import { executeViewerQuery, parseRpc } from "./rpc-viewer-ops.ts";
import { resolveDesktopTargetPath } from "./session-cwd.ts";

export interface CreateRpcOptions {
  pluginVersion: string;
  settingsStore: PluginSettingsStore;
  binaryManager: BinaryManager;
  desktopAppManager: DesktopAppManager;
  kernel: CadDocumentKernel;
  workspaceStore: DshCadWorkspaceStore;
  coordinator: CadSessionCoordinator;
  resolveSessionCwd?: SessionCwdResolver;
}

export interface MiaotuRpcController {
  readonly api: MiaotuRpcApi;
  readonly assets: BinaryAssetService;
  getSnapshot: () => PluginStateSnapshot;
  dispose: () => void;
}

export function createMiaotuRpc(
  options: CreateRpcOptions,
): MiaotuRpcController {
  const {
    pluginVersion,
    settingsStore,
    binaryManager,
    desktopAppManager,
    kernel,
    workspaceStore,
    coordinator,
  } = options;

  const assets = new BinaryAssetService(kernel);
  const rasterJobs = new Map<string, AbortController>();

  const getSnapshot = (): PluginStateSnapshot => ({
    pluginVersion,
    settings: settingsStore.get(),
    binary: binaryManager.getStatus(),
    desktopApp: desktopAppManager.detect(),
  });

  const syncBinaryConfig = (settings: PluginSettingsState) => {
    binaryManager.setCustomBinaryPath(settings.customBinaryPath);
    binaryManager.setReleaseBaseUrl(settings.releaseBaseUrl);
  };

  const resolveCwdForSession = async (
    sessionId?: string,
  ): Promise<string | undefined> => {
    if (!options.resolveSessionCwd) return undefined;
    return options.resolveSessionCwd(sessionId ? { sessionId } : undefined);
  };

  const opsCtx: ViewerOpsContext = {
    kernel,
    assets,
    settingsStore,
    workspaceStore,
    coordinator,
    rasterJobs,
    resolveCwdForSession,
  };

  const api: MiaotuRpcApi = {
    async getPluginState(): Promise<PluginStateSnapshot> {
      return getSnapshot();
    },

    async updatePluginSettings(
      rawPatch: PluginSettingsPatch,
    ): Promise<PluginStateSnapshot> {
      const patch = parseRpc(PluginSettingsPatchSchema, rawPatch);
      const next = await settingsStore.update(patch);
      syncBinaryConfig(next);
      if (
        patch.customBinaryPath !== undefined ||
        patch.releaseBaseUrl !== undefined
      ) {
        binaryManager.syncExistingBinary();
      }
      return getSnapshot();
    },

    async manageBinary(
      rawInput: ManageBinaryInput,
    ): Promise<PluginStateSnapshot> {
      const input = parseRpc(ManageBinaryInputSchema, rawInput);
      syncBinaryConfig(settingsStore.get());
      if (input.action === "check") {
        binaryManager.syncExistingBinary();
      } else if (input.action === "download") {
        await binaryManager.ensureBinary();
      }
      return getSnapshot();
    },

    async syncSessionViewer(
      rawInput: SyncViewerStateInput,
    ): Promise<ActiveViewerState> {
      const input = parseRpc(SyncViewerStateInputSchema, rawInput);
      return coordinator.sync(input);
    },

    async getSessionViewer(rawQuery?: {
      sessionId?: string;
    }): Promise<ActiveViewerState | null> {
      const query = parseRpc(ViewerSessionQuerySchema, rawQuery);
      return coordinator.get(query?.sessionId);
    },

    async openDrawingSession(
      rawInput: OpenDrawingSessionInput,
    ): Promise<DrawingSessionDescriptor> {
      const start = performance.now();
      const input = parseRpc(OpenDrawingSessionInputSchema, rawInput);
      const sessionCwd = await resolveCwdForSession(input.sessionId);
      const filePath = resolveSafeDrawingPath(
        resolveDesktopTargetPath(input.path, sessionCwd),
      );
      const opened = await kernel.openDocument(filePath, {
        layout: input.layout,
        priority: "foreground",
      });
      const ledger = workspaceStore.peekLedger(filePath, sessionCwd);
      const originalBackup = workspaceStore.findOriginalBackup(
        filePath,
        sessionCwd,
      );
      const hiddenLayers =
        input.hideLayers ?? ledger.layerOverrides?.hidden ?? [];
      const dimmedLayers =
        input.dimLayers ?? ledger.layerOverrides?.dimmed ?? [];
      const theme = input.theme ?? settingsStore.get().defaultRenderTheme;
      const vector = input.preferRaster
        ? { supported: false as const, reason: "cli" as const }
        : await assets.openVector({ path: filePath, layout: input.layout });

      let highlightBounds = null;
      if (input.highlightHandle) {
        try {
          const q = await kernel.query(filePath, {
            layout: input.layout,
            handles: [input.highlightHandle],
            limit: 1,
          });
          highlightBounds = q.entities[0]?.bounds ?? null;
        } catch {
          highlightBounds = null;
        }
      }

      const selectedSheet =
        input.sheet !== undefined
          ? opened.sheets.sheets.find((s) => s.index === input.sheet)
          : undefined;
      let viewportBounds = selectedSheet?.bounds ?? opened.inspect.bounds;
      let raster = null;

      if (!vector.supported || input.preferRaster) {
        const rendered = await kernel.render(filePath, {
          layout: input.layout,
          theme,
          width: input.width ?? 1920,
          height: input.height ?? 1200,
          sheet: input.sheet,
          bbox: input.bbox,
          handle: input.highlightHandle,
          hideLayers: hiddenLayers,
          dimLayers: dimmedLayers,
          binaryPng: true,
        });
        viewportBounds = rendered.data.viewport_bounds;
        if (rendered.png) {
          raster = assets.registerMemoryAsset({
            bytes: rendered.png,
            mediaType: "image/png",
            fileName: `${path.basename(filePath)}.png`,
            width: rendered.data.width,
            height: rendered.data.height,
          });
        }
      } else if (input.bbox) {
        viewportBounds = {
          min_x: input.bbox[0],
          min_y: input.bbox[1],
          max_x: input.bbox[2],
          max_y: input.bbox[3],
        };
      }

      const daemon = await kernel.acquire();
      const diag = opened.inspect.diagnostics;
      const warning = hasDiagnosticsWarning(diag)
        ? {
            missingXrefs: diag.missing_xrefs,
            missingFontCount: diag.missing_font_count,
            truncated:
              diag.truncated ||
              diag.entity_limit_hit ||
              diag.segment_budget_hit ||
              diag.triangle_budget_hit,
          }
        : undefined;

      const sessionState = coordinator.get(input.sessionId);

      return {
        filePath,
        title: path.basename(filePath),
        format: opened.inspect.format,
        units: opened.inspect.units,
        activeLayout: opened.inspect.active_layout,
        layouts: opened.inspect.layouts,
        bounds: opened.inspect.bounds,
        viewportBounds,
        entityCount: opened.inspect.entity_count,
        layerCount: opened.inspect.layer_count,
        sheets: opened.sheets.sheets.map((s) => ({
          index: s.index,
          title: s.title,
          bounds: s.bounds,
          width: s.width,
          height: s.height,
          entityCount: s.entity_count,
        })),
        layers: opened.layers.layers.map((l) => ({
          name: l.name,
          visible: l.visible,
          entityCount: l.entity_count,
          colorRgb: l.color_rgb,
        })),
        ...(warning ? { warning } : {}),
        docRevision: opened.doc_rev ?? 1,
        snapSupported: Boolean(daemon),
        theme,
        activeSheet: input.sheet ?? null,
        hiddenLayers,
        dimmedLayers,
        ...(input.highlightHandle
          ? { highlightHandle: input.highlightHandle, highlightBounds }
          : {}),
        ...(sessionState?.filePath === filePath && sessionState.highlights
          ? { highlights: sessionState.highlights }
          : {}),
        hasOriginalBackup: Boolean(originalBackup),
        originalBackupPath: originalBackup?.backupAbsPath ?? null,
        ledger,
        vector,
        raster,
        elapsedMs: Number((performance.now() - start).toFixed(2)),
        updatedAt: new Date().toISOString(),
      };
    },

    viewerQuery: (rawInput: ViewerQueryInput): Promise<ViewerQueryResult> =>
      executeViewerQuery(opsCtx, rawInput),

    mutateLedger: (rawInput: MutateLedgerInput): Promise<MutateLedgerResult> =>
      executeMutateLedger(opsCtx, rawInput),

    exportFromViewer: (
      rawInput: ExportFromViewerInput,
    ): Promise<ViewerExportResult> => executeExportFromViewer(opsCtx, rawInput),

    async openDesktopCompanion(
      rawInput: OpenDesktopInput,
    ): Promise<OpenDesktopResult> {
      const input = parseRpc(OpenDesktopInputSchema, rawInput);
      return desktopAppManager.open(input);
    },
  };

  return {
    api,
    assets,
    getSnapshot,
    dispose() {
      for (const controller of rasterJobs.values()) controller.abort();
      rasterJobs.clear();
      assets.dispose();
    },
  };
}
