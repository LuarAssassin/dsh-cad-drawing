import type { DshToolDefinition } from "../../shared/types.ts";
import type { CadExportOutput } from "./export-view.ts";
import type { CadToolDeps } from "./shared.ts";
import * as path from "node:path";
import { z } from "zod";
import { ledgerAnnotationsToViewerMarkups } from "../../shared/types.ts";
import {
  normalizeMarksInput,
  ToolMarksArrayZod,
  ToolMarksJsonSchema,
} from "../bridge/markup-input.ts";
import {
  assertLocalExecutionHost,
  resolvePathWithCwd,
} from "../bridge/session-cwd.ts";
import {
  tryPresentDeliverable,
  trySavePngAttachment,
} from "../exporters/host-integrations.ts";
import { assertSafeDeliverableOutPath } from "../workspace/dsh-cad-store.ts";
import {
  executeBatchExport,
  executeTableExport,
} from "./export-table-batch.ts";
import {
  buildExportPresentationMeta,
  EXPORT_OUTPUT_SCHEMA,
  renderExportBlocks,
} from "./export-view.ts";
import {
  arrSchema,
  BBOX_PARAM_SCHEMA,
  BOOL_S,
  enforceLosslessToolBoundary,
  FILE_PARAM_SCHEMA,
  HexHandleZod,
  INT_S,
  LayerNamesZod,
  LAYOUT_PARAM_SCHEMA,
  NUM_S,
  objSchema,
  parseToolInput,
  resolveToolDrawing,
  STR_S,
  WorldBboxZod,
} from "./shared.ts";

const TableSheetZod = z.strictObject({
  name: z.string().trim().min(1).max(64).optional(),
  columns: z.array(z.string().trim().min(1)).optional(),
  records: z.array(z.record(z.string(), z.unknown())).min(1),
});

const ExportInputZod = z.strictObject({
  kind: z.enum(["render", "pdf", "table", "batch"]),
  file: z.string().trim().min(1).optional(),
  layout: z.string().trim().min(1).optional(),
  out: z.string().trim().min(1).optional(),
  sheet: z.number().int().min(0).optional(),
  bbox: WorldBboxZod.optional(),
  handle: HexHandleZod.optional(),
  padRatio: z.number().finite().min(0).max(5).optional(),
  width: z.number().int().min(128).max(4096).optional(),
  height: z.number().int().min(128).max(4096).optional(),
  theme: z.enum(["dark", "light"]).optional(),
  mode: z.enum(["all", "sheets", "view"]).optional(),
  color: z.enum(["paper", "mono", "color"]).optional(),
  hideLayers: LayerNamesZod.optional(),
  dimLayers: LayerNamesZod.optional(),
  marks: ToolMarksArrayZod.optional(),
  markupJson: z.string().trim().min(1).optional(),
  includeLedgerMarks: z.boolean().optional(),
  format: z.enum(["xlsx", "csv"]).optional(),
  records: z.array(z.record(z.string(), z.unknown())).optional(),
  sheets: z.array(TableSheetZod).max(32).optional(),
  columns: z.array(z.string().trim().min(1)).optional(),
  inputJson: z.string().trim().min(1).optional(),
  fromLedger: z
    .enum(["measurements", "annotations", "issues", "all"])
    .optional(),
  targets: z.array(z.string().trim().min(1)).min(1).max(200).optional(),
  batchAction: z.enum(["inspect", "search", "sheets", "export-pdf"]).optional(),
  query: z.string().trim().min(1).optional(),
  regex: z.boolean().optional(),
  outDir: z.string().trim().min(1).optional(),
  maxFiles: z.number().int().min(1).max(5000).optional(),
  runInBackground: z.boolean().optional(),
});

type ExportInput = z.infer<typeof ExportInputZod>;

