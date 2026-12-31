import { z } from "zod";
import { VECTOR_MAX_TILES_PER_REQUEST } from "../shared/vector-types.ts";
import {
  AssetTokenDescriptorSchema,
  BboxSchema,
  BoundsSchema,
  HexHandleSchema,
  LayerNamesSchema,
  PickedEntitySummarySchema,
  RenderThemeModeSchema,
  ViewerMarkupArraySchema,
} from "./ledger-schemas.ts";
import { OpaqueTokenSchema } from "./vector-schemas.ts";

const WorkspaceDrawingSummarySchema = z.strictObject({
  name: z.string(),
  path: z.string(),
  displayPath: z.string(),
  bytes: z.number().int().min(0),
  updatedAtMs: z.number(),
  hasOriginalBackup: z.boolean(),
  takeoffCount: z.number().int().min(0),
  openAuditIssueCount: z.number().int().min(0),
  annotationCount: z.number().int().min(0),
  measurementCount: z.number().int().min(0),
});

export const ViewerQueryInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("search"),
    path: z.string().min(1),
    layout: z.string().optional(),
    query: z.string().trim().min(1),
    regex: z.boolean().optional(),
    sheet: z.number().int().min(0).optional(),
    offset: z.number().int().min(0).optional(),
    limit: z.number().int().min(1).max(500).optional(),
  }),
  z.strictObject({
    kind: z.literal("snap"),
    path: z.string().min(1),
    layout: z.string().optional(),
    x: z.number(),
    y: z.number(),
    tolerance: z.number().positive(),
    modeMask: z.number().int().min(0).max(15).optional(),
    hideLayers: LayerNamesSchema,
  }),
  z
    .strictObject({
      kind: z.literal("pick"),
      path: z.string().min(1),
      layout: z.string().optional(),
      bbox: BboxSchema.optional(),
      handles: z.array(HexHandleSchema).min(1).max(500).optional(),
      mode: z.enum(["window", "crossing"]).optional(),
      hideLayers: LayerNamesSchema,
      limit: z.number().int().min(1).max(500).optional(),
    })
    .refine(
      (v) =>
        v.bbox !== undefined ||
        (v.handles !== undefined && v.handles.length > 0),
      "Expected bbox or handles for pick query",
    ),
  z.strictObject({
    kind: z.literal("listWorkspaceDrawings"),
    sessionId: z.string().min(1).optional(),
    query: z.string().max(200).optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  z.strictObject({
    kind: z.literal("diffBackup"),
    path: z.string().min(1),
    basePath: z.string().min(1).optional(),
    sessionId: z.string().min(1).optional(),
    layout: z.string().optional(),
    theme: RenderThemeModeSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal("restoreBackup"),
    path: z.string().min(1),
    sessionId: z.string().min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal("vectorTiles"),
    token: OpaqueTokenSchema,
    ids: z
      .array(z.number().int().min(0))
      .min(1)
      .max(VECTOR_MAX_TILES_PER_REQUEST),
  }),
  z.strictObject({
    kind: z.literal("closeVector"),
    token: OpaqueTokenSchema,
  }),
  z.strictObject({
    kind: z.literal("rasterViewport"),
    path: z.string().min(1),
    layout: z.string().optional(),
    theme: RenderThemeModeSchema.optional(),
    sheet: z.number().int().min(0).optional(),
    bbox: BboxSchema.optional(),
    width: z.number().int().min(256).max(4096).optional(),
    height: z.number().int().min(256).max(4096).optional(),
    hideLayers: LayerNamesSchema,
    dimLayers: LayerNamesSchema,
    marks: ViewerMarkupArraySchema.optional(),
    highlightHandle: HexHandleSchema.optional(),
    requestKey: z.string().optional(),
  }),
  z.strictObject({
    kind: z.literal("readAsset"),
    token: OpaqueTokenSchema,
  }),
]);

export const ViewerQueryResultSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("search"),
    query: z.string(),
    totalMatches: z.number().int().min(0),
    elapsedMs: z.number(),
    matches: z.array(
      z.strictObject({
        handle: z.string(),
        text: z.string(),
        layer: z.string(),
        bounds: BoundsSchema,
        sheetIndex: z.number().int().min(0).nullable(),
      }),
    ),
  }),
  z.strictObject({
    kind: z.literal("snap"),
    elapsedMs: z.number(),
    hit: z
      .strictObject({
        x: z.number(),
        y: z.number(),
        kind: z.enum(["endpoint", "midpoint", "intersection", "nearest"]),
        distance: z.number().min(0),
      })
      .nullable(),
  }),
  z.strictObject({
    kind: z.literal("pick"),
    entities: z.array(PickedEntitySummarySchema),
    totalMatched: z.number().int().min(0),
    aggregateBounds: BoundsSchema.nullable(),
    elapsedMs: z.number(),
  }),
  z.strictObject({
    kind: z.literal("listWorkspaceDrawings"),
    workspaceRoot: z.string().nullable(),
    drawings: z.array(WorkspaceDrawingSummarySchema),
  }),
  z.strictObject({
    kind: z.literal("diffBackup"),
    basePath: z.string(),
    revisedPath: z.string(),
    addedSegments: z.number().int().min(0),
    removedSegments: z.number().int().min(0),
    hotspots: z.array(BoundsSchema),
    diffAsset: AssetTokenDescriptorSchema.nullable(),
    viewportBounds: BoundsSchema.nullable(),
  }),
  z.strictObject({
    kind: z.literal("restoreBackup"),
    restored: z.boolean(),
    drawingPath: z.string(),
  }),
  z.strictObject({
    kind: z.literal("vectorTiles"),
    data: z.string(),
  }),
  z.strictObject({
    kind: z.literal("closeVector"),
    closed: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("rasterViewport"),
    asset: AssetTokenDescriptorSchema,
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    viewportBounds: BoundsSchema,
    elapsedMs: z.number(),
  }),
  z.strictObject({
    kind: z.literal("readAsset"),
    mediaType: z.string(),
    fileName: z.string(),
    dataBase64: z.string(),
  }),
]);
