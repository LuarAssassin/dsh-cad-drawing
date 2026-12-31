import type {
  ActiveViewerState,
  MiaotuRpcApi,
  OpenDesktopResult,
  PluginSettingsState,
  PluginStateSnapshot,
  PreviewArtifact,
  SyncViewerStateInput,
} from "../shared/types.ts";
import type { BinaryManager } from "./binary-manager.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { DesktopAppManager } from "./desktop-app.ts";
import type { PluginSettingsStore } from "./settings.ts";
import type { ViewerStateTracker } from "./viewer-state.ts";
import { PreviewDrawingInputSchema } from "../typert/contract.ts";
import {
  SyncViewerStateInputSchema,
  ViewerSessionQuerySchema,
} from "../typert/schemas.ts";
import {
  drawingPath,
  hydratePreview,
  renderPreview,
} from "./preview-loader.ts";
import { RenderSessionPool } from "./render-session.ts";
import { parseToolInput } from "./tools/schemas-read.ts";
import { VectorService } from "./vector-service.ts";
import { viewerActions } from "./viewer-actions.ts";

export interface CreateRpcOptions {
  dshHome: string;
  cliRunner: CliRunner;
  pluginVersion: string;
  settingsStore: PluginSettingsStore;
  binaryManager: BinaryManager;
  desktopAppManager: DesktopAppManager;
  viewerState: ViewerStateTracker;
}

export interface MiaotuRpcController {
  readonly api: MiaotuRpcApi;
  readonly vector: VectorService;
  readonly pool: RenderSessionPool;
  dispose: () => void;
  getSnapshot: () => PluginStateSnapshot;
  recordPreview: (
    artifact: PreviewArtifact | null,
    sessionId?: string,
  ) => PreviewArtifact | null;
}

