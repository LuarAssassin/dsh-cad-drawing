import type {
  CliBlocksResult,
  CliDiffResult,
  CliQueryResult,
} from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  PluginSettingsState,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import {
  buildPresentationMeta,
  extractWarning,
  formatWarningText,
  makeTextBlock,
  shortFileName,
  tryBuildDeepLink,
} from "./presentation.ts";
import { CanonicalObjectOutputSchema } from "./schemas-deliver.ts";
import {
  BlocksInputZod,
  BlocksParamsSchema,
  DiffInputZod,
  DiffParamsSchema,
  formatBboxFlag,
  parseToolInput,
  QueryInputZod,
  QueryParamsSchema,
} from "./schemas-read.ts";

export interface GeometryToolsDeps {
  cliRunner: CliRunner;
  getSettings: () => PluginSettingsState;
  onPreviewArtifact?: (artifact: PreviewArtifact) => void;
}

export function createGeometryTools(
  deps: GeometryToolsDeps,
): DshToolDefinition[] {
  const { cliRunner, getSettings, onPreviewArtifact } = deps;

  const blocksTool: DshToolDefinition = {
    name: "miaotu_blocks",
    description:
      "Extract block definitions, INSERT reference frequencies, locations, and ATTRIB metadata (title blocks, doors/windows, MEP valves/panels, mechanical parts) for deterministic BOM takeoff.",
    parameters: BlocksParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliBlocksResult;
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `${shortFileName(input.file ?? "")}: ${res.total_definitions} block defs, ${res.total_references} references (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string; layout?: string };
        const res = value as CliBlocksResult;
        const firstInst = res.instances?.[0];
        return buildPresentationMeta({
          tool: "miaotu_blocks",
          title: shortFileName(input.file ?? "Blocks"),
          kpiLine: `${res.total_references} block refs · ${res.total_definitions} definitions`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file,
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
      const args = ["blocks", input.file];
      if (input.name) args.push("--name", input.name);
      for (const layer of input.layers ?? []) args.push("--layer", layer);
      if (input.sheet !== undefined) args.push("--sheet", String(input.sheet));
      if (input.includeInstances) args.push("--include-instances");
      if (input.offset !== undefined)
        args.push("--offset", String(input.offset));
      if (input.limit !== undefined) args.push("--limit", String(input.limit));
      if (input.layout) args.push("--layout", input.layout);
      return cliRunner.runJson<CliBlocksResult>(args, { signal: exec?.signal });
    },
  };

  const queryTool: DshToolDefinition = {
    name: "miaotu_query",
    description:
      "Perform exact f64 spatial and geometric queries by handles, world bbox, layers, or entity kinds, returning lengths, closed areas, bounds, and nearby texts.",
    parameters: QueryParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliQueryResult;
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `${shortFileName(input.file ?? "")}: matched ${res.total_matched} entities, length=${res.total_length.toFixed(2)}, area=${res.total_closed_area.toFixed(2)} (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string; layout?: string };
        const res = value as CliQueryResult;
        return buildPresentationMeta({
          tool: "miaotu_query",
          title: shortFileName(input.file ?? "Geometry Query"),
          kpiLine: `${res.total_matched} entities · L=${res.total_length.toFixed(2)} · A=${res.total_closed_area.toFixed(2)}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file,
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
      const args = ["query", input.file];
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
      return cliRunner.runJson<CliQueryResult>(args, { signal: exec?.signal });
    },
  };

  const diffTool: DshToolDefinition = {
    name: "miaotu_diff",
    description:
      "Run exact f64 geometric diff between two CAD drawings with optional tolerance, sheet alignment, hotspot clustering, and red/blue overlay PNG rendering.",
    parameters: DiffParamsSchema,
    isConcurrencySafe: (args) =>
      !(
        typeof args === "object" &&
        args !== null &&
        "renderOut" in args &&
        Boolean((args as { renderOut?: unknown }).renderOut)
      ),
    output: {
      schema: CanonicalObjectOutputSchema,
      render(_args, value) {
        const res = value as CliDiffResult;
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `Diff ${shortFileName(res.base_file)} -> ${shortFileName(res.revised_file)}: +${res.added_segments} added, -${res.removed_segments} removed, ${res.hotspots.length} hotspot(s) (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(_args, value) {
        const res = value as CliDiffResult;
        const deepLinkUri = tryBuildDeepLink({ path: res.revised_file });
        const previewArtifact: PreviewArtifact | undefined = res.render_path
          ? {
              kind: "diff",
              title: `Diff · ${shortFileName(res.revised_file)}`,
              filePath: res.render_path,
              sourceDrawing: res.revised_file,
              viewportBounds: res.diff_bounds,
              hotspotsCount: res.hotspots.length,
              addedSegments: res.added_segments,
              removedSegments: res.removed_segments,
              deepLinkUri,
              updatedAt: new Date().toISOString(),
            }
          : undefined;
        return buildPresentationMeta({
          tool: "miaotu_diff",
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
              value: res.aligned_sheets ? "Yes" : "No",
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
      const settings = getSettings();
      const args = ["diff", input.baseFile, input.revisedFile];
      if (input.tolerance !== undefined) {
        args.push("--tolerance", String(input.tolerance));
      }
      if (input.alignSheets) args.push("--align-sheets");
      if (input.renderOut) {
        args.push("--render-out", input.renderOut);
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
      });
      if (result.render_path) {
        onPreviewArtifact?.({
          kind: "diff",
          title: `Diff · ${shortFileName(result.revised_file)}`,
          filePath: result.render_path,
          sourceDrawing: result.revised_file,
          viewportBounds: result.diff_bounds,
          hotspotsCount: result.hotspots.length,
          addedSegments: result.added_segments,
          removedSegments: result.removed_segments,
          deepLinkUri: tryBuildDeepLink({ path: result.revised_file }),
          updatedAt: new Date().toISOString(),
        });
      }
      return result;
    },
  };

  return [blocksTool, queryTool, diffTool];
}
