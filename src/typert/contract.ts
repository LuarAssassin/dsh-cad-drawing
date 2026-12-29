import { z } from "zod";
import { PLUGIN_ID, TYPERT_NAMESPACE } from "../shared/types.ts";

import {
  ActiveViewerStateSchema,
  BboxSchema,
  BoundsSchema,
  PdfColorModeSchema,
  PdfInput,
  PdfResult,
  SearchInput,
  SearchResult,
  SnapInput,
  SnapResult,
  SyncViewerStateInputSchema,
  TableInput,
  TableResult,
  ViewerSessionQuerySchema,
  viewFields,
} from "./schemas.ts";
import {
  CloseVectorInputSchema,
  CloseVectorResultSchema,
  OpenVectorInputSchema,
  OpenVectorResultSchema,
  VectorTilesInputSchema,
  VectorTilesResultSchema,
} from "./vector-schemas.ts";
export const RenderThemeModeSchema = z.enum(["dark", "light"]);

export const BinaryStatusSchema = z.strictObject({
  state: z.enum([
    "idle",
    "checking",
    "downloading",
    "verifying",
    "ready",
    "error",
  ]),
  binaryPath: z.string().nullable(),
  version: z.string(),
  source: z.enum(["custom", "env", "cache", "download"]).nullable(),
  sha256: z.string().nullable(),
  downloadedBytes: z.number(),
  totalBytes: z.number().nullable(),
  percent: z.number().nullable(),
  error: z.string().nullable(),
});

export const PluginSettingsStateSchema = z.strictObject({
  customBinaryPath: z.string(),
  releaseBaseUrl: z.string(),
  fontDirs: z.array(z.string()),
  defaultPdfColor: PdfColorModeSchema,
  defaultRenderTheme: RenderThemeModeSchema,
});

export const PluginSettingsPatchSchema = z.strictObject({
  customBinaryPath: z.string().optional(),
  releaseBaseUrl: z.string().optional(),
  fontDirs: z.array(z.string()).optional(),
  defaultPdfColor: PdfColorModeSchema.optional(),
  defaultRenderTheme: RenderThemeModeSchema.optional(),
});

export const DesktopAppStatusSchema = z.strictObject({
  installed: z.boolean(),
  appPath: z.string().nullable(),
  platform: z.string(),
  installUrl: z.string(),
  installPrompt: z.string(),
});

