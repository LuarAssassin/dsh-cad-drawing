import type { z } from "zod";
import type { Bounds, Diagnostics } from "../../shared/cli-types.ts";
import type { DeepLinkTarget } from "../../shared/deep-link.ts";
import type {
  DshPluginContext,
  DshToolDefinition,
  DshToolExecuteContext,
  PluginSettingsState,
  ToolPresentationMeta,
  ToolPresentationWarning,
} from "../../shared/types.ts";
import type { DesktopAppManager } from "../bootstrap/desktop-app.ts";
import type { BinaryAssetService } from "../bridge/binary-routes.ts";
import type { CadSessionCoordinator } from "../bridge/session-coordinator.ts";
import type { SessionCwdResolver } from "../bridge/session-cwd.ts";
import type { CadDocumentKernel } from "../kernel/document-kernel.ts";
import type { DshCadWorkspaceStore } from "../workspace/dsh-cad-store.ts";
import { z as zod } from "zod";
import { buildMiaotuDeepLink } from "../../shared/deep-link.ts";
import { toLosslessJson } from "../../shared/lossless-json.ts";
import {
  hasDiagnosticsWarning,
  MiaotuPluginError,
} from "../../shared/types.ts";
import {
  assertLocalExecutionHost,
  extractExecSessionId,
  resolvePathWithCwd,
} from "../bridge/session-cwd.ts";
import { resolveSafeDrawingPath } from "../kernel/document-kernel.ts";

export interface CadToolDeps {
  ctx?: DshPluginContext;
  kernel: CadDocumentKernel;
  workspaceStore: DshCadWorkspaceStore;
  coordinator: CadSessionCoordinator;
  assets: BinaryAssetService;
  desktopAppManager: DesktopAppManager;
  getSettings: () => PluginSettingsState;
  resolveSessionCwd: SessionCwdResolver;
}

export function nullableSchema(
  inner: Record<string, unknown>,
): Record<string, unknown> {
  return { oneOf: [inner, { type: "null" }] };
}

export const STR_S: Record<string, unknown> = { type: "string" };
export const NUM_S: Record<string, unknown> = { type: "number" };
export const INT_S: Record<string, unknown> = { type: "integer" };
export const BOOL_S: Record<string, unknown> = { type: "boolean" };

export function arrSchema(
  items: Record<string, unknown>,
  description?: string,
): Record<string, unknown> {
  return description
    ? { type: "array", items, description }
    : { type: "array", items };
}

export function objSchema(
  required: readonly string[],
  properties: Record<string, unknown>,
  additionalProperties: boolean | Record<string, unknown> = false,
): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties,
    ...(required.length > 0 ? { required: [...required] } : {}),
    properties,
  };
}

export const ASSET_TOKEN_SCHEMA = objSchema(["token", "route", "mediaType"], {
  token: STR_S,
  route: nullableSchema(STR_S),
  mediaType: STR_S,
  fileName: STR_S,
  bytes: INT_S,
  width: INT_S,
  height: INT_S,
});

export const IMAGE_ATTACHMENT_SCHEMA = objSchema(
  ["attachmentId", "mediaType", "bytes", "width", "height"],
  {
    attachmentId: STR_S,
    mediaType: {
      type: "string",
      enum: ["image/png", "image/jpeg", "image/webp", "image/gif"],
    },
    bytes: INT_S,
    width: INT_S,
    height: INT_S,
    name: STR_S,
    originalDimensions: objSchema(["width", "height"], {
      width: INT_S,
      height: INT_S,
    }),
  },
);

export const FILE_PARAM_SCHEMA: Record<string, unknown> = {
  type: "string",
  description:
    "Path to a .dwg, .dxf, or .ncad drawing file (relative to the session working directory). Omit to target the drawing currently open in the right-sidebar CAD viewer.",
};

export const LAYOUT_PARAM_SCHEMA: Record<string, unknown> = {
  type: "string",
  description: "Optional CAD layout name (defaults to Model or active layout).",
};

export const BBOX_PARAM_SCHEMA: Record<string, unknown> = {
  type: "array",
  items: { type: "number" },
  description: "World-coordinate bounding box [minX, minY, maxX, maxY].",
};

export const BOUNDS_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["min_x", "min_y", "max_x", "max_y"],
  properties: {
    min_x: { type: "number" },
    min_y: { type: "number" },
    max_x: { type: "number" },
    max_y: { type: "number" },
  },
};

export const DIAGNOSTICS_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: [
    "truncated",
    "entity_limit_hit",
    "segment_budget_hit",
    "triangle_budget_hit",
    "missing_xrefs",
    "missing_font_count",
    "recovery_warnings",
  ],
  properties: {
    truncated: { type: "boolean" },
    entity_limit_hit: { type: "boolean" },
    segment_budget_hit: { type: "boolean" },
    triangle_budget_hit: { type: "boolean" },
    missing_xrefs: { type: "array", items: { type: "string" } },
    missing_font_count: { type: "integer" },
    recovery_warnings: { type: "integer" },
  },
};

