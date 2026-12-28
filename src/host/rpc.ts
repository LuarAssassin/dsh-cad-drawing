import type {
  MiaotuRpcApi,
  OpenDesktopResult,
  PluginSettingsState,
  PluginStateSnapshot,
  PreviewArtifact,
} from "../shared/types.ts";
import type { BinaryManager } from "./binary-manager.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { DesktopAppManager } from "./desktop-app.ts";
import type { PluginSettingsStore } from "./settings.ts";
import { hydratePreview, renderPreview } from "./preview-loader.ts";

export interface CreateRpcOptions {
  dshHome: string;
  cliRunner: CliRunner;
  pluginVersion: string;
  settingsStore: PluginSettingsStore;
  binaryManager: BinaryManager;
  desktopAppManager: DesktopAppManager;
}

export interface MiaotuRpcController {
  readonly api: MiaotuRpcApi;
  getSnapshot: () => PluginStateSnapshot;
  recordPreview: (artifact: PreviewArtifact) => void;
}

export function createMiaotuRpc(
  options: CreateRpcOptions,
): MiaotuRpcController {
  const { pluginVersion, settingsStore, binaryManager, desktopAppManager } =
    options;
  let lastPreview: PreviewArtifact | null = null;

  let revision = 0;
  const recordPreview = (artifact: PreviewArtifact | null) => {
    revision += 1;
    lastPreview = hydratePreview(artifact);
    return lastPreview;
  };

  const getSnapshot = (): PluginStateSnapshot => ({
    pluginVersion,
    settings: settingsStore.get(),
    binary: binaryManager.getStatus(),
    desktopApp: desktopAppManager.detect(),
    lastPreview,
  });

  const syncBinaryConfig = (settings: PluginSettingsState) => {
    binaryManager.setCustomBinaryPath(settings.customBinaryPath);
    binaryManager.setReleaseBaseUrl(settings.releaseBaseUrl);
  };

  const api: MiaotuRpcApi = {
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

    async previewDrawing(input) {
      const request = ++revision;
      const artifact = await renderPreview(
        input,
        options.cliRunner,
        options.dshHome,
        settingsStore.get().defaultRenderTheme,
      );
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
    },

    async getLastPreview(): Promise<PreviewArtifact | null> {
      lastPreview = hydratePreview(lastPreview);
      return lastPreview;
    },

    async setLastPreview(
      artifact: PreviewArtifact | null,
    ): Promise<PreviewArtifact | null> {
      return recordPreview(artifact);
    },
  };

  return {
    api,
    getSnapshot,
    recordPreview,
  };
}
