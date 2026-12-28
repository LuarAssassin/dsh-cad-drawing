import type { FetchLike } from "./host/binary-manager.ts";
import type { DesktopAppManagerOptions } from "./host/desktop-app.ts";
import type {
  DshPluginContext,
  DshToolDefinition,
  MiaotuRpcApi,
  PluginSettingsState,
  PluginStateSnapshot,
} from "./shared/types.ts";
import { BinaryManager, resolveDshHome } from "./host/binary-manager.ts";
import { CliRunner } from "./host/cli-runner.ts";
import { DesktopAppManager } from "./host/desktop-app.ts";
import { createMiaotuRpc } from "./host/rpc.ts";
import { PluginSettingsStore } from "./host/settings.ts";
import {
  createMiaotuSkillProvider,
  loadBuiltinSkillMarkdown,
  registerMiaotuSkill,
} from "./host/skill.ts";
import {
  createMiaotuTools,
  MIAOTU_TOOL_NAMES,
  registerMiaotuTools,
} from "./host/tools/index.ts";
import {
  DEFAULT_CLI_VERSION,
  PLUGIN_ID,
  readCtxService,
  TYPERT_NAMESPACE,
} from "./shared/types.ts";
import {
  TYPERT,
  TYPERT_INVOCATIONS,
  TYPERT_REMOTE,
} from "./typert/contract.ts";

export * from "./shared/cli-types.ts";
export * from "./shared/deep-link.ts";
export * from "./shared/schema-whitelist.ts";
export * from "./shared/types.ts";
export {
  BinaryManager,
  CliRunner,
  createMiaotuSkillProvider,
  createMiaotuTools,
  DesktopAppManager,
  loadBuiltinSkillMarkdown,
  MIAOTU_TOOL_NAMES,
  PluginSettingsStore,
  registerMiaotuSkill,
  registerMiaotuTools,
  resolveDshHome,
  TYPERT,
  TYPERT_INVOCATIONS,
  TYPERT_REMOTE,
};

export const name = PLUGIN_ID;
export const inject = {
  optional: [
    "dshHomePath",
    "tools",
    "skills",
    "settings",
    "jobs",
    "typert",
    "logger",
  ],
} as const;

export interface MiaotuPluginOptions {
  dshHome?: string;
  pluginVersion?: string;
  cliVersion?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
  initialConfig?: Partial<PluginSettingsState>;
  desktopOptions?: DesktopAppManagerOptions;
  killGraceMs?: number;
  maxOutputBytes?: number;
  autoInit?: boolean;
}

export interface MiaotuPluginController {
  readonly rpc: MiaotuRpcApi;
  readonly binaryManager: BinaryManager;
  readonly cliRunner: CliRunner;
  readonly desktopAppManager: DesktopAppManager;
  readonly settingsStore: PluginSettingsStore;
  readonly tools: readonly DshToolDefinition[];
  init: () => Promise<PluginStateSnapshot>;
  dispose: () => Promise<void>;
}

export function createMiaotuPlugin(
  ctx: DshPluginContext,
  options: MiaotuPluginOptions = {},
): MiaotuPluginController {
  const hostHome = readCtxService(ctx, "dshHomePath");
  const dshHome = resolveDshHome(
    options.dshHome ?? (typeof hostHome === "string" ? hostHome : undefined),
    options.env,
  );
  const pluginVersion = options.pluginVersion ?? DEFAULT_CLI_VERSION;
  const settingsStore = new PluginSettingsStore(
    dshHome,
    ctx,
    options.initialConfig,
  );
  const initialSettings = settingsStore.get();

  const binaryManager = new BinaryManager({
    dshHome,
    customBinaryPath: initialSettings.customBinaryPath,
    releaseBaseUrl: initialSettings.releaseBaseUrl,
    version: options.cliVersion ?? DEFAULT_CLI_VERSION,
    platform: options.platform,
    arch: options.arch,
    env: options.env,
    fetchImpl: options.fetchImpl,
  });

  const desktopAppManager = new DesktopAppManager({
    platform: options.platform,
    env: options.env,
    ...options.desktopOptions,
  });

  const cliRunner = new CliRunner({
    resolveBinary: (signal) => binaryManager.ensureBinary(signal),
    getFontDirs: () => settingsStore.get().fontDirs,
    killGraceMs: options.killGraceMs,
    maxOutputBytes: options.maxOutputBytes,
    env: options.env,
  });

  const rpcController = createMiaotuRpc({
    pluginVersion,
    settingsStore,
    binaryManager,
    desktopAppManager,
  });

  const tools = createMiaotuTools({
    ctx,
    cliRunner,
    desktopAppManager,
    getSettings: () => settingsStore.get(),
    onPreviewArtifact: (artifact) => rpcController.recordPreview(artifact),
  });

  const disposers: Array<() => void> = [];

  const registerIfPresent = () => {
    const offTools = registerMiaotuTools(ctx, tools);
    disposers.push(offTools);
    const offSkill = registerMiaotuSkill(ctx);
    disposers.push(offSkill);
  };
  registerIfPresent();

  if (typeof ctx.provide === "function") {
    const offProvide = ctx.provide(TYPERT_NAMESPACE, rpcController.api);
    if (typeof offProvide === "function") {
      disposers.push(offProvide);
    }
  } else {
    try {
      ctx.miaotu = rpcController.api;
      disposers.push(() => {
        delete ctx.miaotu;
      });
    } catch {
      readCtxService(ctx, "logger")?.debug?.(
        "Context is read-only for direct RPC attach.",
      );
    }
  }

  const typertSvc = readCtxService(ctx, "typert");
  if (typeof typertSvc?.register === "function") {
    const offTypert = typertSvc.register(TYPERT);
    if (typeof offTypert === "function") {
      disposers.push(offTypert);
    }
  }

  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    while (disposers.length > 0) {
      const fn = disposers.pop();
      try {
        fn?.();
      } catch {
        continue;
      }
    }
  };

  if (typeof ctx.effect === "function") {
    ctx.effect(() => () => dispose());
  } else if (typeof ctx.on === "function") {
    ctx.on("dispose", dispose);
  }

  const init = async (): Promise<PluginStateSnapshot> => {
    const loaded = await settingsStore.load();
    binaryManager.setCustomBinaryPath(loaded.customBinaryPath);
    binaryManager.setReleaseBaseUrl(loaded.releaseBaseUrl);
    binaryManager.syncExistingBinary();
    return rpcController.getSnapshot();
  };

  if (options.autoInit) {
    void init().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      readCtxService(ctx, "logger")?.warn?.(
        `[${PLUGIN_ID}] init warning: ${msg}`,
      );
    });
  }

  return {
    rpc: rpcController.api,
    binaryManager,
    cliRunner,
    desktopAppManager,
    settingsStore,
    tools,
    init,
    dispose,
  };
}

export function apply(
  ctx: DshPluginContext,
  config?: Partial<PluginSettingsState>,
): void {
  createMiaotuPlugin(ctx, {
    initialConfig: config,
    autoInit: true,
  });
}
