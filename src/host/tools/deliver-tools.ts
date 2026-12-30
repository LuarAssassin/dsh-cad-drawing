import type {
  CliExportPdfResult,
  CliExportTableResult,
  CliRenderResult,
} from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  DshToolExecuteContext,
  PluginSettingsState,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { SessionCwdResolver } from "../session-cwd.ts";
import type { RenderTarget } from "./presentation.ts";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { resolvePathWithCwd } from "../session-cwd.ts";
import { withJsonFile } from "../viewer-options.ts";
import { extractExecSessionId } from "../viewer-state.ts";
import {
  ExportPdfOutputSchema,
  ExportTableOutputSchema,
  RenderOutputSchema,
} from "./output-schemas-deliver.ts";
import {
  buildPresentationMeta,
  formatBytes,
  renderArtifact,
  shortFileName,
  tryBuildDeepLink,
} from "./presentation.ts";
import {
  renderExportPdfOutput,
  renderExportTableOutput,
  renderPngOutput,
} from "./render-output.ts";
import {
  ExportPdfInputZod,
  ExportPdfParamsSchema,
  ExportTableInputZod,
  ExportTableParamsSchema,
  RenderInputZod,
  RenderParamsSchema,
} from "./schemas-deliver.ts";
import {
  formatBboxFlag,
  parseToolInput,
  resolveDrawingFileInput,
} from "./schemas-read.ts";

export interface DeliverToolsDeps {
  cliRunner: CliRunner;
  dshHome?: string;
  getSettings: () => PluginSettingsState;
  resolveActiveFile?: (exec?: DshToolExecuteContext) => string | null;
  resolveSessionCwd?: SessionCwdResolver;
  onPreviewArtifact?: (artifact: PreviewArtifact, sessionId?: string) => void;
}

function withResolvedMarkup<T>(
  rawMarkup: string | undefined,
  sessionCwd: string | undefined,
  run: (markupPath?: string) => Promise<T>,
): Promise<T> {
  if (!rawMarkup) return run(undefined);
  const trimmed = rawMarkup.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return withJsonFile("markup.json", trimmed, (tempFile) => run(tempFile));
  }
  return run(resolvePathWithCwd(trimmed, sessionCwd));
}

function defaultRenderOutputPath(sourceFile: string, dshHome?: string): string {
  const baseDir = path.join(
    dshHome ?? path.join(os.tmpdir(), "dsh-cad"),
    "cache",
    "renders",
  );
  fs.mkdirSync(baseDir, { recursive: true });
  const stem = path
    .basename(sourceFile)
    .replace(/\.[^.]+$/u, "")
    .replace(/[^\w.-]+/g, "_");
  return path.join(
    baseDir,
    `${stem || "drawing"}-${randomUUID().slice(0, 8)}.png`,
  );
}

