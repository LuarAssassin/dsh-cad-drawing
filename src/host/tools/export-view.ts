import type {
  CliBatchResult,
  CliExportPdfResult,
  CliExportTableResult,
  CliRenderResult,
  CliTableTotalValue,
} from "../../shared/cli-types.ts";
import type {
  AssetTokenDescriptor,
  ContentBlock,
  DshImageAttachmentRef,
  PreviewArtifact,
  ToolPresentationMeta,
} from "../../shared/types.ts";
import * as path from "node:path";
import {
  arrSchema,
  ASSET_TOKEN_SCHEMA,
  BOOL_S,
  BOUNDS_OUTPUT_SCHEMA,
  buildSafeDeepLink,
  DIAGNOSTICS_OUTPUT_SCHEMA,
  fmtBytes,
  formatDiagnosticsLine,
  IMAGE_ATTACHMENT_SCHEMA,
  INT_S,
  nullableSchema,
  NUM_S,
  objSchema,
  STR_S,
  toMetaRecord,
  toPresentationWarning,
} from "./shared.ts";

export type CadExportOutput =
  | ({
      kind: "render";
      source_file: string;
      asset: AssetTokenDescriptor;
      image_attachment: DshImageAttachmentRef | null;
    } & CliRenderResult)
  | ({
      kind: "pdf";
      source_file: string;
      asset: AssetTokenDescriptor;
      presented: boolean;
    } & CliExportPdfResult)
  | ({
      kind: "table";
      source_file: string | null;
      asset: AssetTokenDescriptor;
      presented: boolean;
    } & CliExportTableResult<CliTableTotalValue>)
  | ({ kind: "batch"; job_id: string | null } & CliBatchResult);

const RENDER_REQ = [
  "kind",
  "source_file",
  "ok",
  "schema_version",
  "elapsed_ms",
  "out_path",
  "width",
  "height",
  "bytes",
  "theme",
  "viewport_bounds",
  "entity_count",
  "segment_count",
  "diagnostics",
  "asset",
  "image_attachment",
] as const;

const PDF_REQ = [
  "kind",
  "source_file",
  "ok",
  "schema_version",
  "elapsed_ms",
  "out_path",
  "bytes",
  "pages",
  "mode",
  "color",
  "raster_images",
  "diagnostics",
  "asset",
  "presented",
] as const;

const TABLE_REQ = [
  "kind",
  "source_file",
  "ok",
  "schema_version",
  "elapsed_ms",
  "out_path",
  "format",
  "bytes",
  "record_count",
  "totals",
  "asset",
  "presented",
] as const;

const BATCH_REQ = [
  "kind",
  "job_id",
  "ok",
  "schema_version",
  "elapsed_ms",
  "action",
  "total_files",
  "succeeded",
  "failed",
  "items",
  "errors",
] as const;

