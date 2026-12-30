import {
  BoundsOutputSchema,
  DiagnosticsOutputSchema,
} from "./output-schemas.ts";

export const RenderOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: [
    "out_path",
    "width",
    "height",
    "bytes",
    "theme",
    "viewport_bounds",
  ],
  properties: {
    source_file: { type: "string" },
    out_path: { type: "string" },
    width: { type: "integer" },
    height: { type: "integer" },
    bytes: { type: "integer" },
    theme: { type: "string", enum: ["dark", "light"] },
    viewport_bounds: BoundsOutputSchema,
    entity_count: { type: "integer" },
    segment_count: { type: "integer" },
    diagnostics: DiagnosticsOutputSchema,
  },
};

export const ExportPdfOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["out_path", "bytes", "pages", "mode", "color", "raster_images"],
  properties: {
    source_file: { type: "string" },
    out_path: { type: "string" },
    bytes: { type: "integer" },
    pages: { type: "integer" },
    mode: { type: "string", enum: ["all", "sheets", "view"] },
    color: { type: "string", enum: ["paper", "mono", "color"] },
    raster_images: { type: "integer" },
    diagnostics: DiagnosticsOutputSchema,
  },
};

export const ExportTableOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["out_path", "format", "bytes", "record_count", "totals"],
  properties: {
    out_path: { type: "string" },
    format: { type: "string", enum: ["xlsx", "csv"] },
    bytes: { type: "integer" },
    record_count: { type: "integer" },
    columns: { type: "array", items: { type: "string" } },
    sheet_names: { type: "array", items: { type: "string" } },
    totals: { type: "object", additionalProperties: true },
  },
};

export const BatchOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["mode", "action"],
  properties: {
    mode: { type: "string", enum: ["foreground", "background"] },
    action: {
      type: "string",
      enum: ["inspect", "search", "sheets", "export-pdf"],
    },
    jobId: { type: "string" },
    total_files: { type: "integer" },
    succeeded: { type: "integer" },
    failed: { type: "integer" },
    items: {
      type: "array",
      items: { type: "object", additionalProperties: true },
    },
    errors: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        properties: {
          file: { type: "string" },
          code: { type: "string" },
          message: { type: "string" },
        },
      },
    },
  },
};

export const OpenDesktopOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["installed", "launched", "uri", "installUrl"],
  properties: {
    source_path: { type: "string" },
    installed: { type: "boolean" },
    launched: { type: "boolean" },
    uri: { type: "string" },
    installUrl: { type: "string" },
    installPrompt: { type: "string" },
  },
};
