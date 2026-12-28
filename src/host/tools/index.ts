import type {
  DshPluginContext,
  DshToolDefinition,
  PluginSettingsState,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { DesktopAppManager } from "../desktop-app.ts";
import { readCtxService } from "../../shared/types.ts";
import { createBatchOpenTools } from "./batch-open-tools.ts";
import { createDeliverTools } from "./deliver-tools.ts";
import { createGeometryTools } from "./geometry-tools.ts";
import { createInspectTools } from "./inspect-tools.ts";

export const MIAOTU_TOOL_NAMES = [
  "miaotu_inspect",
  "miaotu_sheets",
  "miaotu_layers",
  "miaotu_search",
  "miaotu_blocks",
  "miaotu_query",
  "miaotu_diff",
  "miaotu_render",
  "miaotu_export_pdf",
  "miaotu_export_table",
  "miaotu_batch",
  "miaotu_open",
] as const;

export interface CreateMiaotuToolsOptions {
  ctx?: DshPluginContext;
  cliRunner: CliRunner;
  desktopAppManager: DesktopAppManager;
  getSettings: () => PluginSettingsState;
  onPreviewArtifact?: (artifact: PreviewArtifact) => void;
}

export function createMiaotuTools(
  options: CreateMiaotuToolsOptions,
): DshToolDefinition[] {
  return [
    ...createInspectTools(options.cliRunner),
    ...createGeometryTools({
      cliRunner: options.cliRunner,
      getSettings: options.getSettings,
      onPreviewArtifact: options.onPreviewArtifact,
    }),
    ...createDeliverTools({
      cliRunner: options.cliRunner,
      getSettings: options.getSettings,
      onPreviewArtifact: options.onPreviewArtifact,
    }),
    ...createBatchOpenTools({
      ctx: options.ctx,
      cliRunner: options.cliRunner,
      desktopAppManager: options.desktopAppManager,
      getSettings: options.getSettings,
    }),
  ];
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