export const EXPORT_OUTPUT_SCHEMA: Record<string, unknown> = {
  oneOf: [
    objSchema(RENDER_REQ, {
      kind: { type: "string", const: "render" },
      source_file: STR_S,
      ok: BOOL_S,
      schema_version: INT_S,
      elapsed_ms: NUM_S,
      id: { oneOf: [INT_S, STR_S] },
      doc_rev: INT_S,
      binary_length: INT_S,
      out_path: STR_S,
      width: INT_S,
      height: INT_S,
      bytes: INT_S,
      theme: { type: "string", enum: ["dark", "light"] },
      viewport_bounds: BOUNDS_OUTPUT_SCHEMA,
      entity_count: INT_S,
      segment_count: INT_S,
      adapter_kind: STR_S,
      diagnostics: DIAGNOSTICS_OUTPUT_SCHEMA,
      asset: ASSET_TOKEN_SCHEMA,
      image_attachment: nullableSchema(IMAGE_ATTACHMENT_SCHEMA),
    }),
    objSchema(PDF_REQ, {
      kind: { type: "string", const: "pdf" },
      source_file: STR_S,
      ok: BOOL_S,
      schema_version: INT_S,
      elapsed_ms: NUM_S,
      id: { oneOf: [INT_S, STR_S] },
      doc_rev: INT_S,
      binary_length: INT_S,
      out_path: STR_S,
      bytes: INT_S,
      pages: INT_S,
      mode: { type: "string", enum: ["all", "sheets", "view"] },
      color: { type: "string", enum: ["paper", "mono", "color"] },
      raster_images: INT_S,
      diagnostics: DIAGNOSTICS_OUTPUT_SCHEMA,
      asset: ASSET_TOKEN_SCHEMA,
      presented: BOOL_S,
    }),
    objSchema(TABLE_REQ, {
      kind: { type: "string", const: "table" },
      source_file: nullableSchema(STR_S),
      ok: BOOL_S,
      schema_version: INT_S,
      elapsed_ms: NUM_S,
      out_path: STR_S,
      format: { type: "string", enum: ["xlsx", "csv"] },
      bytes: INT_S,
      record_count: INT_S,
      columns: arrSchema(STR_S),
      sheet_names: arrSchema(STR_S),
      totals: objSchema([], {}, true),
      asset: ASSET_TOKEN_SCHEMA,
      presented: BOOL_S,
    }),
    objSchema(BATCH_REQ, {
      kind: { type: "string", const: "batch" },
      job_id: nullableSchema(STR_S),
      ok: BOOL_S,
      schema_version: INT_S,
      elapsed_ms: NUM_S,
      action: {
        type: "string",
        enum: ["inspect", "search", "sheets", "export-pdf"],
      },
      total_files: INT_S,
      succeeded: INT_S,
      failed: INT_S,
      items: arrSchema(objSchema([], {}, true)),
      errors: arrSchema(
        objSchema(["file", "code", "message"], {
          file: STR_S,
          code: STR_S,
          message: STR_S,
        }),
      ),
    }),
  ],
};

export function renderExportBlocks(out: CadExportOutput): ContentBlock[] {
  if (out.kind === "render") {
    const warn = formatDiagnosticsLine(out.diagnostics);
    const text = [
      `CAD Render (${out.width}×${out.height}, ${fmtBytes(out.bytes)}, theme=${out.theme}): ${out.out_path}`,
      `Source: ${out.source_file} | Entities: ${out.entity_count} | Segments: ${out.segment_count}`,
      ...(warn ? [warn] : []),
    ].join("\n");
    const blocks: ContentBlock[] = [{ type: "text", text }];
    if (out.image_attachment)
      blocks.push({ type: "image", attachment: out.image_attachment });
    return blocks;
  }
  if (out.kind === "pdf") {
    const warn = formatDiagnosticsLine(out.diagnostics);
    return [
      {
        type: "text",
        text: [
          `CAD Vector PDF (${out.pages} page(s), ${fmtBytes(out.bytes)}, mode=${out.mode}, color=${out.color}, raster_images=${out.raster_images}): ${out.out_path}`,
          `Source: ${out.source_file}`,
          ...(warn ? [warn] : []),
        ].join("\n"),
      },
    ];
  }
  if (out.kind === "table") {
    const totalEntries = Object.entries(out.totals).slice(0, 12);
    const totalsText =
      totalEntries.length > 0
        ? `\nTotals: ${totalEntries
            .map(([k, v]) =>
              typeof v === "number"
                ? `${k}=${v}`
                : `${k}(count=${v.count}, len=${v.length}, area=${v.area})`,
            )
            .join("; ")}`
        : "";
    return [
      {
        type: "text",
        text: `CAD Table (${out.format.toUpperCase()}, ${out.record_count} row(s), ${fmtBytes(out.bytes)}): ${out.out_path}${out.columns?.length ? `\nColumns: ${out.columns.join(", ")}` : ""}${totalsText}`,
      },
    ];
  }
  if (
    out.job_id &&
    out.succeeded === 0 &&
    out.failed === 0 &&
    out.items.length === 0
  ) {
    return [
      {
        type: "text",
        text: `CAD Batch (${out.action}) started in background: job=${out.job_id} (${out.total_files} target(s))`,
      },
    ];
  }
  const batchLines = [
    `CAD Batch (${out.action}): ${out.succeeded}/${out.total_files} succeeded, ${out.failed} failed${out.job_id ? ` (job=${out.job_id})` : ""}`,
  ];
  for (const item of out.items.slice(0, 15)) {
    const fileLabel = typeof item.file === "string" ? item.file : "";
    const outLabel =
      typeof item.out_path === "string" ? ` -> ${item.out_path}` : "";
    if (fileLabel) batchLines.push(`  [OK] ${fileLabel}${outLabel}`);
  }
  for (const err of out.errors.slice(0, 10)) {
    batchLines.push(`  [ERR] ${err.file} (${err.code}): ${err.message}`);
  }
  return [{ type: "text", text: batchLines.join("\n") }];
}

