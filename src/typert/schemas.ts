import { z } from "zod";
import { VECTOR_MAX_TILES_PER_REQUEST } from "../shared/vector-types.ts";
import {
  AssetTokenDescriptorSchema,
  BboxSchema,
  BoundsSchema,
  DrawingLedgerSchema,
  HexHandleSchema,
  LayerNamesSchema,
  NamedHighlightGroupSchema,
  PdfColorModeSchema,
  PdfRangeSchema,
  PickedEntitySummarySchema,
  PointTupleSchema,
  RenderThemeModeSchema,
  TableFormatSchema,
  ToolPresentationWarningSchema,
  ViewerLayerSummarySchema,
  ViewerMarkupArraySchema,
  ViewerSheetSummarySchema,
  ViewerSyncedMeasurementSchema,
} from "./ledger-schemas.ts";
import { OpaqueTokenSchema, OpenVectorResultSchema } from "./vector-schemas.ts";

export {
  AssetTokenDescriptorSchema,
  BboxSchema,
  BoundsSchema,
  DrawingLedgerSchema,
  NamedHighlightGroupSchema,
  PdfColorModeSchema,
  PdfRangeSchema,
  PickedEntitySummarySchema,
  RenderThemeModeSchema,
  TableFormatSchema,
  ToolPresentationWarningSchema,
  ViewerLayerSummarySchema,
  ViewerMarkupArraySchema,
  ViewerSheetSummarySchema,
  ViewerSyncedMeasurementSchema,
};

export const ViewerBridgeCommandSchema = z.strictObject({
  revision: z.number().int().min(0),
  filePath: z.string(),
  layout: z.string().optional(),
  sheet: z.number().int().min(0).nullable().optional(),
  bbox: BboxSchema.nullable().optional(),
  highlightHandle: HexHandleSchema.nullable().optional(),
  highlightBounds: BoundsSchema.nullable().optional(),
  highlights: z.array(NamedHighlightGroupSchema).max(64).optional(),
  hideLayers: LayerNamesSchema,
  dimLayers: LayerNamesSchema,
  theme: RenderThemeModeSchema.optional(),
  marks: ViewerMarkupArraySchema.optional(),
  requestedAt: z.string(),
});

const viewerSessionSharedFields = {
  sessionId: z.string().min(1).optional(),
  open: z.boolean(),
  title: z.string().optional(),
  layout: z.string().optional(),
  activeSheet: z.number().int().min(0).nullable().optional(),
  sheetTitle: z.string().nullable().optional(),
  units: z.string().optional(),
  theme: RenderThemeModeSchema.optional(),
  entityCount: z.number().optional(),
  layerCount: z.number().optional(),
  sheetCount: z.number().optional(),
  hiddenLayers: LayerNamesSchema,
  dimmedLayers: LayerNamesSchema,
  visibleBbox: BboxSchema.nullable().optional(),
  selectedHandles: z.array(HexHandleSchema).max(500).optional(),
  selectedEntities: z.array(PickedEntitySummarySchema).max(100).optional(),
  highlightHandle: HexHandleSchema.nullable().optional(),
  highlightBounds: BoundsSchema.nullable().optional(),
  highlights: z.array(NamedHighlightGroupSchema).max(64).optional(),
  marksCount: z.number().int().min(0).optional(),
  marks: ViewerMarkupArraySchema.optional(),
  measurements: z.array(ViewerSyncedMeasurementSchema).max(200).optional(),
};

export const ActiveViewerStateSchema = z.strictObject({
  ...viewerSessionSharedFields,
  bridgeRevision: z.number().int().min(0),
  filePath: z.string().nullable(),
  command: ViewerBridgeCommandSchema.nullable().optional(),
  updatedAt: z.string(),
});

export const SyncViewerStateInputSchema = z.strictObject({
  ...viewerSessionSharedFields,
  filePath: z.string().nullable().optional(),
  acknowledgeRevision: z.number().int().min(0).optional(),
});

export const ViewerSessionQuerySchema = z
  .strictObject({
    sessionId: z.string().min(1).optional(),
  })
  .optional();

export const OpenDrawingSessionInputSchema = z.strictObject({
  path: z.string().min(1),
  sessionId: z.string().min(1).optional(),
  layout: z.string().optional(),
  sheet: z.number().int().min(0).optional(),
  theme: RenderThemeModeSchema.optional(),
  bbox: BboxSchema.optional(),
  hideLayers: LayerNamesSchema,
  dimLayers: LayerNamesSchema,
  marks: ViewerMarkupArraySchema.optional(),
  highlightHandle: HexHandleSchema.optional(),
  preferRaster: z.boolean().optional(),
  width: z.number().int().min(256).max(4096).optional(),
  height: z.number().int().min(256).max(4096).optional(),
});

