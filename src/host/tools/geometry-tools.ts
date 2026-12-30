import type {
  CliBlocksResult,
  CliDiffResult,
  CliQueryResult,
} from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  DshToolExecuteContext,
  PluginSettingsState,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { SessionCwdResolver } from "../session-cwd.ts";
import { resolvePathWithCwd } from "../session-cwd.ts";
import { extractExecSessionId } from "../viewer-state.ts";
import {
  BlocksOutputSchema,
  DiffOutputSchema,
  QueryOutputSchema,
} from "./output-schemas.ts";
import {
  buildPresentationMeta,
  diffArtifact,
  shortFileName,
} from "./presentation.ts";
import {
  renderBlocksOutput,
  renderDiffOutput,
  renderQueryOutput,
} from "./render-output.ts";
import {
  BlocksInputZod,
  BlocksParamsSchema,
  DiffInputZod,
  DiffParamsSchema,
  formatBboxFlag,
  parseToolInput,
  QueryInputZod,
  QueryParamsSchema,
  resolveDrawingFileInput,
} from "./schemas-read.ts";

export interface GeometryToolsDeps {
  cliRunner: CliRunner;
  getSettings: () => PluginSettingsState;
  resolveActiveFile?: (exec?: DshToolExecuteContext) => string | null;
  resolveSessionCwd?: SessionCwdResolver;
  onPreviewArtifact?: (artifact: PreviewArtifact, sessionId?: string) => void;
}

