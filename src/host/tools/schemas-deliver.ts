import { z } from "zod";
import { ToolMarksArrayZod, ToolMarksJsonSchema } from "../markup-input.ts";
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
  marks: ToolMarksArrayZod.optional(),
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
  marks: ToolMarksArrayZod.optional(),
  markupJson: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
});

const tableRowZod = z.record(z.string(), z.unknown());

export const TableSheetInputZod = z.strictObject({
  name: nonEmptyString.optional(),
  records: z.array(tableRowZod).min(1),
  columns: z.array(nonEmptyString).optional(),
});

export const ExportTableInputZod = z
  .strictObject({
    inputJson: nonEmptyString.optional(),
    records: z.array(tableRowZod).optional(),
    sheets: z.array(TableSheetInputZod).min(1).optional(),
    columns: z.array(nonEmptyString).optional(),
    out: nonEmptyString,
    format: z.enum(["xlsx", "csv"]).optional(),
  })
  .refine(
    (data) =>
      Boolean(data.inputJson) ||
      Boolean(data.records && data.records.length > 0) ||
      Boolean(data.sheets && data.sheets.length > 0),
    "Provide non-empty inline 'records', 'sheets', or an 'inputJson' file path",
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
    marks: ToolMarksJsonSchema,
    markupJson: {
      type: "string",
      description:
        "Optional JSON file path or JSON string containing world-coordinate markups (prefer inline 'marks' array).",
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
    marks: ToolMarksJsonSchema,
    markupJson: {
      type: "string",
      description:
        "Optional JSON file path or JSON string containing world-coordinate markups (prefer inline 'marks' array).",
    },
    layout: { type: "string", description: "Optional layout name." },
  },
};

export const ExportTableParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["out"],
  properties: {
    records: {
      type: "array",
      items: { type: "object", additionalProperties: true },
      description:
        "Inline array of row objects for any CAD schedule, BOM, quantity takeoff, or measurement table (each object's keys become columns; numbers are typed and summed automatically).",
    },
    sheets: {
      type: "array",
      description:
        "Optional multi-worksheet table definition for .xlsx workbooks (each item has { name, records, columns? }).",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["records"],
        properties: {
          name: { type: "string", description: "Worksheet tab title." },
          records: {
            type: "array",
            items: { type: "object", additionalProperties: true },
            description: "Row objects for this worksheet.",
          },
          columns: {
            type: "array",
            items: { type: "string" },
            description: "Optional explicit column key order.",
          },
        },
      },
    },
    columns: {
      type: "array",
      items: { type: "string" },
      description: "Optional explicit column key order for inline 'records'.",
    },
    inputJson: {
      type: "string",
      description:
        "Optional path to a JSON file containing a records array [...] or { records } / { sheets }.",
    },
    out: {
      type: "string",
      description: "Local output .xlsx or .csv file path.",
    },
    format: {
      type: "string",
      enum: ["xlsx", "csv"],
      description:
        "Output table format (defaults to 'csv' for .csv paths, otherwise 'xlsx').",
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
