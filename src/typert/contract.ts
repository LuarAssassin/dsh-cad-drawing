import { z } from "zod";
import { PLUGIN_ID, TYPERT_NAMESPACE } from "../shared/types.ts";
import {
  ActiveViewerStateSchema,
  DrawingSessionDescriptorSchema,
  ExportFromViewerInputSchema,
  MutateLedgerInputSchema,
  MutateLedgerResultSchema,
  OpenDrawingSessionInputSchema,
  PdfColorModeSchema,
  PreviewArtifactSchema,
  RenderThemeModeSchema,
  SyncViewerStateInputSchema,
  ViewerExportResultSchema,
  ViewerQueryInputSchema,
  ViewerQueryResultSchema,
  ViewerSessionQuerySchema,
} from "./schemas.ts";

export { PreviewArtifactSchema, RenderThemeModeSchema };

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
  schemaVersion: z.number().int().min(1),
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
  addFontDir: z.string().optional(),
  removeFontDir: z.string().optional(),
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

export const PluginStateSnapshotSchema = z.strictObject({
  pluginVersion: z.string(),
  settings: PluginSettingsStateSchema,
  binary: BinaryStatusSchema,
  desktopApp: DesktopAppStatusSchema,
});

export const ManageBinaryInputSchema = z.strictObject({
  action: z.enum(["check", "download", "detectDesktop"]),
});

export const OpenDesktopInputSchema = z.strictObject({
  path: z.string(),
  layout: z.string().optional(),
  sheet: z.number().int().min(0).optional(),
  handle: z.string().optional(),
  isRemoteClient: z.boolean().optional(),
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
    defineDirectInvocation("getPluginState", [], PluginStateSnapshotSchema),
    defineDirectInvocation(
      "updatePluginSettings",
      [{ name: "patch", schema: PluginSettingsPatchSchema }],
      PluginStateSnapshotSchema,
    ),
    defineDirectInvocation(
      "manageBinary",
      [{ name: "input", schema: ManageBinaryInputSchema }],
      PluginStateSnapshotSchema,
    ),
    defineDirectInvocation(
      "syncSessionViewer",
      [{ name: "input", schema: SyncViewerStateInputSchema }],
      ActiveViewerStateSchema,
    ),
    defineDirectInvocation(
      "getSessionViewer",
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
      "openDrawingSession",
      [{ name: "input", schema: OpenDrawingSessionInputSchema }],
      DrawingSessionDescriptorSchema,
    ),
    defineDirectInvocation(
      "viewerQuery",
      [{ name: "input", schema: ViewerQueryInputSchema }],
      ViewerQueryResultSchema,
    ),
    defineDirectInvocation(
      "mutateLedger",
      [{ name: "input", schema: MutateLedgerInputSchema }],
      MutateLedgerResultSchema,
    ),
    defineDirectInvocation(
      "exportFromViewer",
      [{ name: "input", schema: ExportFromViewerInputSchema }],
      ViewerExportResultSchema,
    ),
    defineDirectInvocation(
      "openDesktopCompanion",
      [{ name: "input", schema: OpenDesktopInputSchema }],
      OpenDesktopResultSchema,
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