export function buildExportPresentationMeta(
  out: CadExportOutput,
): Record<string, unknown> {
  if (out.kind === "render") {
    const warning = toPresentationWarning(out.diagnostics);
    const previewArtifact: PreviewArtifact = {
      kind: "render",
      title: path.basename(out.source_file),
      filePath: out.out_path,
      sourceDrawing: out.source_file,
      assetToken: out.asset.token,
      assetRoute: out.asset.route,
      width: out.width,
      height: out.height,
      bytes: out.bytes,
      theme: out.theme,
      viewportBounds: out.viewport_bounds,
      entityCount: out.entity_count,
      elapsedMs: out.elapsed_ms,
      ...(warning ? { warning } : {}),
      deepLinkUri: buildSafeDeepLink({ path: out.source_file }),
      updatedAt: new Date().toISOString(),
    };
    const meta: ToolPresentationMeta = {
      tool: "cad_export",
      title: `Render · ${path.basename(out.source_file)}`,
      kpiLine: `${out.width}×${out.height} · ${fmtBytes(out.bytes)} · ${out.entity_count} entities`,
      elapsedMs: out.elapsed_ms,
      ...(warning ? { warning } : {}),
      details: [
        { label: "PNG", value: out.out_path },
        { label: "Source", value: out.source_file },
      ],
      previewArtifact,
      sourcePath: out.source_file,
      deepLinkUri: previewArtifact.deepLinkUri,
    };
    return toMetaRecord(meta);
  }
  if (out.kind === "pdf") {
    const warning = toPresentationWarning(out.diagnostics);
    const meta: ToolPresentationMeta = {
      tool: "cad_export",
      title: `Vector PDF · ${path.basename(out.out_path)}`,
      kpiLine: `${out.pages} page(s) · ${fmtBytes(out.bytes)} · 0 raster images`,
      elapsedMs: out.elapsed_ms,
      ...(warning ? { warning } : {}),
      details: [
        { label: "PDF", value: out.out_path },
        { label: "Source", value: out.source_file },
      ],
      sourcePath: out.source_file,
      deepLinkUri: buildSafeDeepLink({ path: out.source_file }),
    };
    return toMetaRecord(meta);
  }
  if (out.kind === "table") {
    const meta: ToolPresentationMeta = {
      tool: "cad_export",
      title: `Table (${out.format.toUpperCase()}) · ${path.basename(out.out_path)}`,
      kpiLine: `${out.record_count} row(s) · ${fmtBytes(out.bytes)}`,
      elapsedMs: out.elapsed_ms,
      details: [{ label: "Output", value: out.out_path }],
      ...(out.source_file ? { sourcePath: out.source_file } : {}),
    };
    return toMetaRecord(meta);
  }
  const meta: ToolPresentationMeta = {
    tool: "cad_export",
    title: `Batch (${out.action})`,
    kpiLine: `${out.succeeded}/${out.total_files} succeeded · ${out.failed} failed`,
    elapsedMs: out.elapsed_ms,
    details: out.job_id ? [{ label: "Job", value: out.job_id }] : [],
  };
  return toMetaRecord(meta);
}
