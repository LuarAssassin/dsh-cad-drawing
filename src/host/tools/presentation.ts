import type {
  CliDiffResult,
  CliRenderResult,
  Diagnostics,
} from "../../shared/cli-types.ts";
import type {
  ContentBlock,
  PreviewArtifact,
  PreviewDrawingInput,
  RenderThemeMode,
  ToolPresentationMeta,
  ToolPresentationMetric,
  ToolPresentationWarning,
} from "../../shared/types.ts";
import * as path from "node:path";
import { buildMiaotuDeepLink } from "../../shared/deep-link.ts";
import { toLosslessJson } from "../../shared/lossless-json.ts";
import { hasDiagnosticsWarning } from "../../shared/types.ts";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractWarning(
  diagnostics: Diagnostics | undefined,
): ToolPresentationWarning | undefined {
  if (!diagnostics || !hasDiagnosticsWarning(diagnostics)) {
    return undefined;
  }
  return {
    missingXrefs: [...diagnostics.missing_xrefs],
    missingFontCount: diagnostics.missing_font_count,
    truncated:
      diagnostics.truncated ||
      diagnostics.entity_limit_hit ||
      diagnostics.segment_budget_hit ||
      diagnostics.triangle_budget_hit,
  };
}

export function formatWarningText(
  warning: ToolPresentationWarning | undefined,
): string {
  if (!warning) return "";
  const parts: string[] = [];
  if (warning.missingXrefs.length > 0) {
    parts.push(`missing ${warning.missingXrefs.length} Xref(s)`);
  }
  if (warning.missingFontCount > 0) {
    parts.push(`missing ${warning.missingFontCount} font(s)`);
  }
  if (warning.truncated) {
    parts.push("truncated geometry budget");
  }
  return parts.length > 0 ? ` | Warning: ${parts.join(", ")}` : "";
}

export function tryBuildDeepLink(target: {
  path?: string;
  layout?: string;
  sheet?: number;
  handle?: string;
}): string | undefined {
  if (!target.path) return undefined;
  try {
    return buildMiaotuDeepLink({
      path: target.path,
      layout: target.layout,
      sheet: target.sheet,
      handle: target.handle,
    });
  } catch {
    return undefined;
  }
}

export function makeTextBlock(summary: string): ContentBlock[] {
  return [{ type: "text", text: summary }];
}

export function buildPresentationMeta(input: {
  tool: string;
  title: string;
  kpiLine: string;
  elapsedMs?: number;
  diagnostics?: Diagnostics;
  details: ToolPresentationMetric[];
  previewArtifact?: PreviewArtifact;
  autoFocusSidebar?: boolean;
  sourcePath?: string;
  handle?: string;
  sheet?: number;
  layout?: string;
}): Record<string, unknown> {
  const warning = extractWarning(input.diagnostics);
  const deepLinkUri = tryBuildDeepLink({
    path: input.sourcePath,
    layout: input.layout,
    sheet: input.sheet,
    handle: input.handle,
  });

  const meta: ToolPresentationMeta = {
    tool: input.tool,
    title: input.title,
    kpiLine: input.kpiLine,
    offline: true,
    ...(input.elapsedMs !== undefined ? { elapsedMs: input.elapsedMs } : {}),
    ...(warning ? { warning } : {}),
    details: input.details,
    ...(input.previewArtifact
      ? { previewArtifact: input.previewArtifact }
      : {}),
    ...(input.autoFocusSidebar ? { autoFocusSidebar: true } : {}),
    ...(deepLinkUri ? { deepLinkUri } : {}),
    ...(input.sourcePath ? { sourcePath: input.sourcePath } : {}),
    ...(input.handle ? { handle: input.handle } : {}),
    ...(input.sheet !== undefined ? { sheet: input.sheet } : {}),
    ...(input.layout ? { layout: input.layout } : {}),
  };

  return toLosslessJson({ ...meta });
}

export function shortFileName(filePath: string): string {
  return path.basename(filePath) || filePath;
}

export type RenderTarget = Pick<
  PreviewDrawingInput,
  "sheet" | "layout" | "hideLayers" | "bbox"
> & {
  file?: string;
  handle?: string;
};

export function renderArtifact(
  input: RenderTarget,
  result: CliRenderResult,
): PreviewArtifact {
  const warning = extractWarning(result.diagnostics);
  const normalizedHandle = input.handle?.trim().toUpperCase() || undefined;
  const deepLinkUri = tryBuildDeepLink({
    path: input.file,
    layout: input.layout,
    sheet: input.sheet,
    handle: normalizedHandle,
  });
  return toLosslessJson({
    kind: "render",
    title: shortFileName(result.out_path),
    filePath: result.out_path,
    ...(input.file ? { sourceDrawing: input.file } : {}),
    width: result.width,
    height: result.height,
    bytes: result.bytes,
    viewportBounds: result.viewport_bounds,
    theme: result.theme,
    ...(input.layout ? { layout: input.layout } : {}),
    activeSheet: input.sheet ?? null,
    ...(input.hideLayers ? { hiddenLayers: input.hideLayers } : {}),
    ...(input.bbox ? { bbox: input.bbox } : {}),
    ...(normalizedHandle ? { highlightHandle: normalizedHandle } : {}),
    entityCount: result.entity_count,
    elapsedMs: result.elapsed_ms,
    ...(warning ? { warning } : {}),
    ...(deepLinkUri ? { deepLinkUri } : {}),
    updatedAt: new Date().toISOString(),
  });
}

export function diffArtifact(
  result: CliDiffResult,
  theme: RenderThemeMode,
): PreviewArtifact | undefined {
  if (!result.render_path) return undefined;
  const warning = extractWarning(result.diagnostics);
  const deepLinkUri = tryBuildDeepLink({ path: result.revised_file });
  return toLosslessJson({
    kind: "diff",
    title: `Diff · ${shortFileName(result.revised_file)}`,
    filePath: result.render_path,
    sourceDrawing: result.revised_file,
    viewportBounds: result.diff_bounds,
    theme,
    elapsedMs: result.elapsed_ms,
    ...(warning ? { warning } : {}),
    hotspotsCount: result.hotspots.length,
    addedSegments: result.added_segments,
    removedSegments: result.removed_segments,
    ...(deepLinkUri ? { deepLinkUri } : {}),
    updatedAt: new Date().toISOString(),
  });
}
