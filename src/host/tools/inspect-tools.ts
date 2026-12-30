import type {
  CliInspectResult,
  CliLayersResult,
  CliSearchResult,
  CliSheetsResult,
} from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  DshToolExecuteContext,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { SessionCwdResolver } from "../session-cwd.ts";
import {
  InspectOutputSchema,
  LayersOutputSchema,
  SearchOutputSchema,
  SheetsOutputSchema,
} from "./output-schemas.ts";
import { buildPresentationMeta, shortFileName } from "./presentation.ts";
import {
  renderInspectOutput,
  renderLayersOutput,
  renderSearchOutput,
  renderSheetsOutput,
} from "./render-output.ts";
import {
  InspectInputZod,
  InspectParamsSchema,
  LayersInputZod,
  LayersParamsSchema,
  parseToolInput,
  resolveDrawingFileInput,
  SearchInputZod,
  SearchParamsSchema,
  SheetsInputZod,
  SheetsParamsSchema,
} from "./schemas-read.ts";

export interface InspectToolsDeps {
  cliRunner: CliRunner;
  resolveActiveFile?: (exec?: DshToolExecuteContext) => string | null;
  resolveSessionCwd?: SessionCwdResolver;
}

function normalizeDeps(
  depsOrRunner: InspectToolsDeps | CliRunner,
): InspectToolsDeps {
  return "runJson" in depsOrRunner ? { cliRunner: depsOrRunner } : depsOrRunner;
}