export const PreviewDrawingInputSchema = z.strictObject({
  ...viewFields,
  theme: RenderThemeModeSchema.optional(),
  width: z.number().int().min(256).max(4096).optional(),
  height: z.number().int().min(256).max(4096).optional(),
  sheet: z.number().int().min(0).optional(),
  bbox: BboxSchema.optional(),
  highlightHandle: z
    .string()
    .regex(/^[0-9A-F]+$/i)
    .optional(),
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

export const PluginStateSnapshotSchema = z.strictObject({
  pluginVersion: z.string(),
  settings: PluginSettingsStateSchema,
  binary: BinaryStatusSchema,
  desktopApp: DesktopAppStatusSchema,
  lastPreview: PreviewArtifactSchema.nullable(),
  activeViewer: ActiveViewerStateSchema.nullable().optional(),
});

export const OpenDesktopInputSchema = z.strictObject({
  path: z.string(),
  layout: z.string().optional(),
  sheet: z.number().int().min(0).optional(),
  handle: z.string().optional(),
});

export const OpenDesktopResultSchema = z.strictObject({
  installed: z.boolean(),
  launched: z.boolean(),
  uri: z.string(),
  appPath: z.string().nullable(),
  installUrl: z.string(),
  installPrompt: z.string(),
  message: z.string(),
});

export interface TypertStrictCodec {
  readonly mode: "strict";
  readonly typeSymbol: string;
  readonly create: () => z.ZodType;
  readonly jsonSchema: Record<string, unknown>;
  readonly schema: z.ZodType;
}

export interface TypertParamDescriptor {
  readonly name: string;
  readonly wire: string;
  readonly source: "json";
  readonly acceptsUndefined?: true;
  readonly codec: TypertStrictCodec;
  readonly strictCodec: TypertStrictCodec;
}

export interface TypertInvocationDescriptor {
  readonly id: string;
  readonly service: string;
  readonly namespace: string;
  readonly method: string;
  readonly invocation: { readonly kind: "direct" };
  readonly parameters: readonly TypertParamDescriptor[];
  readonly result: TypertStrictCodec;
}

function buildStrictCodec(
  typeSymbol: string,
  schema: z.ZodType,
): TypertStrictCodec {
  return Object.freeze({
    mode: "strict" as const,
    typeSymbol,
    create: () => schema,
    jsonSchema: z.toJSONSchema(schema) as Record<string, unknown>,
    schema,
  });
}

function defineDirectInvocation(
  method: string,
  params: ReadonlyArray<{
    name: string;
    schema: z.ZodType;
    acceptsUndefined?: true;
  }>,
  resultSchema: z.ZodType,
): TypertInvocationDescriptor {
  const baseId = `${PLUGIN_ID}#${TYPERT_NAMESPACE}/${method}`;
  return Object.freeze({
    id: baseId,
    service: TYPERT_NAMESPACE,
    namespace: TYPERT_NAMESPACE,
    method,
    invocation: Object.freeze({ kind: "direct" as const }),
    parameters: Object.freeze(
      params.map((param) => {
        const codec = buildStrictCodec(`${baseId}:${param.name}`, param.schema);
        return Object.freeze({
          name: param.name,
          wire: param.name,
          source: "json" as const,
          ...(param.acceptsUndefined
            ? { acceptsUndefined: true as const }
            : {}),
          codec,
          strictCodec: codec,
        });
      }),
    ),
    result: buildStrictCodec(`${baseId}:result`, resultSchema),
  });
}

export const TYPERT_INVOCATIONS: readonly TypertInvocationDescriptor[] =
  Object.freeze([
    defineDirectInvocation("getState", [], PluginStateSnapshotSchema),
    defineDirectInvocation(
      "updateSettings",
      [{ name: "patch", schema: PluginSettingsPatchSchema }],
      PluginStateSnapshotSchema,
    ),
    defineDirectInvocation(
      "addFontDir",
      [{ name: "dir", schema: z.string() }],
      PluginStateSnapshotSchema,
    ),
    defineDirectInvocation(
      "removeFontDir",
      [{ name: "dir", schema: z.string() }],
      PluginStateSnapshotSchema,
    ),
    defineDirectInvocation("checkBinary", [], PluginStateSnapshotSchema),
    defineDirectInvocation("downloadBinary", [], PluginStateSnapshotSchema),
    defineDirectInvocation("detectDesktopApp", [], PluginStateSnapshotSchema),
    defineDirectInvocation(
      "openInDesktop",
      [{ name: "input", schema: OpenDesktopInputSchema }],
      OpenDesktopResultSchema,
    ),
    defineDirectInvocation(
      "previewDrawing",
      [{ name: "input", schema: PreviewDrawingInputSchema }],
      PreviewArtifactSchema,
    ),
    defineDirectInvocation(
      "searchDrawing",
      [{ name: "input", schema: SearchInput }],
      SearchResult,
    ),
    defineDirectInvocation(
      "snapDrawing",
      [{ name: "input", schema: SnapInput }],
      SnapResult,
    ),
    defineDirectInvocation(
      "exportDrawingPdf",
      [{ name: "input", schema: PdfInput }],
      PdfResult,
    ),
    defineDirectInvocation(
      "exportMeasurements",
      [{ name: "input", schema: TableInput }],
      TableResult,
    ),
    defineDirectInvocation(
      "openVector",
      [{ name: "input", schema: OpenVectorInputSchema }],
      OpenVectorResultSchema,
    ),
    defineDirectInvocation(
      "readVectorTiles",
      [{ name: "input", schema: VectorTilesInputSchema }],
      VectorTilesResultSchema,
    ),
    defineDirectInvocation(
      "closeVector",
      [{ name: "input", schema: CloseVectorInputSchema }],
      CloseVectorResultSchema,
    ),
    defineDirectInvocation(
      "getLastPreview",
      [],
      PreviewArtifactSchema.nullable(),
    ),
    defineDirectInvocation(
      "setLastPreview",
      [{ name: "artifact", schema: PreviewArtifactSchema.nullable() }],
      PreviewArtifactSchema.nullable(),
    ),
    defineDirectInvocation(
      "getViewerState",
      [
        {
          name: "input",
          schema: ViewerSessionQuerySchema,
          acceptsUndefined: true,
        },
      ],
      ActiveViewerStateSchema.nullable(),
    ),
    defineDirectInvocation(
      "syncViewerState",
      [{ name: "input", schema: SyncViewerStateInputSchema }],
      ActiveViewerStateSchema.nullable(),
    ),
  ]);

export const TYPERT = Object.freeze({
  package: PLUGIN_ID,
  face: "host" as const,
  schemas: Object.freeze([] as const),
  invocations: TYPERT_INVOCATIONS,
  model: Object.freeze({
    services: Object.freeze([] as const),
    events: Object.freeze([] as const),
    objects: Object.freeze([] as const),
  }),
});

export const TYPERT_REMOTE = Object.freeze({
  package: PLUGIN_ID,
  descriptors: TYPERT_INVOCATIONS,
});

export type RemoteResult<T> =
  | { ok: true; value: T; data?: T }
  | { ok: true; data: T; value?: T }
  | {
      ok: false;
      error: { message?: string; code?: string; details?: unknown };
    };

function isRemoteResultEnvelope<T>(
  value: T | RemoteResult<T>,
): value is RemoteResult<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    typeof value.ok === "boolean" &&
    ("value" in value || "data" in value || "error" in value)
  );
}

export function unwrapRemoteResult<T>(value: T | RemoteResult<T>): T {
  if (!isRemoteResultEnvelope(value)) {
    return value;
  }
  if (value.ok) {
    return (
      "value" in value && value.value !== undefined ? value.value : value.data
    ) as T;
  }
  throw new Error(
    value.error.message ?? value.error.code ?? "Remote RPC error",
  );
}
