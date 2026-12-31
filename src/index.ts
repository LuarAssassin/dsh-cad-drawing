import type { FetchLike } from "./host/bootstrap/binary-manager.ts";
import type { DesktopAppManagerOptions } from "./host/bootstrap/desktop-app.ts";
import type { SessionCwdResolver } from "./host/bridge/session-cwd.ts";
import type {
  DshPluginContext,
  DshToolDefinition,
  DshWorkingDirectoryService,
  MiaotuRpcApi,
  PluginSettingsState,
  PluginStateSnapshot,
} from "./shared/types.ts";
import {
  BinaryManager,
  resolveDshHome,
} from "./host/bootstrap/binary-manager.ts";
import { DesktopAppManager } from "./host/bootstrap/desktop-app.ts";
import { PluginSettingsStore } from "./host/bootstrap/settings.ts";
import {
  BinaryAssetService,
  mountBinaryRoutes,
} from "./host/bridge/binary-routes.ts";
import {
  CAD_PROMPT_CONTEXT_NAME,
  CAD_PROMPT_SECTION_NAME,
  CAD_SYSTEM_PROMPT_TEXT,
  formatActiveViewerContext,
  registerCadSystemPrompt,
} from "./host/bridge/prompt-context.ts";
import { createMiaotuRpc } from "./host/bridge/rpc.ts";
import { CadSessionCoordinator } from "./host/bridge/session-coordinator.ts";
import {
  assertLocalExecutionHost,
  createSessionCwdResolver,
  expandHomePath,
  resolveDesktopTargetPath,
  resolvePathWithCwd,
} from "./host/bridge/session-cwd.ts";
import {
  createMiaotuSkillProvider,
  loadBuiltinSkillMarkdown,
  registerMiaotuSkill,
  SKILL_DESCRIPTION,
} from "./host/bridge/skill.ts";
import { CliRunner } from "./host/kernel/cli-runner.ts";
import { CadDocumentKernel } from "./host/kernel/document-kernel.ts";
import {
  CAD_ENTRY_TOOL_NAMES,
  CAD_SPECIALIST_TOOL_NAMES,
  CAD_TOOL_NAMES,
  createMiaotuTools,
  enforceLosslessToolBoundary,
  registerMiaotuTools,
} from "./host/tools/index.ts";
import { DshCadWorkspaceStore } from "./host/workspace/dsh-cad-store.ts";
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
  assertLocalExecutionHost,
  BinaryAssetService,
  BinaryManager,
  CAD_ENTRY_TOOL_NAMES,
  CAD_PROMPT_CONTEXT_NAME,
  CAD_PROMPT_SECTION_NAME,
  CAD_SPECIALIST_TOOL_NAMES,
  CAD_SYSTEM_PROMPT_TEXT,
  CAD_TOOL_NAMES,
  CadDocumentKernel,
  CadSessionCoordinator,
  CliRunner,
  createMiaotuSkillProvider,
  createMiaotuTools,
  createSessionCwdResolver,
  DesktopAppManager,
  DshCadWorkspaceStore,
  enforceLosslessToolBoundary,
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
  readonly kernel: CadDocumentKernel;
  readonly workspaceStore: DshCadWorkspaceStore;
  readonly coordinator: CadSessionCoordinator;
  readonly assets: BinaryAssetService;
  readonly desktopAppManager: DesktopAppManager;
  readonly settingsStore: PluginSettingsStore;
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

  let pendingInit: Promise<PluginStateSnapshot> | undefined;

  const cliRunner = new CliRunner({
    resolveBinary: async (signal) => {
      if (pendingInit) {
        await pendingInit.catch(() => undefined);
      }
      return binaryManager.ensureBinary(signal);
    },
    getFontDirs: () => settingsStore.get().fontDirs,
    killGraceMs: options.killGraceMs,
    abandonedReplyMs: options.abandonedReplyMs,
    maxOutputBytes: options.maxOutputBytes,
    env: options.env,
  });

  const kernel = new CadDocumentKernel(cliRunner);
  const workspaceStore = new DshCadWorkspaceStore({ dshHome, pluginVersion });
  const coordinator = new CadSessionCoordinator();
  let injectedWorkingDir: DshWorkingDirectoryService | undefined;

  const resolveSessionCwd = createSessionCwdResolver(
    ctx,
    () => injectedWorkingDir,
  );

  const rpcController = createMiaotuRpc({
    pluginVersion,
    settingsStore,
    binaryManager,
    desktopAppManager,
    kernel,
    workspaceStore,
    coordinator,
    resolveSessionCwd,
  });

  const tools = createMiaotuTools({
    ctx,
    dshHome,
    kernel,
    workspaceStore,
    coordinator,
    assets: rpcController.assets,
    desktopAppManager,
    getSettings: () => settingsStore.get(),
    resolveSessionCwd,
  });

  const disposers: Array<() => void> = [
    () => kernel.dispose(),
    rpcController.dispose,
    () => coordinator.clear(),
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
    registerCadSystemPrompt(targetCtx, coordinator),
  );
  attachOptionalService(ctx, "connection", disposers, (targetCtx) =>
    mountBinaryRoutes(targetCtx, rpcController.assets),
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
    const run = async (): Promise<PluginStateSnapshot> => {
      const loaded = await settingsStore.load();
      binaryManager.setCustomBinaryPath(loaded.customBinaryPath);
      binaryManager.setReleaseBaseUrl(loaded.releaseBaseUrl);
      binaryManager.syncExistingBinary();
      return rpcController.getSnapshot();
    };
    const task = run();
    pendingInit = task;
    try {
      return await task;
    } finally {
      if (pendingInit === task) {
        pendingInit = undefined;
      }
    }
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
    kernel,
    workspaceStore,
    coordinator,
    assets: rpcController.assets,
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