export function createInspectTools(
  depsOrRunner: InspectToolsDeps | CliRunner,
): DshToolDefinition[] {
  const { cliRunner, resolveActiveFile, resolveSessionCwd } =
    normalizeDeps(depsOrRunner);

  const inspectTool: DshToolDefinition = {
    name: "cad_inspect",
    description:
      "Inspect a local DWG or DXF CAD drawing (图纸) — or omit 'file' to inspect the drawing currently open in the DSH right-sidebar viewer. Always run cad_inspect first before takeoff or review: returns format, DWG version, units, layouts, bounds, entity/layer/sheet/block counts, and missing-xref or missing-font diagnostics.",
    parameters: InspectParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: InspectOutputSchema,
      render(_args, value) {
        return renderInspectOutput(value as CliInspectResult);
      },
      presentationMeta(args, value) {
        const input = args as { file?: string };
        const res = value as CliInspectResult;
        return buildPresentationMeta({
          tool: "cad_inspect",
          title: shortFileName(res.file),
          kpiLine: `${res.entity_count.toLocaleString("en-US")} entities · ${res.layer_count} layers · ${res.sheet_count} sheets · ${res.units}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file ?? res.file,
          layout: res.active_layout,
          details: [
            {
              label: "Format",
              value: res.dwg_version
                ? `${res.format.toUpperCase()} (${res.dwg_version})`
                : res.format.toUpperCase(),
            },
            {
              label: "Layout",
              value: `${res.active_layout} (${res.layouts.length} total)`,
            },
            {
              label: "Segments",
              value: res.segment_count.toLocaleString("en-US"),
            },
            { label: "Texts", value: res.text_count.toLocaleString("en-US") },
            {
              label: "Block Refs",
              value: res.block_ref_count.toLocaleString("en-US"),
            },
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(InspectInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const file = resolveDrawingFileInput(
        input.file,
        resolveActiveFile,
        exec,
        sessionCwd,
      );
      const args = ["inspect", file];
      if (input.layout) args.push("--layout", input.layout);
      return cliRunner.runJson<CliInspectResult>(args, {
        signal: exec?.signal,
        cwd: sessionCwd,
      });
    },
  };

  const sheetsTool: DshToolDefinition = {
    name: "cad_sheets",
    description:
      "Detect and list drawing sheet frames inside a multi-sheet DWG/DXF drawing, returning frame bounds, dimensions, entity counts, and title-block names (omit 'file' to target the active sidebar drawing).",
    parameters: SheetsParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: SheetsOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliSheetsResult & { source_file?: string };
        return renderSheetsOutput(
          res.source_file ?? input.file ?? "drawing",
          res,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string };
        const res = value as CliSheetsResult & { source_file?: string };
        const sourcePath = res.source_file ?? input.file;
        return buildPresentationMeta({
          tool: "cad_sheets",
          title: shortFileName(sourcePath ?? "Sheets"),
          kpiLine: `${res.sheets.length} sheets · layout ${res.active_layout}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath,
          layout: res.active_layout,
          details: res.sheets.slice(0, 6).map((sheet) => ({
            label: `#${sheet.index} ${sheet.title ?? "Untitled"}`,
            value: `${Math.round(sheet.width)}×${Math.round(sheet.height)} (${sheet.entity_count})`,
          })),
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(SheetsInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const file = resolveDrawingFileInput(
        input.file,
        resolveActiveFile,
        exec,
        sessionCwd,
      );
      const args = ["sheets", file];
      if (input.layout) args.push("--layout", input.layout);
      const res = await cliRunner.runJson<CliSheetsResult>(args, {
        signal: exec?.signal,
        cwd: sessionCwd,
      });
      return { ...res, source_file: file };
    },
  };

  const layersTool: DshToolDefinition = {
    name: "cad_layers",
    description:
      "List all CAD layers with visibility, entity count, exact total segment length, and closed area per layer for MEP and quantity takeoff (omit 'file' to target the active sidebar drawing).",
    parameters: LayersParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: LayersOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliLayersResult & { source_file?: string };
        return renderLayersOutput(
          res.source_file ?? input.file ?? "drawing",
          res,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string };
        const res = value as CliLayersResult & { source_file?: string };
        const sourcePath = res.source_file ?? input.file;
        const visibleCount = res.layers.filter((l) => l.visible).length;
        const totalLength = res.layers.reduce(
          (acc, item) => acc + item.total_length,
          0,
        );
        return buildPresentationMeta({
          tool: "cad_layers",
          title: shortFileName(sourcePath ?? "Layers"),
          kpiLine: `${res.layers.length} layers (${visibleCount} visible) · ${totalLength.toFixed(1)} ${res.units}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath,
          layout: res.active_layout,
          details: res.layers.slice(0, 6).map((layer) => ({
            label: layer.name,
            value: `L=${layer.total_length.toFixed(1)} · A=${layer.closed_area.toFixed(1)}`,
          })),
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(LayersInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const file = resolveDrawingFileInput(
        input.file,
        resolveActiveFile,
        exec,
        sessionCwd,
      );
      const args = ["layers", file];
      if (input.layout) args.push("--layout", input.layout);
      if (input.onlyVisible) args.push("--only-visible");
      const res = await cliRunner.runJson<CliLayersResult>(args, {
        signal: exec?.signal,
        cwd: sessionCwd,
      });
      return { ...res, source_file: file };
    },
  };

  const searchTool: DshToolDefinition = {
    name: "cad_search",
    description:
      "Search text annotations across a DWG/DXF CAD drawing by substring or regex (decoding Chinese SHX and steel symbols), returning entity handles, layers, world bounds, and sheet indices (omit 'file' to target the active sidebar drawing).",
    parameters: SearchParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: SearchOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliSearchResult & { source_file?: string };
        return renderSearchOutput(
          res.source_file ?? input.file ?? "drawing",
          res,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string; layout?: string };
        const res = value as CliSearchResult & { source_file?: string };
        const sourcePath = res.source_file ?? input.file;
        const first = res.matches[0];
        return buildPresentationMeta({
          tool: "cad_search",
          title: `Search "${res.query}"`,
          kpiLine: `${res.total_matches} matches · showing ${res.matches.length}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath,
          layout: input.layout,
          handle: first?.handle,
          sheet: first?.sheet_index ?? undefined,
          details: res.matches.slice(0, 6).map((item) => ({
            label: `${item.handle} · ${item.layer}`,
            value: item.text.slice(0, 48),
          })),
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(SearchInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const file = resolveDrawingFileInput(
        input.file,
        resolveActiveFile,
        exec,
        sessionCwd,
      );
      const args = ["search", file, "--query", input.query];
      if (input.regex) args.push("--regex");
      for (const layer of input.layers ?? []) args.push("--layer", layer);
      if (input.sheet !== undefined) args.push("--sheet", String(input.sheet));
      if (input.offset !== undefined)
        args.push("--offset", String(input.offset));
      if (input.limit !== undefined) args.push("--limit", String(input.limit));
      if (input.layout) args.push("--layout", input.layout);
      const res = await cliRunner.runJson<CliSearchResult>(args, {
        signal: exec?.signal,
        cwd: sessionCwd,
      });
      return { ...res, source_file: file };
    },
  };

  return [inspectTool, sheetsTool, layersTool, searchTool];
}
