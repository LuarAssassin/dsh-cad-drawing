import type { FetchLike } from "./host/binary-manager.ts";
import type { DesktopAppManagerOptions } from "./host/desktop-app.ts";
import type { SessionCwdResolver } from "./host/session-cwd.ts";
import type {
  DshPluginContext,
  DshToolDefinition,
  DshWorkingDirectoryService,
  MiaotuRpcApi,
  PluginSettingsState,
  PluginStateSnapshot,
} from "./shared/types.ts";
import { BinaryManager, resolveDshHome } from "./host/binary-manager.ts";
import { CliRunner } from "./host/cli-runner.ts";
import { DesktopAppManager } from "./host/desktop-app.ts";
import {
  CAD_PROMPT_CONTEXT_NAME,
  CAD_PROMPT_SECTION_NAME,
  CAD_SYSTEM_PROMPT_TEXT,
  formatActiveViewerContext,
  registerCadSystemPrompt,
} from "./host/prompt-context.ts";
import { createMiaotuRpc } from "./host/rpc.ts";
import {
  createSessionCwdResolver,
  expandHomePath,
  resolveDesktopTargetPath,
  resolvePathWithCwd,
} from "./host/session-cwd.ts";
import { PluginSettingsStore } from "./host/settings.ts";
import {
  createMiaotuSkillProvider,
  loadBuiltinSkillMarkdown,
  registerMiaotuSkill,
  SKILL_DESCRIPTION,
} from "./host/skill.ts";
import {
  CAD_ENTRY_TOOL_NAMES,
  CAD_SPECIALIST_TOOL_NAMES,
  CAD_TOOL_NAMES,
  createMiaotuTools,
  registerMiaotuTools,
} from "./host/tools/index.ts";
import { mountVectorRoute } from "./host/vector-service.ts";
import { ViewerStateTracker } from "./host/viewer-state.ts";
import {
  DEFAULT_CLI_VERSION,
  PLUGIN_ID,
  PLUGIN_VERSION,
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
export * from "./shared/file-resource.ts";
export * from "./shared/schema-whitelist.ts";
export * from "./shared/types.ts";
export {
  BinaryManager,
  CAD_ENTRY_TOOL_NAMES,
  CAD_PROMPT_CONTEXT_NAME,
  CAD_PROMPT_SECTION_NAME,
  CAD_SPECIALIST_TOOL_NAMES,
  CAD_SYSTEM_PROMPT_TEXT,
  CAD_TOOL_NAMES,
  CliRunner,
  createMiaotuSkillProvider,
  createMiaotuTools,
  createSessionCwdResolver,
  DesktopAppManager,
  expandHomePath,
  formatActiveViewerContext,
  loadBuiltinSkillMarkdown,
  PluginSettingsStore,
  registerCadSystemPrompt,
  registerMiaotuSkill,
  registerMiaotuTools,
  resolveDesktopTargetPath,
  resolveDshHome,
  resolvePathWithCwd,
  type SessionCwdResolver,
  SKILL_DESCRIPTION,
  TYPERT,
  TYPERT_INVOCATIONS,
  TYPERT_REMOTE,
  ViewerStateTracker,
};

export const name = PLUGIN_ID;
export const inject = ["dshHomePath"] as const;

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
  abandonedReplyMs?: number;
  maxOutputBytes?: number;
  autoInit?: boolean;
}

export interface MiaotuPluginController {
  readonly rpc: MiaotuRpcApi;
  readonly binaryManager: BinaryManager;
  readonly cliRunner: CliRunner;
  readonly desktopAppManager: DesktopAppManager;
  readonly settingsStore: PluginSettingsStore;
  readonly viewerState: ViewerStateTracker;
  readonly tools: readonly DshToolDefinition[];
  init: () => Promise<PluginStateSnapshot>;
  dispose: () => Promise<void>;
}

function resolveHostDshHome(ctx: DshPluginContext): string | undefined {
  const hostHome = readCtxService(ctx, "dshHomePath");
  if (typeof hostHome === "function") {
    try {
      const value = hostHome();
      return typeof value === "string" ? value : undefined;
    } catch {
      return undefined;
    }
  }
  return typeof hostHome === "string" ? hostHome : undefined;
}

