import { z } from "zod";

export const RenderThemeModeSchema = z.enum(["dark", "light"]);

export const BoundsSchema = z.strictObject({
  min_x: z.number(),
  min_y: z.number(),
  max_x: z.number(),
  max_y: z.number(),
});
export const PdfColorModeSchema = z.enum(["paper", "mono", "color"]);
export const BboxSchema = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
]);
const point = z.tuple([z.number(), z.number()]);
const hexHandle = z.string().regex(/^[0-9A-F]+$/i);
const marks = z
  .array(
    z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("arrow"), a: point, b: point }),
      z.strictObject({ kind: z.literal("cloud"), a: point, b: point }),
      z.strictObject({
        kind: z.literal("text"),
        a: point,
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
const names = z.array(z.string().min(1)).optional();
const source = { path: z.string().min(1), layout: z.string().optional() };
export const viewFields = {
  ...source,
  hideLayers: names,
  dimLayers: names,
  marks: marks.optional(),
};

export const PreviewDrawingInputSchema = z.strictObject({
  ...viewFields,
  theme: RenderThemeModeSchema.optional(),
  width: z.number().int().min(256).max(4096).optional(),
  height: z.number().int().min(256).max(4096).optional(),
  sheet: z.number().int().min(0).optional(),
  bbox: BboxSchema.optional(),
  highlightHandle: hexHandle.optional(),
  includeMetadata: z.boolean().optional(),
  viewportOnly: z.boolean().optional(),
  requestKey: z.string().optional(),
});

export const PreviewArtifactSchema = z.strictObject({
  theme: RenderThemeModeSchema.optional(),
  activeSheet: z.number().int().min(0).nullable().optional(),
  hiddenLayers: viewFields.hideLayers,
  dimmedLayers: viewFields.dimLayers,
  marks: viewFields.marks,
  highlightHandle: hexHandle.optional(),
  highlightBounds: BoundsSchema.nullable().optional(),
  snapSupported: z.boolean().optional(),
  sheets: z
    .array(
      z.strictObject({
        index: z.number().int().min(0),
        title: z.string().nullable().optional(),
        width: z.number(),
        height: z.number(),
        entityCount: z.number(),
      }),
    )
    .optional(),
  layers: z
    .array(
      z.strictObject({
        name: z.string(),
        visible: z.boolean(),
        entityCount: z.number(),
      }),
    )
    .optional(),
  entityCount: z.number().optional(),
  layerCount: z.number().optional(),
  units: z.string().optional(),
  elapsedMs: z.number().optional(),
  warning: z
    .strictObject({
      missingXrefs: z.array(z.string()),
      missingFontCount: z.number(),
      truncated: z.boolean(),
    })
    .optional(),
  layout: z.string().optional(),
  bbox: BboxSchema.optional(),
  kind: z.enum(["render", "diff", "pdf"]),
  title: z.string(),
  filePath: z.string(),
  sourceDrawing: z.string().optional(),
  imageDataUrl: z.string().optional(),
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

export const SearchInput = z.strictObject({
  ...source,
  query: z.string().trim().min(1),
  offset: z.int().nonnegative().optional(),
  limit: z.int().min(1).max(500).optional(),
});
export const SearchResult = z.strictObject({
  query: z.string(),
  totalMatches: z.int().nonnegative(),
  elapsedMs: z.number(),
  matches: z.array(
    z.strictObject({
      handle: z.string(),
      text: z.string(),
      layer: z.string(),
      bounds: BoundsSchema,
      sheetIndex: z.int().nonnegative().nullable(),
    }),
  ),
});
export const SnapInput = z.strictObject({
  ...source,
  x: z.number(),
  y: z.number(),
  tolerance: z.number().positive(),
  modeMask: z.int().min(0).max(15).optional(),
  hideLayers: names,
});
export const SnapResult = z.strictObject({
  elapsedMs: z.number(),
  hit: z
    .strictObject({
      x: z.number(),
      y: z.number(),
      kind: z.enum(["endpoint", "midpoint", "intersection", "nearest"]),
      distance: z.number().nonnegative(),
    })
    .nullable(),
});
const mode = z.enum(["all", "sheets", "view"]);
const format = z.enum(["xlsx", "csv"]);
const file = {
  outPath: z.string(),
  bytes: z.int().positive(),
  elapsedMs: z.number(),
};
export const PdfInput = z
  .strictObject({
    ...viewFields,
    mode,
    color: PdfColorModeSchema.optional(),
    bbox: BboxSchema.optional(),
  })
  .refine(
    ({ mode, bbox }) =>
      mode !== "view" || (bbox && bbox[0] < bbox[2] && bbox[1] < bbox[3]),
    "Expected a nonempty view bbox",
  );
export const PdfResult = z.strictObject({
  ...file,
  pages: z.int().positive(),
  mode,
  color: PdfColorModeSchema,
  rasterImages: z.literal(0),
  pdfBase64: z.string().optional(),
});
export const TableInput = z.strictObject({
  path: z.string().min(1).optional(),
  format,
  records: z
    .array(
      z.strictObject({
        category: z.string().trim().min(1),
        kind: z.enum(["distance", "polyline", "area"]),
        value: z.number().positive(),
        segments: z.array(z.number().nonnegative()),
        radius: z.null().optional(),
      }),
    )
    .min(1),
});
export const TableResult = z.strictObject({
  ...file,
  format,
  recordCount: z.int().positive(),
  totals: z.record(
    z.string(),
    z.strictObject({ length: z.number(), area: z.number(), count: z.int() }),
  ),
  fileBase64: z.string().optional(),
});

export const ViewerSyncedMeasurementSchema = z.strictObject({
  category: z.string().trim().min(1).max(128),
  kind: z.enum(["distance", "polyline", "area", "arc", "angle"]),
  value: z.number().nonnegative(),
  segments: z.array(z.number().nonnegative()).max(500),
  points: z.array(point).max(500).optional(),
  active: z.boolean().optional(),
});

const viewerSharedFields = {
  sessionId: z.string().min(1).optional(),
  open: z.boolean(),
  title: z.string().optional(),
  layout: z.string().optional(),
  activeSheet: z.int().nonnegative().nullable().optional(),
  sheetTitle: z.string().nullable().optional(),
  units: z.string().optional(),
  theme: RenderThemeModeSchema.optional(),
  entityCount: z.number().optional(),
  layerCount: z.number().optional(),
  sheetCount: z.number().optional(),
  hiddenLayers: names,
  dimmedLayers: names,
  visibleBbox: BboxSchema.nullable().optional(),
  highlightHandle: hexHandle.nullable().optional(),
  highlightBounds: BoundsSchema.nullable().optional(),
  marksCount: z.int().nonnegative().optional(),
  marks: marks.optional(),
  measurements: z.array(ViewerSyncedMeasurementSchema).max(200).optional(),
};

export const ActiveViewerStateSchema = z.strictObject({
  ...viewerSharedFields,
  filePath: z.string().nullable(),
  updatedAt: z.string(),
});

export const SyncViewerStateInputSchema = z.strictObject({
  ...viewerSharedFields,
  filePath: z.string().nullable().optional(),
});

export const ViewerSessionQuerySchema = z
  .strictObject({
    sessionId: z.string().min(1).optional(),
  })
  .optional();
