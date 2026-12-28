import type {
  CliExportPdfResult,
  CliExportTableResult,
  CliRenderResult,
} from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  PluginSettingsState,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  buildPresentationMeta,
  extractWarning,
  formatBytes,
  formatWarningText,
  makeTextBlock,
  shortFileName,
  tryBuildDeepLink,
} from "./presentation.ts";
import {
  CanonicalObjectOutputSchema,
  ExportPdfInputZod,
  ExportPdfParamsSchema,
  ExportTableInputZod,
  ExportTableParamsSchema,
  RenderInputZod,
  RenderParamsSchema,
} from "./schemas-deliver.ts";
import { formatBboxFlag, parseToolInput } from "./schemas-read.ts";

export interface DeliverToolsDeps {
  cliRunner: CliRunner;
  getSettings: () => PluginSettingsState;
  onPreviewArtifact?: (artifact: PreviewArtifact) => void;
}

export function createDeliverTools(
  deps: DeliverToolsDeps,
): DshToolDefinition[] {
  const { cliRunner, getSettings, onPreviewArtifact } = deps;

  const renderTool: DshToolDefinition = {
    name: "miaotu_render",
    description:
      "Render an offline high-resolution PNG of a full drawing, sheet frame, world bbox, or entity handle crop with layer controls and optional markup overlays for visual verification via read_image.",
    parameters: RenderParamsSchema,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(_args, value) {
        const res = value as CliRenderResult;
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `Rendered ${shortFileName(res.out_path)} (${res.width}×${res.height}, ${formatBytes(res.bytes)}, ${res.theme}) (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(args, value) {
        const input = args as {
          file?: string;
          layout?: string;
          sheet?: number;
          handle?: string;
        };
        const res = value as CliRenderResult;
        const deepLinkUri = tryBuildDeepLink({
          path: input.file,
          layout: input.layout,
          sheet: input.sheet,
          handle: input.handle,
        });
        const previewArtifact: PreviewArtifact = {
          kind: "render",
          title: shortFileName(res.out_path),
          filePath: res.out_path,
          sourceDrawing: input.file,
          width: res.width,
          height: res.height,
          bytes: res.bytes,
          viewportBounds: res.viewport_bounds,
          deepLinkUri,
          updatedAt: new Date().toISOString(),
        };
        return buildPresentationMeta({
          tool: "miaotu_render",
          title: `Render ${shortFileName(input.file ?? res.out_path)}`,
          kpiLine: `${res.width}×${res.height} PNG · ${formatBytes(res.bytes)} · ${res.theme}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file,
          layout: input.layout,
          sheet: input.sheet,
          handle: input.handle,
          previewArtifact,
          details: [
            { label: "Output", value: res.out_path },
            {
              label: "Entities",
              value: res.entity_count.toLocaleString("en-US"),
            },
            {
              label: "Segments",
              value: res.segment_count.toLocaleString("en-US"),
            },
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(RenderInputZod, rawInput);
      const settings = getSettings();
      const args = [
        "render",
        input.file,
        "--out",
        input.out,
        "--theme",
        input.theme ?? settings.defaultRenderTheme,
      ];
      if (input.width !== undefined) args.push("--width", String(input.width));
      if (input.height !== undefined)
        args.push("--height", String(input.height));
      if (input.sheet !== undefined) args.push("--sheet", String(input.sheet));
      if (input.bbox) args.push("--bbox", formatBboxFlag(input.bbox));
      if (input.handle) args.push("--handle", input.handle);
      if (input.padRatio !== undefined) {
        args.push("--pad-ratio", String(input.padRatio));
      }
      for (const layer of input.showLayers ?? [])
        args.push("--show-layer", layer);
      for (const layer of input.hideLayers ?? [])
        args.push("--hide-layer", layer);
      for (const layer of input.dimLayers ?? [])
        args.push("--dim-layer", layer);
      if (input.markupJson) args.push("--markup-json", input.markupJson);
      if (input.layout) args.push("--layout", input.layout);

      const result = await cliRunner.runJson<CliRenderResult>(args, {
        signal: exec?.signal,
      });
      onPreviewArtifact?.({
        kind: "render",
        title: shortFileName(result.out_path),
        filePath: result.out_path,
        sourceDrawing: input.file,
        width: result.width,
        height: result.height,
        bytes: result.bytes,
        viewportBounds: result.viewport_bounds,
        deepLinkUri: tryBuildDeepLink({
          path: input.file,
          layout: input.layout,
          sheet: input.sheet,
          handle: input.handle,
        }),
        updatedAt: new Date().toISOString(),
      });
      return result;
    },
  };

  const exportPdfTool: DshToolDefinition = {
    name: "miaotu_export_pdf",
    description:
      "Export a 100% true-vector PDF (0 raster images) offline with full/sheets/view pagination, paper/mono/color styles, layer filters, and optional world-coordinate redline markups.",
    parameters: ExportPdfParamsSchema,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(_args, value) {
        const res = value as CliExportPdfResult;
        const warn = formatWarningText(extractWarning(res.diagnostics));
        return makeTextBlock(
          `Exported vector PDF ${shortFileName(res.out_path)}: ${res.pages} page(s), ${formatBytes(res.bytes)}, ${res.color}, raster_images=${res.raster_images} (${res.elapsed_ms}ms)${warn}`,
        );
      },
      presentationMeta(args, value) {
        const input = args as { file?: string; layout?: string };
        const res = value as CliExportPdfResult;
        const deepLinkUri = tryBuildDeepLink({
          path: input.file,
          layout: input.layout,
        });
        const previewArtifact: PreviewArtifact = {
          kind: "pdf",
          title: shortFileName(res.out_path),
          filePath: res.out_path,
          sourceDrawing: input.file,
          bytes: res.bytes,
          pages: res.pages,
          rasterImages: res.raster_images,
          deepLinkUri,
          updatedAt: new Date().toISOString(),
        };
        return buildPresentationMeta({
          tool: "miaotu_export_pdf",
          title: `PDF · ${shortFileName(res.out_path)}`,
          kpiLine: `${res.pages} pages · ${formatBytes(res.bytes)} · ${res.raster_images} raster · ${res.color}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath: input.file,
          layout: input.layout,
          previewArtifact,
          details: [
            { label: "Output", value: res.out_path },
            { label: "Mode", value: res.mode },
            { label: "Color", value: res.color },
            { label: "Raster Images", value: String(res.raster_images) },
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(ExportPdfInputZod, rawInput);
      const settings = getSettings();
      const args = [
        "export-pdf",
        input.file,
        "--out",
        input.out,
        "--mode",
        input.mode ?? "all",
        "--color",
        input.color ?? settings.defaultPdfColor,
      ];
      if (input.bbox) args.push("--bbox", formatBboxFlag(input.bbox));
      for (const layer of input.showLayers ?? [])
        args.push("--show-layer", layer);
      for (const layer of input.hideLayers ?? [])
        args.push("--hide-layer", layer);
      for (const layer of input.dimLayers ?? [])
        args.push("--dim-layer", layer);
      if (input.markupJson) args.push("--markup-json", input.markupJson);
      if (input.layout) args.push("--layout", input.layout);

      const result = await cliRunner.runJson<CliExportPdfResult>(args, {
        signal: exec?.signal,
      });
      onPreviewArtifact?.({
        kind: "pdf",
        title: shortFileName(result.out_path),
        filePath: result.out_path,
        sourceDrawing: input.file,
        bytes: result.bytes,
        pages: result.pages,
        rasterImages: result.raster_images,
        deepLinkUri: tryBuildDeepLink({
          path: input.file,
          layout: input.layout,
        }),
        updatedAt: new Date().toISOString(),
      });
      return result;
    },
  };

  const exportTableTool: DshToolDefinition = {
    name: "miaotu_export_table",
    description:
      "Export measurement or engineering takeoff records to a dual-sheet Excel workbook (.xlsx) or formula-injection-safe UTF-8 BOM CSV.",
    parameters: ExportTableParamsSchema,
    output: {
      schema: CanonicalObjectOutputSchema,
      render(_args, value) {
        const res = value as CliExportTableResult;
        return makeTextBlock(
          `Exported ${res.format.toUpperCase()} ${shortFileName(res.out_path)}: ${res.record_count} records, ${formatBytes(res.bytes)} (${res.elapsed_ms}ms)`,
        );
      },
      presentationMeta(_args, value) {
        const res = value as CliExportTableResult;
        return buildPresentationMeta({
          tool: "miaotu_export_table",
          title: `Table · ${shortFileName(res.out_path)}`,
          kpiLine: `${res.record_count} records · ${res.format.toUpperCase()} · ${formatBytes(res.bytes)}`,
          elapsedMs: res.elapsed_ms,
          details: [
            { label: "Output", value: res.out_path },
            ...Object.entries(res.totals)
              .slice(0, 5)
              .map(([key, total]) => ({ label: key, value: String(total) })),
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(ExportTableInputZod, rawInput);
      let tempInputFile: string | null = null;
      let inputPath = input.inputJson ?? "";

      if (!inputPath && input.records) {
        tempInputFile = path.join(
          os.tmpdir(),
          `miaotu-records-${process.pid}-${Date.now()}.json`,
        );
        fs.writeFileSync(tempInputFile, JSON.stringify(input.records), "utf8");
        inputPath = tempInputFile;
      }

      try {
        const args = [
          "export-table",
          "--input-json",
          inputPath,
          "--out",
          input.out,
          "--format",
          input.format ?? "xlsx",
        ];
        return await cliRunner.runJson<CliExportTableResult>(args, {
          signal: exec?.signal,
          includeFontDirs: false,
        });
      } finally {
        if (tempInputFile) {
          fs.rmSync(tempInputFile, { force: true });
        }
      }
    },
  };

  return [renderTool, exportPdfTool, exportTableTool];
}