export const DrawingSessionDescriptorSchema = z.strictObject({
  filePath: z.string(),
  title: z.string(),
  format: z.enum(["dwg", "dxf", "ncad"]),
  units: z.string(),
  activeLayout: z.string(),
  layouts: z.array(z.string()),
  bounds: BoundsSchema,
  viewportBounds: BoundsSchema,
  entityCount: z.number(),
  layerCount: z.number(),
  sheets: z.array(ViewerSheetSummarySchema),
  layers: z.array(ViewerLayerSummarySchema),
  warning: ToolPresentationWarningSchema.optional(),
  docRevision: z.number().int().min(0),
  snapSupported: z.boolean(),
  theme: RenderThemeModeSchema,
  activeSheet: z.number().int().min(0).nullable(),
  hiddenLayers: z.array(z.string()),
  dimmedLayers: z.array(z.string()),
  highlightHandle: HexHandleSchema.optional(),
  highlightBounds: BoundsSchema.nullable().optional(),
  highlights: z.array(NamedHighlightGroupSchema).max(64).optional(),
  ledger: DrawingLedgerSchema,
  vector: OpenVectorResultSchema,
  raster: AssetTokenDescriptorSchema.nullable().optional(),
  elapsedMs: z.number(),
  updatedAt: z.string(),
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
  z.strictObject({
    kind: z.literal("pick"),
    path: z.string().min(1),
    layout: z.string().optional(),
    bbox: BboxSchema,
    hideLayers: LayerNamesSchema,
    limit: z.number().int().min(1).max(200).optional(),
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

export const MutateLedgerInputSchema = z.strictObject({
  path: z.string().min(1),
  sessionId: z.string().min(1).optional(),
  author: z.enum(["human", "agent"]).optional(),
  layer: z.string().min(1).max(120).optional(),
  annotations: ViewerMarkupArraySchema.optional(),
  measurements: z.array(ViewerSyncedMeasurementSchema).max(200).optional(),
  layerOverrides: z
    .strictObject({
      hidden: z.array(z.string()),
      dimmed: z.array(z.string()),
    })
    .optional(),
  verifyTakeoffItem: z
    .strictObject({
      id: z.string().min(1),
      verified: z.boolean(),
    })
    .optional(),
  updateAuditIssue: z
    .strictObject({
      id: z.string().min(1),
      status: z.enum(["open", "confirmed", "dismissed"]),
    })
    .optional(),
});

export const MutateLedgerResultSchema = z.strictObject({
  ledger: DrawingLedgerSchema,
  workspaceStoreDir: z.string(),
  indexPath: z.string(),
  bridgeRevision: z.number().int().min(0),
});

export const ExportFromViewerInputSchema = z.discriminatedUnion("kind", [
  z
    .strictObject({
      kind: z.literal("pdf"),
      path: z.string().min(1),
      sessionId: z.string().min(1).optional(),
      layout: z.string().optional(),
      mode: PdfRangeSchema,
      color: PdfColorModeSchema.optional(),
      bbox: BboxSchema.optional(),
      hideLayers: LayerNamesSchema,
      dimLayers: LayerNamesSchema,
      marks: ViewerMarkupArraySchema.optional(),
    })
    .refine(
      ({ mode, bbox }) =>
        mode !== "view" ||
        (bbox !== undefined && bbox[0] < bbox[2] && bbox[1] < bbox[3]),
      "Expected a non-empty view bbox",
    ),
  z.strictObject({
    kind: z.literal("table"),
    path: z.string().min(1).optional(),
    sessionId: z.string().min(1).optional(),
    format: TableFormatSchema,
    records: z
      .array(
        z.strictObject({
          category: z.string().trim().min(1),
          kind: z.enum(["distance", "polyline", "area"]),
          value: z.number().positive(),
          segments: z.array(z.number().min(0)),
          points: z.array(PointTupleSchema).optional(),
          radius: z.null().optional(),
        }),
      )
      .min(1),
  }),
]);

export const ViewerExportResultSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("pdf"),
    outPath: z.string(),
    bytes: z.number().int().positive(),
    elapsedMs: z.number(),
    pages: z.number().int().positive(),
    mode: PdfRangeSchema,
    color: PdfColorModeSchema,
    rasterImages: z.literal(0),
    asset: AssetTokenDescriptorSchema,
  }),
  z.strictObject({
    kind: z.literal("table"),
    outPath: z.string(),
    bytes: z.number().int().positive(),
    elapsedMs: z.number(),
    format: TableFormatSchema,
    recordCount: z.number().int().positive(),
    totals: z.record(
      z.string(),
      z.strictObject({
        length: z.number(),
        area: z.number(),
        count: z.number().int(),
      }),
    ),
    asset: AssetTokenDescriptorSchema,
  }),
]);

export const PreviewArtifactSchema = z.strictObject({
  theme: RenderThemeModeSchema.optional(),
  activeSheet: z.number().int().min(0).nullable().optional(),
  hiddenLayers: LayerNamesSchema,
  dimmedLayers: LayerNamesSchema,
  marks: ViewerMarkupArraySchema.optional(),
  highlightHandle: HexHandleSchema.optional(),
  highlightBounds: BoundsSchema.nullable().optional(),
  highlights: z.array(NamedHighlightGroupSchema).max(64).optional(),
  snapSupported: z.boolean().optional(),
  sheets: z.array(ViewerSheetSummarySchema).optional(),
  layers: z.array(ViewerLayerSummarySchema).optional(),
  entityCount: z.number().optional(),
  layerCount: z.number().optional(),
  units: z.string().optional(),
  elapsedMs: z.number().optional(),
  warning: ToolPresentationWarningSchema.optional(),
  layout: z.string().optional(),
  bbox: BboxSchema.optional(),
  kind: z.enum(["render", "diff", "pdf"]),
  title: z.string(),
  filePath: z.string(),
  sourceDrawing: z.string().optional(),
  assetToken: OpaqueTokenSchema.optional(),
  assetRoute: z.string().nullable().optional(),
  assetUrl: z.string().max(4096).optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  bytes: z.number().optional(),
  pages: z.number().optional(),
  rasterImages: z.number().optional(),
  viewportBounds: BoundsSchema.nullable().optional(),
  hotspotsCount: z.number().optional(),
  addedSegments: z.number().optional(),
  removedSegments: z.number().optional(),
  deepLinkUri: z.string().optional(),
  updatedAt: z.string(),
});
