import type {
  CliInspectResult,
  CliLayersResult,
  CliSearchResult,
  CliSheetsResult,
} from "../../shared/cli-types.ts";
import type { DshToolDefinition } from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import {
  buildPresentationMeta,
  extractWarning,
  formatWarningText,
  makeTextBlock,
  shortFileName,
} from "./presentation.ts";
import { CanonicalObjectOutputSchema } from "./schemas-deliver.ts";
import {
  InspectInputZod,
  InspectParamsSchema,
  LayersInputZod,
  LayersParamsSchema,
  parseToolInput,
  SearchInputZod,
  SearchParamsSchema,
  SheetsInputZod,
  SheetsParamsSchema,
} from "./schemas-read.ts";

export function createInspectTools(cliRunner: CliRunner): DshToolDefinition[] {
  const inspectTool: DshToolDefinition = {
    name: "miaotu_inspect",
    description:
      "Inspect a local DWG/DXF drawing (including malformed WeChat .dwg..octet-stream files) offline. Returns format, DWG version, units, layouts, entity/layer/sheet/block counts, bounds, and engineering diagnostics.",
    parameters: InspectParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(_args, value) {
        const res = value as CliInspectResult;
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `${shortFileName(res.file)} (${res.format.toUpperCase()} ${res.dwg_version}, ${res.units}): ${res.entity_count} entities, ${res.layer_count} layers, ${res.sheet_count} sheets, ${res.block_ref_count} block refs (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string };
        const res = value as CliInspectResult;
        return buildPresentationMeta({
          tool: "miaotu_inspect",
          title: shortFileName(res.file),
          kpiLine: `${res.entity_count.toLocaleString("en-US")} entities · ${res.layer_count} layers · ${res.sheet_count} sheets · ${res.units}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file ?? res.file,
          layout: res.active_layout,
          details: [
            {
              label: "Format",
              value: `${res.format.toUpperCase()} (${res.dwg_version})`,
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
            { label: "SHA-256", value: res.sha256.slice(0, 16) },
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(InspectInputZod, rawInput);
      const args = ["inspect", input.file];
      if (input.layout) args.push("--layout", input.layout);
      return cliRunner.runJson<CliInspectResult>(args, {
        signal: exec?.signal,
      });
    },
  };

  const sheetsTool: DshToolDefinition = {
    name: "miaotu_sheets",
    description:
      "Detect and list candidate drawing sheet frames inside a multi-sheet DWG/DXF drawing, including frame bounds, aspect ratios, and candidate title-block names.",
    parameters: SheetsParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliSheetsResult;
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `${shortFileName(input.file ?? "")}: detected ${res.sheets.length} sheet(s) in layout ${res.active_layout} (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string };
        const res = value as CliSheetsResult;
        return buildPresentationMeta({
          tool: "miaotu_sheets",
          title: shortFileName(input.file ?? "Sheets"),
          kpiLine: `${res.sheets.length} sheets · layout ${res.active_layout}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file,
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
      const args = ["sheets", input.file];
      if (input.layout) args.push("--layout", input.layout);
      return cliRunner.runJson<CliSheetsResult>(args, { signal: exec?.signal });
    },
  };

  const layersTool: DshToolDefinition = {
    name: "miaotu_layers",
    description:
      "Export all layers with visibility, color, entity count, exact total segment length, and closed area per layer for deterministic MEP/quantity takeoff.",
    parameters: LayersParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliLayersResult;
        const totalLength = res.layers.reduce(
          (acc, item) => acc + item.total_length,
          0,
        );
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `${shortFileName(input.file ?? "")}: ${res.layers.length} layers, total length ${totalLength.toFixed(2)} ${res.units} (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string };
        const res = value as CliLayersResult;
        const visibleCount = res.layers.filter((l) => l.visible).length;
        const totalLength = res.layers.reduce(
          (acc, item) => acc + item.total_length,
          0,
        );
        return buildPresentationMeta({
          tool: "miaotu_layers",
          title: shortFileName(input.file ?? "Layers"),
          kpiLine: `${res.layers.length} layers (${visibleCount} visible) · ${totalLength.toFixed(1)} ${res.units}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file,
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
      const args = ["layers", input.file];
      if (input.layout) args.push("--layout", input.layout);
      if (input.onlyVisible) args.push("--only-visible");
      return cliRunner.runJson<CliLayersResult>(args, { signal: exec?.signal });
    },
  };

  const searchTool: DshToolDefinition = {
    name: "miaotu_search",
    description:
      "Search TEXT and MTEXT entities offline by substring or regex (with Chinese SHX and GB/T 50105 %%130-135 steel symbol decoding), returning handles, layers, world bounds, and sheet indices.",
    parameters: SearchParamsSchema,
    isConcurrencySafe: () => true,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(args, value) {
        const input = args as { file?: string };
        const res = value as CliSearchResult;
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `${shortFileName(input.file ?? "")}: ${res.total_matches} match(es) for "${res.query}" (showing ${res.matches.length}) (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string; layout?: string };
        const res = value as CliSearchResult;
        const first = res.matches[0];
        return buildPresentationMeta({
          tool: "miaotu_search",
          title: `Search "${res.query}"`,
          kpiLine: `${res.total_matches} matches · showing ${res.matches.length}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file,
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
      const args = ["search", input.file, "--query", input.query];
      if (input.regex) args.push("--regex");
      for (const layer of input.layers ?? []) args.push("--layer", layer);
      if (input.sheet !== undefined) args.push("--sheet", String(input.sheet));
      if (input.offset !== undefined)
        args.push("--offset", String(input.offset));
      if (input.limit !== undefined) args.push("--limit", String(input.limit));
      if (input.layout) args.push("--layout", input.layout);
      return cliRunner.runJson<CliSearchResult>(args, { signal: exec?.signal });
    },
  };

  return [inspectTool, sheetsTool, layersTool, searchTool];
}
