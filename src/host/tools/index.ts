import type {
  DshPluginContext,
  DshToolDefinition,
  DshToolExecuteContext,
  PluginSettingsState,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { DesktopAppManager } from "../desktop-app.ts";
import type { RenderSessionPool } from "../render-session.ts";
import type { SessionCwdResolver } from "../session-cwd.ts";
import type { ViewerStateTracker } from "../viewer-state.ts";
import * as os from "node:os";
import * as path from "node:path";
import { toLosslessJson } from "../../shared/lossless-json.ts";
import {
  CAD_ENTRY_TOOL_NAMES,
  CAD_SPECIALIST_TOOL_NAMES,
  CAD_TOOL_NAMES,
  readCtxService,
} from "../../shared/types.ts";
import { createSessionCwdResolver } from "../session-cwd.ts";
import { extractExecSessionId } from "../viewer-state.ts";
import { createBatchOpenTools } from "./batch-open-tools.ts";
import { createDeliverTools } from "./deliver-tools.ts";
import { createGeometryTools } from "./geometry-tools.ts";
import { createInspectTools } from "./inspect-tools.ts";
import { createViewerTool } from "./viewer-tool.ts";

export { CAD_ENTRY_TOOL_NAMES, CAD_SPECIALIST_TOOL_NAMES, CAD_TOOL_NAMES };

export interface CreateMiaotuToolsOptions {
  ctx?: DshPluginContext;
  dshHome?: string;
  pool?: RenderSessionPool;
  viewerState?: ViewerStateTracker;
  cliRunner: CliRunner;
  desktopAppManager: DesktopAppManager;
  getSettings: () => PluginSettingsState;
  resolveSessionCwd?: SessionCwdResolver;
  onPreviewArtifact?: (artifact: PreviewArtifact, sessionId?: string) => void;
}

export function enforceLosslessToolBoundary(
  tool: DshToolDefinition,
): DshToolDefinition {
  const { output } = tool;
  const originalMeta = output.presentationMeta;
  return {
    ...tool,
    output: {
      ...output,
      ...(originalMeta
        ? {
            presentationMeta(args, value) {
              return toLosslessJson(originalMeta(args, value));
            },
          }
        : {}),
    },
    async execute(args, ctx) {
      const result = await tool.execute(args, ctx);
      return toLosslessJson(result);
    },
  };
}

export function createMiaotuTools(
  options: CreateMiaotuToolsOptions,
): DshToolDefinition[] {
  const resolveActiveFile = (exec?: DshToolExecuteContext): string | null =>
    options.viewerState?.resolveOpenFile(extractExecSessionId(exec)) ?? null;
  const resolveSessionCwd =
    options.resolveSessionCwd ?? createSessionCwdResolver(options.ctx);
  const dshHome = options.dshHome ?? path.join(os.tmpdir(), "dsh-cad");

  const viewerTool = options.viewerState
    ? [
        createViewerTool({
          cliRunner: options.cliRunner,
          dshHome,
          pool: options.pool,
          viewerState: options.viewerState,
          getSettings: options.getSettings,
          resolveSessionCwd,
          onPreviewArtifact: options.onPreviewArtifact,
        }),
      ]
    : [];

  return [
    ...viewerTool,
    ...createInspectTools({
      cliRunner: options.cliRunner,
      resolveActiveFile,
      resolveSessionCwd,
    }),
    ...createGeometryTools({
      cliRunner: options.cliRunner,
      getSettings: options.getSettings,
      resolveActiveFile,
      resolveSessionCwd,
      onPreviewArtifact: options.onPreviewArtifact,
    }),
    ...createDeliverTools({
      cliRunner: options.cliRunner,
      dshHome,
      getSettings: options.getSettings,
      resolveActiveFile,
      resolveSessionCwd,
      onPreviewArtifact: options.onPreviewArtifact,
    }),
    ...createBatchOpenTools({
      ctx: options.ctx,
      cliRunner: options.cliRunner,
      desktopAppManager: options.desktopAppManager,
      getSettings: options.getSettings,
      resolveActiveFile,
      resolveSessionCwd,
    }),
  ].map(enforceLosslessToolBoundary);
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
    const dispose = toolsSvc.register(tool);
    if (typeof dispose === "function") {
      disposers.push(dispose);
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
