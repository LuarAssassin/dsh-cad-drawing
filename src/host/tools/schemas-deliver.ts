import { z } from "zod";
import {
  bboxTupleSchema,
  hexHandleSchema,
  nonEmptyString,
  nonNegativeInt,
} from "./schemas-read.ts";

export const RenderInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  out: nonEmptyString.optional(),
  theme: z.enum(["dark", "light"]).optional(),
  width: z.number().int().min(64).max(16384).optional(),
  height: z.number().int().min(64).max(16384).optional(),
  sheet: nonNegativeInt.optional(),
  bbox: bboxTupleSchema.optional(),
  handle: hexHandleSchema.optional(),
  padRatio: z.number().finite().min(0).max(5).optional(),
  showLayers: z.array(nonEmptyString).optional(),
  hideLayers: z.array(nonEmptyString).optional(),
  dimLayers: z.array(nonEmptyString).optional(),
  markupJson: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
});

export const ExportPdfInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  out: nonEmptyString,
  mode: z.enum(["all", "sheets", "view"]).optional(),
  color: z.enum(["paper", "mono", "color"]).optional(),
  bbox: bboxTupleSchema.optional(),
  showLayers: z.array(nonEmptyString).optional(),
  hideLayers: z.array(nonEmptyString).optional(),
  dimLayers: z.array(nonEmptyString).optional(),
  markupJson: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
});

export const ExportTableInputZod = z
  .strictObject({
    inputJson: nonEmptyString.optional(),
    records: z.array(z.record(z.string(), z.unknown())).optional(),
    out: nonEmptyString,
    format: z.enum(["xlsx", "csv"]).optional(),
  })
  .refine(
    (data) => Boolean(data.inputJson) || Boolean(data.records),
    "Either inputJson file path or inline records array must be provided",
  );

export const BatchInputZod = z
  .strictObject({
    targets: z.array(nonEmptyString).min(1),
    action: z.enum(["inspect", "search", "sheets", "export-pdf"]),
    query: nonEmptyString.optional(),
    regex: z.boolean().optional(),
    outDir: nonEmptyString.optional(),
    color: z.enum(["paper", "mono", "color"]).optional(),
    mode: z.enum(["all", "sheets"]).optional(),
    maxFiles: z.number().int().min(1).max(2000).optional(),
    runInBackground: z.boolean().optional(),
  })
  .refine(
    (data) => data.action !== "search" || Boolean(data.query),
    "query is required when batch action is search",
  )
  .refine(
    (data) => data.action !== "export-pdf" || Boolean(data.outDir),
    "outDir is required when batch action is export-pdf",
  );

export const OpenInputZod = z.strictObject({
  path: nonEmptyString.optional(),
  file: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
  sheet: nonNegativeInt.optional(),
  handle: hexHandleSchema.optional(),
});

const ACTIVE_DRAWING_DESC =
  "Path to a local DWG or DXF CAD drawing (absolute or relative to the session working directory). Omit to target the drawing currently open in the DSH right-sidebar viewer.";

export const RenderParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: { type: "string", description: ACTIVE_DRAWING_DESC },
    out: {
      type: "string",
      description:
        "Optional local output PNG path. Omit to save automatically to the session render cache.",
    },
    theme: {
      type: "string",
      enum: ["dark", "light"],
      description: "Blueprint dark or paper light rendering theme.",
    },
    width: { type: "integer", description: "Output PNG width in pixels." },
    height: { type: "integer", description: "Output PNG height in pixels." },
    sheet: {
      type: "integer",
      description: "Optional 0-based sheet index crop.",
    },
    bbox: {
      type: "array",
      items: { type: "number" },
      description: "Optional world bbox [min_x, min_y, max_x, max_y] crop.",
    },
    handle: {
      type: "string",
      description: "Optional hex entity handle to frame and highlight.",
    },
    padRatio: {
      type: "number",
      description: "Padding ratio around handle crop (default 0.35).",
      default: 0.35,
    },
    showLayers: {
      type: "array",
      items: { type: "string" },
      description: "Show only these layers (hide others).",
    },
    hideLayers: {
      type: "array",
      items: { type: "string" },
      description: "Layers to hide.",
    },
    dimLayers: {
      type: "array",
      items: { type: "string" },
      description: "Layers to dim for background context.",
    },
    markupJson: {
      type: "string",
      description: "Optional path to world-coordinate markup JSON.",
    },
    layout: { type: "string", description: "Optional layout name." },
  },
};

export const ExportPdfParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["out"],
  properties: {
    file: { type: "string", description: ACTIVE_DRAWING_DESC },
    out: { type: "string", description: "Local output PDF path." },
    mode: {
      type: "string",
      enum: ["all", "sheets", "view"],
      description: "PDF pagination mode: all, sheets, or view.",
      default: "all",
    },
    color: {
      type: "string",
      enum: ["paper", "mono", "color"],
      description: "PDF color style: paper, mono, or color.",
    },
    bbox: {
      type: "array",
      items: { type: "number" },
      description: "Optional view bbox [min_x, min_y, max_x, max_y].",
    },
    showLayers: {
      type: "array",
      items: { type: "string" },
      description: "Show only these layers.",
    },
    hideLayers: {
      type: "array",
      items: { type: "string" },
      description: "Layers to hide.",
    },
    dimLayers: {
      type: "array",
      items: { type: "string" },
      description: "Layers to dim.",
    },
    markupJson: {
      type: "string",
      description:
        "Optional path to world-coordinate markup JSON (cloud/arrow/text).",
    },
    layout: { type: "string", description: "Optional layout name." },
  },
};

export const ExportTableParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["out"],
  properties: {
    inputJson: {
      type: "string",
      description: "Path to JSON file containing measurement/summary records.",
    },
    records: {
      type: "array",
      items: { type: "object", additionalProperties: true },
      description:
        "Optional inline records array (used when inputJson is omitted).",
    },
    out: {
      type: "string",
      description: "Local output .xlsx or .csv file path.",
    },
    format: {
      type: "string",
      enum: ["xlsx", "csv"],
      description: "Output table format (default xlsx).",
      default: "xlsx",
    },
  },
};

export const BatchParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["targets", "action"],
  properties: {
    targets: {
      type: "array",
      items: { type: "string" },
      description: "List of directories or CAD files to process read-only.",
    },
    action: {
      type: "string",
      enum: ["inspect", "search", "sheets", "export-pdf"],
      description: "Batch operation to execute on each discovered drawing.",
    },
    query: {
      type: "string",
      description: "Search text or regex (required for search action).",
    },
    regex: {
      type: "boolean",
      description: "Treat query as regular expression.",
      default: false,
    },
    outDir: {
      type: "string",
      description: "Output directory (required for export-pdf action).",
    },
    color: {
      type: "string",
      enum: ["paper", "mono", "color"],
      description: "PDF color style for export-pdf batch.",
    },
    mode: {
      type: "string",
      enum: ["all", "sheets"],
      description: "PDF pagination mode for export-pdf batch.",
    },
    maxFiles: {
      type: "integer",
      description: "Maximum files to process (default 200).",
      default: 200,
    },
    runInBackground: {
      type: "boolean",
      description: "Run via DSH background jobs service when available.",
      default: false,
    },
  },
};

export const OpenParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: {
      type: "string",
      description: ACTIVE_DRAWING_DESC,
    },
    layout: { type: "string", description: "Optional layout name to focus." },
    sheet: {
      type: "integer",
      description: "Optional 0-based sheet index to focus.",
    },
    handle: {
      type: "string",
      description: "Optional hex entity handle to center and highlight.",
    },
  },
};