export function createDeliverTools(
  deps: DeliverToolsDeps,
): DshToolDefinition[] {
  const {
    cliRunner,
    dshHome,
    getSettings,
    resolveActiveFile,
    resolveSessionCwd,
    onPreviewArtifact,
  } = deps;

  const renderTool: DshToolDefinition = {
    name: "cad_render",
    description:
      "Render a high-resolution PNG of a CAD drawing, sheet frame, world bbox, or entity handle crop with layer controls and redline markups for visual verification via read_image (omit 'file' for active sidebar drawing; omit 'out' to auto-save).",
    parameters: RenderParamsSchema,
    output: {
      schema: RenderOutputSchema,
      render(_args, value) {
        return renderPngOutput(value as CliRenderResult);
      },
      presentationMeta(args, value) {
        const input = args as RenderTarget;
        const res = value as CliRenderResult & { source_file?: string };
        const sourcePath = res.source_file ?? input.file;
        const previewArtifact = renderArtifact(
          { ...input, file: sourcePath },
          res,
        );
        return buildPresentationMeta({
          tool: "cad_render",
          title: `Render ${shortFileName(sourcePath ?? res.out_path)}`,
          kpiLine: `${res.width}×${res.height} PNG · ${formatBytes(res.bytes)} · ${res.theme}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath,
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
      const sessionCwd = await resolveSessionCwd?.(exec);
      const file = resolveDrawingFileInput(
        input.file,
        resolveActiveFile,
        exec,
        sessionCwd,
      );
      const outPath = input.out
        ? resolvePathWithCwd(input.out, sessionCwd)
        : defaultRenderOutputPath(file, dshHome);
      const settings = getSettings();
      const result = await withResolvedMarkup(
        input.markupJson,
        sessionCwd,
        (markupPath) => {
          const args = [
            "render",
            file,
            "--out",
            outPath,
            "--theme",
            input.theme ?? settings.defaultRenderTheme,
          ];
          if (input.width !== undefined)
            args.push("--width", String(input.width));
          if (input.height !== undefined)
            args.push("--height", String(input.height));
          if (input.sheet !== undefined)
            args.push("--sheet", String(input.sheet));
          if (input.bbox) args.push("--bbox", formatBboxFlag(input.bbox));
          if (input.handle) args.push("--handle", handleArg(input.handle));
          if (input.padRatio !== undefined) {
            args.push("--pad-ratio", String(input.padRatio));
          }
          for (const layer of input.showLayers ?? [])
            args.push("--show-layer", layer);
          for (const layer of input.hideLayers ?? [])
            args.push("--hide-layer", layer);
          for (const layer of input.dimLayers ?? [])
            args.push("--dim-layer", layer);
          if (markupPath) args.push("--markup-json", markupPath);
          if (input.layout) args.push("--layout", input.layout);
          return cliRunner.runJson<CliRenderResult>(args, {
            signal: exec?.signal,
            cwd: sessionCwd,
          });
        },
      );
      onPreviewArtifact?.(
        renderArtifact({ ...input, file }, result),
        extractExecSessionId(exec),
      );
      return { ...result, source_file: file };
    },
  };

  const exportPdfTool: DshToolDefinition = {
    name: "cad_export_pdf",
    description:
      "Export a true-vector PDF (0 raster images) from a DWG/DXF CAD drawing with all/sheets/view pagination, paper/mono/color styles, layer filters, and world-coordinate redline markups (omit 'file' to target the active sidebar drawing).",
    parameters: ExportPdfParamsSchema,
    output: {
      schema: ExportPdfOutputSchema,
      render(_args, value) {
        return renderExportPdfOutput(value as CliExportPdfResult);
      },
      presentationMeta(args, value) {
        const input = args as { file?: string; layout?: string };
        const res = value as CliExportPdfResult & { source_file?: string };
        const sourcePath = res.source_file ?? input.file;
        const deepLinkUri = tryBuildDeepLink({
          path: sourcePath,
          layout: input.layout,
        });
        const previewArtifact: PreviewArtifact = {
          kind: "pdf",
          title: shortFileName(res.out_path),
          filePath: res.out_path,
          sourceDrawing: sourcePath,
          bytes: res.bytes,
          pages: res.pages,
          rasterImages: res.raster_images,
          deepLinkUri,
          updatedAt: new Date().toISOString(),
        };
        return buildPresentationMeta({
          tool: "cad_export_pdf",
          title: `PDF · ${shortFileName(res.out_path)}`,
          kpiLine: `${res.pages} pages · ${formatBytes(res.bytes)} · ${res.raster_images} raster · ${res.color}`,
          elapsedMs: res.elapsed_ms,
          diagnostics: res.diagnostics,
          sourcePath,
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
      const sessionCwd = await resolveSessionCwd?.(exec);
      const file = resolveDrawingFileInput(
        input.file,
        resolveActiveFile,
        exec,
        sessionCwd,
      );
      const outPath = resolvePathWithCwd(input.out, sessionCwd);
      const settings = getSettings();
      const result = await withResolvedMarkup(
        input.markupJson,
        sessionCwd,
        (markupPath) => {
          const args = [
            "export-pdf",
            file,
            "--out",
            outPath,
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
          if (markupPath) args.push("--markup-json", markupPath);
          if (input.layout) args.push("--layout", input.layout);
          return cliRunner.runJson<CliExportPdfResult>(args, {
            signal: exec?.signal,
            cwd: sessionCwd,
          });
        },
      );
      onPreviewArtifact?.(
        {
          kind: "pdf",
          title: shortFileName(result.out_path),
          filePath: result.out_path,
          sourceDrawing: file,
          bytes: result.bytes,
          pages: result.pages,
          rasterImages: result.raster_images,
          deepLinkUri: tryBuildDeepLink({
            path: file,
            layout: input.layout,
          }),
          updatedAt: new Date().toISOString(),
        },
        extractExecSessionId(exec),
      );
      return { ...result, source_file: file };
    },
  };

  const exportTableTool: DshToolDefinition = {
    name: "cad_export_table",
    description:
      "Export CAD measurement or engineering takeoff records to an Excel workbook (.xlsx) or UTF-8 CSV file.",
    parameters: ExportTableParamsSchema,
    output: {
      schema: ExportTableOutputSchema,
      render(_args, value) {
        return renderExportTableOutput(value as CliExportTableResult);
      },
      presentationMeta(_args, value) {
        const res = value as CliExportTableResult;
        return buildPresentationMeta({
          tool: "cad_export_table",
          title: `Table · ${shortFileName(res.out_path)}`,
          kpiLine: `${res.record_count} records · ${res.format.toUpperCase()} · ${formatBytes(res.bytes)}`,
          elapsedMs: res.elapsed_ms,
          details: [
            { label: "Output", value: res.out_path },
            ...Object.entries(res.totals)
              .slice(0, 5)
              .map(([key, total]) => ({
                label: key,
                value: JSON.stringify(total),
              })),
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(ExportTableInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const outPath = resolvePathWithCwd(input.out, sessionCwd);
      const run = (inputPath: string) => {
        const args = [
          "export-table",
          "--input-json",
          inputPath,
          "--out",
          outPath,
          "--format",
          input.format ?? "xlsx",
        ];
        return cliRunner.runJson<CliExportTableResult>(args, {
          signal: exec?.signal,
          includeFontDirs: false,
          cwd: sessionCwd,
        });
      };
      if (input.inputJson) {
        return run(resolvePathWithCwd(input.inputJson, sessionCwd));
      }
      return withJsonFile("records.json", JSON.stringify(input.records), run);
    },
  };

  return [renderTool, exportPdfTool, exportTableTool];
}

function handleArg(handle: string): string {
  return handle.trim();
}