export function createMiaotuRpc(
  options: CreateRpcOptions,
): MiaotuRpcController {
  const {
    pluginVersion,
    settingsStore,
    binaryManager,
    desktopAppManager,
    viewerState,
  } = options;
  let lastPreview: PreviewArtifact | null = null;
  const previewBySession = new Map<string, PreviewArtifact>();

  const jobs = new Map<string, AbortController>();
  const pool = new RenderSessionPool(options.cliRunner);
  const vector = new VectorService(options.cliRunner, pool);
  let revision = 0;
  const recordPreview = (
    artifact: PreviewArtifact | null,
    sessionId?: string,
  ) => {
    revision += 1;
    const cleanSid = sessionId?.trim() || undefined;
    const hydrated = hydratePreview(artifact);
    lastPreview = hydrated;
    if (cleanSid) {
      if (hydrated) previewBySession.set(cleanSid, hydrated);
      else previewBySession.delete(cleanSid);
    }
    viewerState.recordFromArtifact(hydrated, cleanSid);
    return hydrated;
  };

  const getSnapshot = (): PluginStateSnapshot => ({
    pluginVersion,
    settings: settingsStore.get(),
    binary: binaryManager.getStatus(),
    desktopApp: desktopAppManager.detect(),
    lastPreview,
    activeViewer: viewerState.get(),
  });

  const syncBinaryConfig = (settings: PluginSettingsState) => {
    binaryManager.setCustomBinaryPath(settings.customBinaryPath);
    binaryManager.setReleaseBaseUrl(settings.releaseBaseUrl);
  };

  const api: MiaotuRpcApi = {
    ...viewerActions(
      options.cliRunner,
      pool,
      options.dshHome,
      () => settingsStore.get().defaultPdfColor,
    ),
    openVector: (input) => vector.openVector(input),
    readVectorTiles: (input) => vector.readVectorTiles(input),
    closeVector: (input) => vector.closeVector(input),
    async getState(): Promise<PluginStateSnapshot> {
      return getSnapshot();
    },

    async updateSettings(
      patch: Partial<PluginSettingsState>,
    ): Promise<PluginStateSnapshot> {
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

    async addFontDir(dir: string): Promise<PluginStateSnapshot> {
      await settingsStore.addFontDir(dir);
      return getSnapshot();
    },

    async removeFontDir(dir: string): Promise<PluginStateSnapshot> {
      await settingsStore.removeFontDir(dir);
      return getSnapshot();
    },

    async checkBinary(): Promise<PluginStateSnapshot> {
      syncBinaryConfig(settingsStore.get());
      binaryManager.syncExistingBinary();
      return getSnapshot();
    },

    async downloadBinary(): Promise<PluginStateSnapshot> {
      syncBinaryConfig(settingsStore.get());
      await binaryManager.ensureBinary();
      return getSnapshot();
    },

    async detectDesktopApp(): Promise<PluginStateSnapshot> {
      return getSnapshot();
    },

    async openInDesktop(input: {
      path: string;
      layout?: string;
      sheet?: number;
      handle?: string;
    }): Promise<OpenDesktopResult> {
      return desktopAppManager.open(input);
    },

    async previewDrawing(raw) {
      const input = parseToolInput(PreviewDrawingInputSchema, raw);
      const file = drawingPath(input.path);
      const key = input.requestKey ?? file;
      const controller = new AbortController();
      jobs.get(key)?.abort();
      jobs.set(key, controller);
      const request = input.viewportOnly ? undefined : ++revision;
      try {
        const artifact = await renderPreview(
          input,
          options.cliRunner,
          options.dshHome,
          settingsStore.get().defaultRenderTheme,
          controller.signal,
          pool,
        );
        controller.signal.throwIfAborted();
        if (request === revision) {
          const previous = lastPreview;
          if (
            input.includeMetadata === false &&
            previous?.kind === "render" &&
            previous.sourceDrawing === artifact.sourceDrawing &&
            previous.layout === artifact.layout
          ) {
            recordPreview({
              ...artifact,
              layers: previous.layers,
              layerCount: previous.layerCount,
              sheets: previous.sheets,
              units: previous.units,
            });
          } else {
            recordPreview(artifact);
          }
        }
        return artifact;
      } finally {
        if (jobs.get(key) === controller) jobs.delete(key);
      }
    },

    async getLastPreview(raw?: {
      sessionId?: string;
    }): Promise<PreviewArtifact | null> {
      const query = parseToolInput(ViewerSessionQuerySchema, raw);
      const sid = query?.sessionId?.trim();
      if (sid) {
        const sessionHit = previewBySession.get(sid);
        if (sessionHit) {
          const hydrated = hydratePreview(sessionHit);
          if (hydrated) previewBySession.set(sid, hydrated);
          return hydrated;
        }
        const state = viewerState.get(sid);
        if (!state?.open || !state.filePath) return null;
        lastPreview = hydratePreview(lastPreview);
        return lastPreview &&
          (lastPreview.sourceDrawing ?? lastPreview.filePath) === state.filePath
          ? lastPreview
          : null;
      }
      lastPreview = hydratePreview(lastPreview);
      return lastPreview;
    },

    async setLastPreview(
      artifact: PreviewArtifact | null,
      raw?: { sessionId?: string },
    ): Promise<PreviewArtifact | null> {
      const query = parseToolInput(ViewerSessionQuerySchema, raw);
      return recordPreview(artifact, query?.sessionId);
    },

    async getViewerState(raw?: {
      sessionId?: string;
    }): Promise<ActiveViewerState | null> {
      const query = parseToolInput(ViewerSessionQuerySchema, raw);
      return viewerState.get(query?.sessionId);
    },

    async syncViewerState(
      raw: SyncViewerStateInput,
    ): Promise<ActiveViewerState | null> {
      const input = parseToolInput(SyncViewerStateInputSchema, raw);
      return viewerState.sync(input);
    },
  };

  return {
    api,
    vector,
    pool,
    getSnapshot,
    recordPreview,
    dispose() {
      for (const controller of jobs.values()) controller.abort();
      jobs.clear();
      previewBySession.clear();
      vector.dispose();
      pool.dispose();
    },
  };
}
