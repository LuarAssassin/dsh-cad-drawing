import type { DshToolExecuteContext } from "../../shared/types.ts";
import { z } from "zod";
import { MiaotuPluginError } from "../../shared/types.ts";
import { resolvePathWithCwd } from "../session-cwd.ts";

export const nonEmptyString = z.string().trim().min(1);
export const nonNegativeInt = z.number().int().min(0);
export const hexHandleSchema = z
  .string()
  .trim()
  .regex(/^[0-9A-F]{1,16}$/i, "Handle must be a 1-16 character hex string");

export const bboxTupleSchema = z
  .tuple([z.number(), z.number(), z.number(), z.number()])
  .refine(
    ([minX, minY, maxX, maxY]) =>
      Number.isFinite(minX) &&
      Number.isFinite(minY) &&
      Number.isFinite(maxX) &&
      Number.isFinite(maxY) &&
      minX <= maxX &&
      minY <= maxY,
    "bbox must be [min_x, min_y, max_x, max_y] with finite bounds and min <= max",
  );

export function formatBboxFlag(
  bbox: readonly [number, number, number, number],
): string {
  return `${bbox[0]},${bbox[1]},${bbox[2]},${bbox[3]}`;
}

export function parseToolInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const loc = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      `Invalid tool arguments: ${loc}${issue?.message ?? "validation failed"}`,
    );
  }
  return result.data;
}

export function resolveDrawingFileInput(
  explicitFile: string | undefined,
  resolveActiveFile?: (exec?: DshToolExecuteContext) => string | null,
  exec?: DshToolExecuteContext,
  sessionCwd?: string,
): string {
  const trimmed = explicitFile?.trim();
  if (trimmed) return resolvePathWithCwd(trimmed, sessionCwd);
  const active = resolveActiveFile?.(exec)?.trim();
  if (active) return resolvePathWithCwd(active, sessionCwd);
  throw new MiaotuPluginError(
    "INVALID_ARGS",
    "Invalid tool arguments: file: No CAD drawing is currently open in the DSH sidebar viewer; pass 'file' explicitly or open a drawing first.",
  );
}

export const ViewerInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
  sheet: nonNegativeInt.optional(),
  bbox: bboxTupleSchema.optional(),
  handle: hexHandleSchema.optional(),
  theme: z.enum(["dark", "light"]).optional(),
  hideLayers: z.array(nonEmptyString).optional(),
  dimLayers: z.array(nonEmptyString).optional(),
});

export const InspectInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
});

export const SheetsInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
});

export const LayersInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
  onlyVisible: z.boolean().optional(),
});

export const SearchInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  query: nonEmptyString,
  regex: z.boolean().optional(),
  layers: z.array(nonEmptyString).optional(),
  sheet: nonNegativeInt.optional(),
  offset: nonNegativeInt.optional(),
  limit: z.number().int().min(1).max(500).optional(),
  layout: nonEmptyString.optional(),
});

export const BlocksInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  name: nonEmptyString.optional(),
  layers: z.array(nonEmptyString).optional(),
  sheet: nonNegativeInt.optional(),
  includeInstances: z.boolean().optional(),
  offset: nonNegativeInt.optional(),
  limit: z.number().int().min(1).max(500).optional(),
  layout: nonEmptyString.optional(),
});

export const QueryInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  handles: z.array(hexHandleSchema).optional(),
  bbox: bboxTupleSchema.optional(),
  layers: z.array(nonEmptyString).optional(),
  kinds: z.array(nonEmptyString).optional(),
  nearTextRadius: z.number().finite().min(0).optional(),
  offset: nonNegativeInt.optional(),
  limit: z.number().int().min(1).max(500).optional(),
  layout: nonEmptyString.optional(),
});

export const DiffInputZod = z.strictObject({
  baseFile: nonEmptyString,
  revisedFile: nonEmptyString,
  tolerance: z.number().finite().min(0).optional(),
  alignSheets: z.boolean().optional(),
  renderOut: nonEmptyString.optional(),
  theme: z.enum(["dark", "light"]).optional(),
  width: z.number().int().min(64).max(16384).optional(),
  height: z.number().int().min(64).max(16384).optional(),
  focusDiff: z.boolean().optional(),
});

const ACTIVE_FILE_DESC =
  "Path to a local DWG or DXF CAD drawing (absolute or relative to the session working directory). Omit to target the drawing currently open in the DSH right-sidebar viewer.";

export const ViewerParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: {
      type: "string",
      description:
        "Optional path to a local DWG or DXF drawing to open or focus in the DSH right-sidebar viewer. Omit to read what drawing is currently open.",
    },
    layout: {
      type: "string",
      description: "Optional layout name to display.",
    },
    sheet: {
      type: "integer",
      description: "Optional 0-based sheet index to focus.",
    },
    bbox: {
      type: "array",
      items: { type: "number" },
      description:
        "Optional world coordinate box [min_x, min_y, max_x, max_y] to frame.",
    },
    handle: {
      type: "string",
      description: "Optional hex entity handle to highlight.",
    },
    theme: {
      type: "string",
      enum: ["dark", "light"],
      description: "Optional viewer rendering theme.",
    },
    hideLayers: {
      type: "array",
      items: { type: "string" },
      description: "Optional layer names to hide in the viewer.",
    },
    dimLayers: {
      type: "array",
      items: { type: "string" },
      description: "Optional layer names to dim in the viewer.",
    },
  },
};