function pushInjectDisposer(
  disposers: Array<() => void>,
  handle: (() => void) | { dispose?: () => void } | void,
): void {
  if (typeof handle === "function") {
    disposers.push(handle);
    return;
  }
  if (handle && typeof handle.dispose === "function") {
    disposers.push(() => {
      handle.dispose?.();
    });
  }
}

function attachOptionalService(
  ctx: DshPluginContext,
  serviceName:
    | "tools"
    | "skills"
    | "connection"
    | "systemPrompt"
    | "workingDirectory",
  disposers: Array<() => void>,
  bind: (targetCtx: DshPluginContext) => () => void,
): void {
  if (typeof ctx.inject === "function") {
    const handle = ctx.inject([serviceName], (subCtx) => {
      const off = bind(subCtx);
      if (typeof subCtx.effect === "function") {
        subCtx.effect(() => off);
        return;
      }
      return off;
    });
    pushInjectDisposer(disposers, handle);
    return;
  }
  disposers.push(bind(ctx));
}

export function createMiaotuPlugin(
  ctx: DshPluginContext,
  options: MiaotuPluginOptions = {},
): MiaotuPluginController {
  const dshHome = resolveDshHome(
    options.dshHome ?? resolveHostDshHome(ctx),
    options.env,
  );
  const pluginVersion = options.pluginVersion ?? PLUGIN_VERSION;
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
    abandonedReplyMs: options.abandonedReplyMs,
    maxOutputBytes: options.maxOutputBytes,
    env: options.env,
  });

  const viewerState = new ViewerStateTracker();
  let injectedWorkingDir: DshWorkingDirectoryService | undefined;

  const rpcController = createMiaotuRpc({
    dshHome,
    cliRunner,
    pluginVersion,
    settingsStore,
    binaryManager,
    desktopAppManager,
    viewerState,
  });

  const resolveSessionCwd = createSessionCwdResolver(
    ctx,
    () => injectedWorkingDir,
  );

  const tools = createMiaotuTools({
    ctx,
    dshHome,
    pool: rpcController.pool,
    viewerState,
    cliRunner,
    desktopAppManager,
    getSettings: () => settingsStore.get(),
    resolveSessionCwd,
    onPreviewArtifact: (artifact, sessionId) => {
      rpcController.recordPreview(artifact, sessionId);
    },
  });

  const disposers: Array<() => void> = [
    rpcController.dispose,
    () => viewerState.clear(),
  ];

  attachOptionalService(ctx, "workingDirectory", disposers, (targetCtx) => {
    injectedWorkingDir = readCtxService(targetCtx, "workingDirectory");
    return () => {
      injectedWorkingDir = undefined;
    };
  });
  attachOptionalService(ctx, "tools", disposers, (targetCtx) =>
    registerMiaotuTools(targetCtx, tools),
  );
  attachOptionalService(ctx, "skills", disposers, (targetCtx) =>
    registerMiaotuSkill(targetCtx),
  );
  attachOptionalService(ctx, "systemPrompt", disposers, (targetCtx) =>
    registerCadSystemPrompt(targetCtx, viewerState),
  );
  attachOptionalService(ctx, "connection", disposers, (targetCtx) =>
    mountVectorRoute(targetCtx, rpcController.vector),
  );

  const serviceWithTypert = Object.assign(rpcController.api, {
    typertRemote: Object.freeze({
      service: rpcController.api,
      serviceKey: TYPERT_NAMESPACE,
      namespace: TYPERT_NAMESPACE,
    }),
  });

  if (typeof ctx.provide === "function") {
    const offProvide = ctx.provide(TYPERT_NAMESPACE, serviceWithTypert);
    if (typeof offProvide === "function") {
      disposers.push(offProvide);
    }
  } else {
    try {
      ctx.miaotu = serviceWithTypert;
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
  const loaderSvc = readCtxService(ctx, "loader");
  if (
    !loaderSvc &&
    typeof typertSvc?.register === "function" &&
    !typertSvc.has?.(PLUGIN_ID) &&
    !typertSvc.listPackages?.({ package: PLUGIN_ID, face: "host" })?.length
  ) {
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
    ctx.on("dispose", () => dispose());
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
    viewerState,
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
