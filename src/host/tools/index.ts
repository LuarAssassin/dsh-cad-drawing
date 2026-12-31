import type {
  DshPluginContext,
  DshToolDefinition,
  PluginSettingsState,
} from "../../shared/types.ts";
import type { DesktopAppManager } from "../bootstrap/desktop-app.ts";
import type { SessionCwdResolver } from "../bridge/session-cwd.ts";
import type { CliRunner } from "../kernel/cli-runner.ts";
import type { CadToolDeps } from "./shared.ts";
import {
  CAD_ENTRY_TOOL_NAMES,
  CAD_SPECIALIST_TOOL_NAMES,
  CAD_TOOL_NAMES,
  DEFAULT_PLUGIN_SETTINGS,
  readCtxService,
} from "../../shared/types.ts";
import { BinaryAssetService } from "../bridge/binary-routes.ts";
import { CadSessionCoordinator } from "../bridge/session-coordinator.ts";
import { createSessionCwdResolver } from "../bridge/session-cwd.ts";
import { CadDocumentKernel } from "../kernel/document-kernel.ts";
import { DshCadWorkspaceStore } from "../workspace/dsh-cad-store.ts";
import { createCadAnnotateTool } from "./annotate.ts";
import { createCadAuditTool } from "./audit.ts";
import { createCadExportTool } from "./export.ts";
import { createCadInspectTool } from "./inspect.ts";
import { createCadQueryTool } from "./query.ts";
import { enforceLosslessToolBoundary } from "./shared.ts";
import { createCadViewerTool } from "./viewer.ts";

export {
  CAD_ENTRY_TOOL_NAMES,
  CAD_SPECIALIST_TOOL_NAMES,
  CAD_TOOL_NAMES,
  enforceLosslessToolBoundary,
};

export interface CreateMiaotuToolsOptions {
  ctx?: DshPluginContext;
  dshHome: string;
  kernel?: CadDocumentKernel;
  cliRunner?: CliRunner;
  workspaceStore?: DshCadWorkspaceStore;
  coordinator?: CadSessionCoordinator;
  assets?: BinaryAssetService;
  desktopAppManager: DesktopAppManager;
  getSettings?: () => PluginSettingsState;
  resolveSessionCwd?: SessionCwdResolver;
}

export function createMiaotuTools(
  options: CreateMiaotuToolsOptions,
): readonly DshToolDefinition[] {
  const kernel =
    options.kernel ??
    (() => {
      if (!options.cliRunner) {
        throw new Error(
          "createMiaotuTools requires either `kernel` or `cliRunner`.",
        );
      }
      return new CadDocumentKernel(options.cliRunner);
    })();
  const workspaceStore =
    options.workspaceStore ??
    new DshCadWorkspaceStore({ dshHome: options.dshHome });
  const coordinator = options.coordinator ?? new CadSessionCoordinator();
  const assets = options.assets ?? new BinaryAssetService(kernel);
  const deps: CadToolDeps = {
    ctx: options.ctx,
    kernel,
    workspaceStore,
    coordinator,
    assets,
    desktopAppManager: options.desktopAppManager,
    getSettings: options.getSettings ?? (() => DEFAULT_PLUGIN_SETTINGS),
    resolveSessionCwd:
      options.resolveSessionCwd ?? createSessionCwdResolver(options.ctx),
  };

  return Object.freeze([
    createCadViewerTool(deps),
    createCadInspectTool(deps),
    createCadQueryTool(deps),
    createCadAuditTool(deps),
    createCadAnnotateTool(deps),
    createCadExportTool(deps),
  ]);
}

export function registerMiaotuTools(
  ctx: DshPluginContext,
  tools: readonly DshToolDefinition[],
): () => void {
  const toolsSvc = readCtxService(ctx, "tools");
  if (typeof toolsSvc?.register !== "function") {
    return () => {};
  }
  const disposers: Array<() => void> = [];
  for (const tool of tools) {
    const off = toolsSvc.register(tool);
    if (typeof off === "function") {
      disposers.push(off);
    }
  }
  return () => {
    while (disposers.length > 0) {
      const fn = disposers.pop();
      try {
        fn?.();
      } catch {
        continue;
      }
    }
  };
}