export const InspectParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: {
      type: "string",
      description: ACTIVE_FILE_DESC,
    },
    layout: {
      type: "string",
      description:
        "Optional layout name (defaults to active model space or first layout).",
    },
  },
};

export const SheetsParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: { type: "string", description: ACTIVE_FILE_DESC },
    layout: { type: "string", description: "Optional layout name." },
  },
};

export const LayersParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: { type: "string", description: ACTIVE_FILE_DESC },
    layout: { type: "string", description: "Optional layout name." },
    onlyVisible: {
      type: "boolean",
      description: "When true, return only visible layers.",
      default: false,
    },
  },
};

export const SearchParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["query"],
  properties: {
    file: { type: "string", description: ACTIVE_FILE_DESC },
    query: {
      type: "string",
      description:
        "Substring or regular expression to search across drawing text annotations. Matches sort by prefix match then text length ascending; for broad regex scans use '.{2,}' (with regex: true) to skip single-character border grid labels (1-9, A-H), and use cad_blocks({ includeInstances: true }) for structured title-block attributes.",
    },
    regex: {
      type: "boolean",
      description: "Treat query as a regular expression.",
      default: false,
    },
    layers: {
      type: "array",
      items: { type: "string" },
      description: "Optional layer names to restrict the search.",
    },
    sheet: {
      type: "integer",
      description: "Optional 0-based sheet index filter.",
    },
    offset: {
      type: "integer",
      description: "Pagination offset (default 0).",
      default: 0,
    },
    limit: {
      type: "integer",
      description: "Maximum matches to return (1-500, default 50).",
      default: 50,
    },
    layout: { type: "string", description: "Optional layout name." },
  },
};

export const BlocksParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: { type: "string", description: ACTIVE_FILE_DESC },
    name: {
      type: "string",
      description: "Optional block name filter pattern.",
    },
    layers: {
      type: "array",
      items: { type: "string" },
      description: "Optional layer names to restrict block instances.",
    },
    sheet: {
      type: "integer",
      description: "Optional 0-based sheet index filter.",
    },
    includeInstances: {
      type: "boolean",
      description: "Include paginated block instances and attribute values.",
      default: false,
    },
    offset: { type: "integer", description: "Pagination offset.", default: 0 },
    limit: {
      type: "integer",
      description: "Maximum instances to return (1-500).",
      default: 50,
    },
    layout: { type: "string", description: "Optional layout name." },
  },
};

export const QueryParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: { type: "string", description: ACTIVE_FILE_DESC },
    handles: {
      type: "array",
      items: { type: "string" },
      description: "Optional hex entity handles to query.",
    },
    bbox: {
      type: "array",
      items: { type: "number" },
      description:
        "Optional world coordinate box [min_x, min_y, max_x, max_y].",
    },
    layers: {
      type: "array",
      items: { type: "string" },
      description: "Optional layer name filters.",
    },
    kinds: {
      type: "array",
      items: { type: "string" },
      description:
        "Optional CAD entity kind filters (e.g. LINE, LWPOLYLINE, CIRCLE).",
    },
    nearTextRadius: {
      type: "number",
      description:
        "Optional world-unit radius to attach nearby text annotations.",
    },
    offset: { type: "integer", description: "Pagination offset.", default: 0 },
    limit: {
      type: "integer",
      description: "Maximum entities to return (1-500, default 100).",
      default: 100,
    },
    layout: { type: "string", description: "Optional layout name." },
  },
};

export const DiffParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["baseFile", "revisedFile"],
  properties: {
    baseFile: { type: "string", description: "Path to baseline drawing file." },
    revisedFile: {
      type: "string",
      description: "Path to revised drawing file.",
    },
    tolerance: {
      type: "number",
      description: "Optional geometric comparison tolerance in drawing units.",
      default: 0,
    },
    alignSheets: {
      type: "boolean",
      description: "Automatically align matching sheet frames before diffing.",
      default: false,
    },
    renderOut: {
      type: "string",
      description:
        "Optional output PNG path for a red/blue diff overlay image.",
    },
    theme: {
      type: "string",
      enum: ["dark", "light"],
      description: "Optional theme for rendered diff PNG.",
    },
    width: { type: "integer", description: "Rendered PNG width in pixels." },
    height: { type: "integer", description: "Rendered PNG height in pixels." },
    focusDiff: {
      type: "boolean",
      description: "Crop rendered diff PNG to changed geometry bounds.",
      default: false,
    },
  },
};