export function createCadExportTool(deps: CadToolDeps): DshToolDefinition {
  return enforceLosslessToolBoundary<ExportInput, CadExportOutput>({
    name: "cad_export",
    description:
      "Deliver CAD engineering outputs across 4 modes (`kind`): `'render'` (local sheet/bbox/handle cropped PNG with same-turn multimodal image attachment), `'pdf'` (0-bitmap vector PDF with redlines), `'table'` (pure-Node `.xlsx`/`.csv` BOM, takeoff, or ledger tables), or `'batch'` (directory-level multi-drawing batch).",
    parameters: objSchema(["kind"], {
      kind: {
        type: "string",
        enum: ["render", "pdf", "table", "batch"],
        description: "Deliverable kind ('render', 'pdf', 'table', or 'batch').",
      },
      file: FILE_PARAM_SCHEMA,
      layout: LAYOUT_PARAM_SCHEMA,
      out: {
        type: "string",
        description:
          "Optional output file path (defaults into `.dsh-cad/renders/` or `.dsh-cad/exports/`).",
      },
      sheet: { type: "integer", description: "Zero-based sheet index." },
      bbox: BBOX_PARAM_SCHEMA,
      handle: {
        type: "string",
        description: "Hexadecimal entity handle to crop around.",
      },
      padRatio: NUM_S,
      width: INT_S,
      height: INT_S,
      theme: { type: "string", enum: ["dark", "light"] },
      mode: { type: "string", enum: ["all", "sheets", "view"] },
      color: { type: "string", enum: ["paper", "mono", "color"] },
      hideLayers: arrSchema(STR_S),
      dimLayers: arrSchema(STR_S),
      marks: ToolMarksJsonSchema,
      markupJson: STR_S,
      includeLedgerMarks: BOOL_S,
      format: { type: "string", enum: ["xlsx", "csv"] },
      records: arrSchema(objSchema([], {}, true)),
      sheets: arrSchema(
        objSchema(["records"], {
          name: STR_S,
          columns: arrSchema(STR_S),
          records: arrSchema(objSchema([], {}, true)),
        }),
      ),
      columns: arrSchema(STR_S),
      inputJson: STR_S,
      fromLedger: {
        type: "string",
        enum: ["measurements", "annotations", "issues", "all"],
      },
      targets: arrSchema(STR_S, "For `kind='batch'`, files or directories."),
      batchAction: {
        type: "string",
        enum: ["inspect", "search", "sheets", "export-pdf"],
      },
      query: STR_S,
      regex: BOOL_S,
      outDir: STR_S,
      maxFiles: INT_S,
      runInBackground: BOOL_S,
    }),
    output: {
      schema: EXPORT_OUTPUT_SCHEMA,
      render: (_args, out) => renderExportBlocks(out),
      presentationMeta: (_args, out) => buildExportPresentationMeta(out),
    },
    execute: async (rawInput, exec) => {
      assertLocalExecutionHost(exec, deps.ctx);
      const input = parseToolInput(ExportInputZod, rawInput);
      const sessionCwd = await deps.resolveSessionCwd(exec);
      if (input.kind === "batch")
        return executeBatchExport(input, sessionCwd, exec, deps);
      if (input.kind === "table")
        return executeTableExport(input, sessionCwd, exec, deps);

      const { filePath } = await resolveToolDrawing(input.file, exec, deps);
      const explicitMarks = normalizeMarksInput({
        marks: input.marks,
        markupJson: input.markupJson,
        sessionCwd,
        bbox: input.bbox,
      });
      const ledgerMarks =
        input.includeLedgerMarks === false
          ? []
          : ledgerAnnotationsToViewerMarkups(
              deps.workspaceStore.peekLedger(filePath, sessionCwd).annotations,
            );
      const mergedMarks =
        explicitMarks.length > 0
          ? [...ledgerMarks, ...explicitMarks]
          : ledgerMarks;

      if (input.kind === "pdf") {
        const mode = input.mode ?? "all";
        const color = input.color ?? deps.getSettings().defaultPdfColor;
        const outPath = input.out
          ? assertSafeDeliverableOutPath(
              resolvePathWithCwd(input.out, sessionCwd),
              filePath,
            )
          : deps.workspaceStore.allocateDefaultExportPath(
              filePath,
              sessionCwd,
              `${path.parse(filePath).name}-${mode}.pdf`,
            ).outPath;
        const res = await deps.kernel.exportPdf(filePath, {
          layout: input.layout,
          outPath,
          mode,
          color,
          bbox: input.bbox,
          hideLayers: input.hideLayers,
          dimLayers: input.dimLayers,
          marks: mergedMarks,
          cwd: sessionCwd,
          signal: exec?.signal,
        });
        await deps.workspaceStore.recordExportDeliverable({
          sourceDrawingPath: filePath,
          outPath: res.out_path,
          kindLabel: "矢量 PDF",
          metrics: `${res.pages} 页 · 0 位图`,
          sessionCwd,
        });
        const asset = deps.assets.registerFileAsset({
          filePath: res.out_path,
          mediaType: "application/pdf",
          bytes: res.bytes,
        });
        const presented = tryPresentDeliverable({
          ctx: deps.ctx,
          exec,
          filePath: res.out_path,
          description: `CAD Vector PDF (${res.pages} pages, 0 raster images)`,
        });
        return {
          kind: "pdf",
          source_file: filePath,
          asset,
          presented,
          ...res,
        };
      }

      const explicitOut = input.out
        ? assertSafeDeliverableOutPath(
            resolvePathWithCwd(input.out, sessionCwd),
            filePath,
          )
        : undefined;
      const rendered = await deps.kernel.render(filePath, {
        layout: input.layout,
        theme: input.theme ?? deps.getSettings().defaultRenderTheme,
        width: input.width,
        height: input.height,
        sheet: input.sheet,
        bbox: input.bbox,
        handle: input.handle,
        padRatio: input.padRatio,
        hideLayers: input.hideLayers,
        dimLayers: input.dimLayers,
        marks: mergedMarks,
        outPath: explicitOut,
        binaryPng: !explicitOut,
        cwd: sessionCwd,
        signal: exec?.signal,
      });
      let finalOut = explicitOut ?? rendered.data.out_path;
      if (!explicitOut && rendered.png) {
        const stored = await deps.workspaceStore.storeRenderPng({
          sourceDrawingPath: filePath,
          sessionCwd,
          prefix:
            input.handle ??
            (input.sheet !== undefined ? `sheet-${input.sheet}` : "crop"),
          pngBytes: rendered.png,
        });
        finalOut = stored.outPath;
      }
      const asset = deps.assets.registerFileAsset({
        filePath: finalOut,
        mediaType: "image/png",
        bytes: rendered.png?.byteLength ?? rendered.data.bytes,
        width: rendered.data.width,
        height: rendered.data.height,
      });
      const imageAttachment = await trySavePngAttachment({
        ctx: deps.ctx,
        exec,
        pngBytes: rendered.png,
        filePath: finalOut,
      });
      return {
        kind: "render",
        source_file: filePath,
        ...rendered.data,
        out_path: finalOut,
        asset,
        image_attachment: imageAttachment,
      };
    },
  });
}
