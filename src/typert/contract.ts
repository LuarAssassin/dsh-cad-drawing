import { z } from "zod";
import { PLUGIN_ID, TYPERT_NAMESPACE } from "../shared/types.ts";

export const PdfColorModeSchema = z.enum(["paper", "mono", "color"]);
export const RenderThemeModeSchema = z.enum(["dark", "light"]);

export const BoundsSchema = z.strictObject({
  min_x: z.number(),
  min_y: z.number(),
  max_x: z.number(),
  max_y: z.number(),
});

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

export const PreviewArtifactSchema = z.strictObject({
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

export interface TypertParamDescriptor {
  name: string;
  schema: z.ZodType;
  optional?: boolean;
}

export interface TypertInvocationDescriptor {
  endpoint: string;
  params: readonly TypertParamDescriptor[];
  returns: z.ZodType;
}

export const TYPERT_INVOCATIONS = {
  getState: {
    endpoint: `${TYPERT_NAMESPACE}.getState`,
    params: [],
    returns: PluginStateSnapshotSchema,
  },
  updateSettings: {
    endpoint: `${TYPERT_NAMESPACE}.updateSettings`,
    params: [{ name: "patch", schema: PluginSettingsPatchSchema }],
    returns: PluginStateSnapshotSchema,
  },
  addFontDir: {
    endpoint: `${TYPERT_NAMESPACE}.addFontDir`,
    params: [{ name: "dir", schema: z.string() }],
    returns: PluginStateSnapshotSchema,
  },
  removeFontDir: {
    endpoint: `${TYPERT_NAMESPACE}.removeFontDir`,
    params: [{ name: "dir", schema: z.string() }],
    returns: PluginStateSnapshotSchema,
  },
  checkBinary: {
    endpoint: `${TYPERT_NAMESPACE}.checkBinary`,
    params: [],
    returns: PluginStateSnapshotSchema,
  },
  downloadBinary: {
    endpoint: `${TYPERT_NAMESPACE}.downloadBinary`,
    params: [],
    returns: PluginStateSnapshotSchema,
  },
  detectDesktopApp: {
    endpoint: `${TYPERT_NAMESPACE}.detectDesktopApp`,
    params: [],
    returns: PluginStateSnapshotSchema,
  },
  openInDesktop: {
    endpoint: `${TYPERT_NAMESPACE}.openInDesktop`,
    params: [{ name: "input", schema: OpenDesktopInputSchema }],
    returns: OpenDesktopResultSchema,
  },
  getLastPreview: {
    endpoint: `${TYPERT_NAMESPACE}.getLastPreview`,
    params: [],
    returns: PreviewArtifactSchema.nullable(),
  },
  setLastPreview: {
    endpoint: `${TYPERT_NAMESPACE}.setLastPreview`,
    params: [{ name: "artifact", schema: PreviewArtifactSchema.nullable() }],
    returns: PreviewArtifactSchema.nullable(),
  },
} as const satisfies Record<string, TypertInvocationDescriptor>;

export const TYPERT = {
  package: PLUGIN_ID,
  namespace: TYPERT_NAMESPACE,
  invocations: TYPERT_INVOCATIONS,
} as const;

export const TYPERT_REMOTE = {
  package: PLUGIN_ID,
  namespace: TYPERT_NAMESPACE,
  invocations: TYPERT_INVOCATIONS,
} as const;

export type RemoteResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { message?: string; code?: string } };

function isRemoteResultEnvelope<T>(
  value: T | RemoteResult<T>,
): value is RemoteResult<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    typeof value.ok === "boolean" &&
    ("data" in value || "error" in value)
  );
}

export function unwrapRemoteResult<T>(value: T | RemoteResult<T>): T {
  if (!isRemoteResultEnvelope(value)) {
    return value;
  }
  if (value.ok) {
    return value.data;
  }
  throw new Error(
    value.error.message ?? value.error.code ?? "Remote RPC error",
  );
}