export const VIEWER_MARKUP_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "a"],
  properties: {
    kind: { type: "string", enum: ["cloud", "arrow", "text"] },
    a: { type: "array", items: { type: "number" } },
    b: { type: "array", items: { type: "number" } },
    height: { type: "number" },
    text: { type: "string" },
  },
};

export const WorldBboxZod = zod
  .tuple([
    zod.number().finite(),
    zod.number().finite(),
    zod.number().finite(),
    zod.number().finite(),
  ])
  .refine(
    ([x0, y0, x1, y1]) => x0 < x1 && y0 < y1,
    "Expected bbox [minX, minY, maxX, maxY] with minX < maxX and minY < maxY",
  );

export const HexHandleZod = zod
  .string()
  .trim()
  .regex(/^[0-9A-F]+$/i, "Expected hexadecimal CAD entity handle")
  .transform((s) => s.toUpperCase());

export const LayerNamesZod = zod.array(zod.string().trim().min(1)).max(256);

export function parseToolInput<TSchema extends z.ZodType>(
  schema: TSchema,
  raw: unknown,
): z.infer<TSchema> {
  const parsed = schema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const pathPrefix = issue?.path.length ? `${issue.path.join(".")}: ` : "";
  throw new MiaotuPluginError(
    "INVALID_ARGS",
    `Invalid tool arguments: ${pathPrefix}${issue?.message ?? "validation failed"}`,
  );
}

export async function resolveToolDrawing(
  rawFile: string | undefined,
  exec: DshToolExecuteContext | undefined,
  deps: CadToolDeps,
): Promise<{
  filePath: string;
  sessionCwd: string | undefined;
  sessionId: string | undefined;
}> {
  assertLocalExecutionHost(exec, deps.ctx);
  const sessionId = extractExecSessionId(exec);
  const sessionCwd = await deps.resolveSessionCwd(exec);
  const trimmed = rawFile?.trim();
  if (trimmed) {
    const resolved = resolvePathWithCwd(trimmed, sessionCwd);
    return {
      filePath: resolveSafeDrawingPath(resolved),
      sessionCwd,
      sessionId,
    };
  }
  const activeOpen = deps.coordinator.resolveOpenFile(sessionId);
  if (!activeOpen) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "No `file` argument was provided and no CAD drawing is currently open in the right-sidebar viewer.",
    );
  }
  return {
    filePath: resolveSafeDrawingPath(activeOpen),
    sessionCwd,
    sessionId,
  };
}

export function toPresentationWarning(
  diag: Diagnostics | undefined,
): ToolPresentationWarning | undefined {
  if (!diag || !hasDiagnosticsWarning(diag)) return undefined;
  return {
    missingXrefs: diag.missing_xrefs,
    missingFontCount: diag.missing_font_count,
    truncated:
      diag.truncated ||
      diag.entity_limit_hit ||
      diag.segment_budget_hit ||
      diag.triangle_budget_hit,
  };
}

export function buildSafeDeepLink(target: DeepLinkTarget): string | undefined {
  try {
    return buildMiaotuDeepLink(target);
  } catch {
    return undefined;
  }
}

export function fmtN(n: number, digits = 2): string {
  const fixed = Number(n.toFixed(digits));
  return String(Object.is(fixed, -0) ? 0 : fixed);
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function formatBoundsText(b: Bounds | null | undefined): string {
  if (!b) return "none";
  return `[${fmtN(b.min_x)}, ${fmtN(b.min_y)}, ${fmtN(b.max_x)}, ${fmtN(b.max_y)}]`;
}

export function formatDiagnosticsLine(diag: Diagnostics | undefined): string {
  if (!diag || !hasDiagnosticsWarning(diag)) return "";
  const parts: string[] = [];
  if (diag.missing_xrefs.length > 0) {
    parts.push(`missing xrefs: ${diag.missing_xrefs.join(", ")}`);
  }
  if (diag.missing_font_count > 0) {
    parts.push(`missing fonts: ${diag.missing_font_count}`);
  }
  if (
    diag.truncated ||
    diag.entity_limit_hit ||
    diag.segment_budget_hit ||
    diag.triangle_budget_hit
  ) {
    parts.push("geometry/result budget hit");
  }
  return parts.length > 0 ? `Warnings: ${parts.join(" | ")}` : "";
}

export function toMetaRecord(
  meta: ToolPresentationMeta,
): Record<string, unknown> {
  return { ...meta };
}

export function enforceLosslessToolBoundary<
  TInput = unknown,
  TOutput = unknown,
>(definition: DshToolDefinition<TInput, TOutput>): DshToolDefinition {
  const origOutput = definition.output;
  return {
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    ...(definition.isConcurrencySafe
      ? { isConcurrencySafe: definition.isConcurrencySafe }
      : {}),
    output: {
      schema: origOutput.schema,
      render: (args, value) =>
        toLosslessJson(origOutput.render(args as TInput, value as TOutput)),
      ...(origOutput.presentationMeta
        ? {
            presentationMeta: (args, value) =>
              toLosslessJson(
                origOutput.presentationMeta!(args as TInput, value as TOutput),
              ),
          }
        : {}),
    },
    execute: async (input, context) => {
      const raw = await definition.execute(input as TInput, context);
      return toLosslessJson(raw);
    },
  };
}