export function createGeometryTools(
  deps: GeometryToolsDeps,
): DshToolDefinition[] {
  const {
    cliRunner,
    getSettings,
    resolveActiveFile,
    resolveSessionCwd,
    onPreviewArtifact,
  } = deps;

  const blocksTool: DshToolDefinition = {
    name: "cad_blocks",
    description:
      "Extract CAD block definitions, placement frequencies, coordinates, and block attributes (title blocks, doors/windows, equipment, valves/panels) for BOM takeoff (omit 'file' to target the active sidebar drawing).",
    parameters: BlocksParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: BlocksOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliBlocksResult & { source_file?: string };
        return renderBlocksOutput(
          res.source_file ?? input.file ?? "drawing",
          res,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string; layout?: string };
        const res = value as CliBlocksResult & { source_file?: string };
        const sourcePath = res.source_file ?? input.file;
        const firstInst = res.instances?.[0];
        return buildPresentationMeta({
          tool: "cad_blocks",
          title: shortFileName(sourcePath ?? "Blocks"),
          kpiLine: `${res.total_references} block refs · ${res.total_definitions} definitions`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath,
          layout: input.layout,
          handle: firstInst?.handle,
          details: res.summary.slice(0, 6).map((item) => ({
            label: item.name,
            value: `${item.count}× (${item.attribute_tags.length} attrs)`,
          })),
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(BlocksInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const file = resolveDrawingFileInput(
        input.file,
        resolveActiveFile,
        exec,
        sessionCwd,
      );
      const args = ["blocks", file];
      if (input.name) args.push("--name", input.name);
      for (const layer of input.layers ?? []) args.push("--layer", layer);
      if (input.sheet !== undefined) args.push("--sheet", String(input.sheet));
      if (input.includeInstances) args.push("--include-instances");
      if (input.offset !== undefined)
        args.push("--offset", String(input.offset));
      if (input.limit !== undefined) args.push("--limit", String(input.limit));
      if (input.layout) args.push("--layout", input.layout);
      const res = await cliRunner.runJson<CliBlocksResult>(args, {
        signal: exec?.signal,
        cwd: sessionCwd,
      });
      return { ...res, source_file: file };
    },
  };

  const queryTool: DshToolDefinition = {
    name: "cad_query",
    description:
      "Query CAD geometry by entity handles, world bbox, layers, or entity kinds, returning exact lengths, closed areas, bounds, and nearby text annotations (omit 'file' to target the active sidebar drawing).",
    parameters: QueryParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: QueryOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliQueryResult & { source_file?: string };
        return renderQueryOutput(
          res.source_file ?? input.file ?? "drawing",
          res,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string; layout?: string };
        const res = value as CliQueryResult & { source_file?: string };
        const sourcePath = res.source_file ?? input.file;
        return buildPresentationMeta({
          tool: "cad_query",
          title: shortFileName(sourcePath ?? "Geometry Query"),
          kpiLine: `${res.total_matched} entities · L=${res.total_length.toFixed(2)} · A=${res.total_closed_area.toFixed(2)}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath,
          layout: input.layout,
          handle: res.entities[0]?.handle,
          details: res.entities.slice(0, 6).map((ent) => ({
            label: `${ent.handle} · ${ent.kind}`,
            value: `${ent.layer} · L=${ent.length.toFixed(1)}`,
          })),
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(QueryInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const file = resolveDrawingFileInput(
        input.file,
        resolveActiveFile,
        exec,
        sessionCwd,
      );
      const args = ["query", file];
      for (const handle of input.handles ?? []) args.push("--handle", handle);
      if (input.bbox) args.push("--bbox", formatBboxFlag(input.bbox));
      for (const layer of input.layers ?? []) args.push("--layer", layer);
      for (const kind of input.kinds ?? []) args.push("--kind", kind);
      if (input.nearTextRadius !== undefined) {
        args.push("--near-text-radius", String(input.nearTextRadius));
      }
      if (input.offset !== undefined)
        args.push("--offset", String(input.offset));
      if (input.limit !== undefined) args.push("--limit", String(input.limit));
      if (input.layout) args.push("--layout", input.layout);
      const res = await cliRunner.runJson<CliQueryResult>(args, {
        signal: exec?.signal,
        cwd: sessionCwd,
      });
      return { ...res, source_file: file };
    },
  };

  const diffTool: DshToolDefinition = {
    name: "cad_diff",
    description:
      "Compare two DWG/DXF CAD drawings geometrically with optional tolerance, sheet alignment, hotspot clustering, and red/blue diff overlay PNG output.",
    parameters: DiffParamsSchema,
    isConcurrencySafe: (args) =>
      !(
        typeof args === "object" &&
        args !== null &&
        "renderOut" in args &&
        Boolean((args as { renderOut?: unknown }).renderOut)
      ),
    output: {
      schema: DiffOutputSchema,
      render(_args, value) {
        return renderDiffOutput(value as CliDiffResult);
      },
      presentationMeta(args, value) {
        const input = args as { theme?: "dark" | "light" };
        const res = value as CliDiffResult;
        const previewArtifact = diffArtifact(
          res,
          input.theme ?? getSettings().defaultRenderTheme,
        );
        return buildPresentationMeta({
          tool: "cad_diff",
          title: `Diff ${shortFileName(res.base_file)} → ${shortFileName(res.revised_file)}`,
          kpiLine: `+${res.added_segments} added · -${res.removed_segments} removed · ${res.hotspots.length} hotspots`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: res.revised_file,
          previewArtifact,
          details: [
            {
              label: "Unchanged",
              value: res.common_segments.toLocaleString("en-US"),
            },
            { label: "Tolerance", value: String(res.tolerance) },
            {
              label: "Aligned Sheets",
              value:
                res.aligned_sheets.length > 0
                  ? `${res.aligned_sheets.length} (${res.aligned_sheets
                      .slice(0, 3)
                      .map((s) => s.title || "Untitled")
                      .join(", ")})`
                  : "None",
            },
            ...(res.render_path
              ? [{ label: "Overlay PNG", value: res.render_path }]
              : []),
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(DiffInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const baseFile = resolvePathWithCwd(input.baseFile, sessionCwd);
      const revisedFile = resolvePathWithCwd(input.revisedFile, sessionCwd);
      const renderOut = input.renderOut
        ? resolvePathWithCwd(input.renderOut, sessionCwd)
        : undefined;
      const settings = getSettings();
      const args = ["diff", baseFile, revisedFile];
      if (input.tolerance !== undefined) {
        args.push("--tolerance", String(input.tolerance));
      }
      if (input.alignSheets) args.push("--align-sheets");
      if (renderOut) {
        args.push("--render-out", renderOut);
        args.push("--theme", input.theme ?? settings.defaultRenderTheme);
      } else if (input.theme) {
        args.push("--theme", input.theme);
      }
      if (input.width !== undefined) args.push("--width", String(input.width));
      if (input.height !== undefined)
        args.push("--height", String(input.height));
      if (input.focusDiff) args.push("--focus-diff");

      const result = await cliRunner.runJson<CliDiffResult>(args, {
        signal: exec?.signal,
        cwd: sessionCwd,
      });
      const preview = diffArtifact(
        result,
        input.theme ?? settings.defaultRenderTheme,
      );
      if (preview) onPreviewArtifact?.(preview, extractExecSessionId(exec));
      return result;
    },
  };

  return [blocksTool, queryTool, diffTool];
}
