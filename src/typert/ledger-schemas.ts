import { z } from "zod";
import { OpaqueTokenSchema } from "./vector-schemas.ts";

export const RenderThemeModeSchema = z.enum(["dark", "light"]);
export const PdfColorModeSchema = z.enum(["paper", "mono", "color"]);
export const PdfRangeSchema = z.enum(["all", "sheets", "view"]);
export const TableFormatSchema = z.enum(["xlsx", "csv"]);

export const BoundsSchema = z.strictObject({
  min_x: z.number(),
  min_y: z.number(),
  max_x: z.number(),
  max_y: z.number(),
});

export const BboxSchema = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
]);

export const PointTupleSchema = z.tuple([z.number(), z.number()]);
export const HexHandleSchema = z.string().regex(/^[0-9A-F]+$/i);
export const LayerNamesSchema = z.array(z.string().min(1)).optional();

export const ViewerMarkupArraySchema = z
  .array(
    z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("arrow"),
        a: PointTupleSchema,
        b: PointTupleSchema,
      }),
      z.strictObject({
        kind: z.literal("cloud"),
        a: PointTupleSchema,
        b: PointTupleSchema,
      }),
      z.strictObject({
        kind: z.literal("text"),
        a: PointTupleSchema,
        height: z.number().positive(),
        text: z.string().trim().min(1).max(256),
      }),
    ]),
  )
  .max(2000)
  .refine(
    (items) =>
      items.reduce(
        (n, m) => n + (m.kind === "text" ? Array.from(m.text).length : 0),
        0,
      ) <= 8192,
  );

export const NamedHighlightGroupSchema = z.strictObject({
  name: z.string().min(1).max(120),
  color: z.string().max(32).optional(),
  handles: z.array(HexHandleSchema).max(500),
  bounds: BoundsSchema.nullable().optional(),
});

export const PickedEntitySummarySchema = z.strictObject({
  handle: z.string(),
  kind: z.string(),
  layer: z.string(),
  bounds: BoundsSchema,
  width: z.number(),
  height: z.number(),
  length: z.number(),
  closedArea: z.number(),
  nearbyTexts: z.array(z.string()),
});

export const ToolPresentationWarningSchema = z.strictObject({
  missingXrefs: z.array(z.string()),
  missingFontCount: z.number().int().min(0),
  truncated: z.boolean(),
});

export const AssetTokenDescriptorSchema = z.strictObject({
  token: OpaqueTokenSchema,
  route: z.string().nullable(),
  mediaType: z.string(),
  fileName: z.string().optional(),
  bytes: z.number().int().min(0).optional(),
  width: z.number().int().min(0).optional(),
  height: z.number().int().min(0).optional(),
});

export const ViewerSheetSummarySchema = z.strictObject({
  index: z.number().int().min(0),
  title: z.string().nullable().optional(),
  bounds: BoundsSchema.optional(),
  width: z.number(),
  height: z.number(),
  entityCount: z.number(),
});

export const ViewerLayerSummarySchema = z.strictObject({
  name: z.string(),
  visible: z.boolean(),
  entityCount: z.number(),
  colorRgb: z.tuple([z.number(), z.number(), z.number()]).optional(),
});

export const DrawingLedgerSchema = z.strictObject({
  schemaVersion: z.literal(1),
  drawingPath: z.string(),
  lastSeenSha256: z.string().optional(),
  activeLayout: z.string().optional(),
  layerOverrides: z
    .strictObject({
      hidden: z.array(z.string()),
      dimmed: z.array(z.string()),
    })
    .optional(),
  annotations: z.array(
    z.strictObject({
      id: z.string(),
      layer: z.string(),
      author: z.enum(["human", "agent"]),
      kind: z.enum(["cloud", "arrow", "text"]),
      points: z.array(PointTupleSchema),
      label: z.string().optional(),
      height: z.number().positive().optional(),
      linkedHandles: z.array(z.string()).optional(),
      createdAt: z.string(),
    }),
  ),
  measurements: z.array(
    z.strictObject({
      id: z.string(),
      category: z.string(),
      author: z.enum(["human", "agent"]),
      kind: z.enum(["distance", "polyline", "area", "count", "arc", "angle"]),
      points: z.array(PointTupleSchema),
      value: z.number().nonnegative(),
      segments: z.array(z.number().nonnegative()),
      units: z.string().optional(),
    }),
  ),
  takeoffItems: z.array(
    z.strictObject({
      id: z.string(),
      module: z.string(),
      name: z.string(),
      unit: z.string(),
      quantity: z.number(),
      formula: z.string(),
      sourceHandles: z.array(z.string()),
      highlightColor: z.string().optional(),
      verifiedByHuman: z.boolean(),
    }),
  ),
  auditIssues: z.array(
    z.strictObject({
      id: z.string(),
      severity: z.enum(["error", "warning", "info"]),
      kind: z.string(),
      summary: z.string(),
      bbox: BboxSchema.nullable().optional(),
      handles: z.array(z.string()),
      status: z.enum(["open", "confirmed", "dismissed"]),
    }),
  ),
  updatedAt: z.string(),
  updatedBy: z.string().optional(),
});

export const ViewerSyncedMeasurementSchema = z.strictObject({
  category: z.string().trim().min(1).max(128),
  kind: z.enum(["distance", "polyline", "area", "arc", "angle"]),
  value: z.number().nonnegative(),
  segments: z.array(z.number().nonnegative()).max(500),
  points: z.array(PointTupleSchema).max(500).optional(),
  active: z.boolean().optional(),
});
