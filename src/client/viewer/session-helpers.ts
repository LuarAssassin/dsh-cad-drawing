import type { Bounds } from "../../shared/cli-types.ts";
import type {
  MiaotuRpcApi,
  PreviewArtifact,
  ViewerBridgeCommand,
  ViewerMarkup,
} from "../../shared/types.ts";
import type { DetailRequest } from "../../shared/viewport-camera.ts";
import type { RefineDetailSurfaceInput } from "../canvas/use-viewport-refine.ts";
import { resolveAssetObjectUrl } from "../shell/asset-url.ts";

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function sameDrawingTarget(
  candidate: string | null | undefined,
  target: string,
): boolean {
  if (!candidate) return false;
  const a = candidate.replaceAll("\\", "/");
  const b = target.replaceAll("\\", "/");
  if (a === b) return true;
  if (!a.startsWith("/") && b.endsWith(`/${a}`)) return true;
  if (!b.startsWith("/") && a.endsWith(`/${b}`)) return true;
  return false;
}

export function applyBridgeCommandToArtifact(
  prev: PreviewArtifact | null,
  cmd: ViewerBridgeCommand,
): PreviewArtifact | null {
  if (!prev) return prev;
  return {
    ...prev,
    ...(cmd.theme ? { theme: cmd.theme } : {}),
    ...(cmd.hideLayers ? { hiddenLayers: cmd.hideLayers } : {}),
    ...(cmd.dimLayers ? { dimmedLayers: cmd.dimLayers } : {}),
    ...(cmd.marks !== undefined ? { marks: cmd.marks } : {}),
    ...(cmd.highlights !== undefined ? { highlights: cmd.highlights } : {}),
    ...(cmd.highlightHandle !== undefined
      ? {
          highlightHandle: cmd.highlightHandle ?? undefined,
          highlightBounds: cmd.highlightBounds ?? null,
        }
      : {}),
  };
}

export function resolveBridgeCommandFocusBounds(
  cmd: ViewerBridgeCommand,
): Bounds | null | undefined {
  if (cmd.bbox) {
    return {
      min_x: cmd.bbox[0],
      min_y: cmd.bbox[1],
      max_x: cmd.bbox[2],
      max_y: cmd.bbox[3],
    };
  }
  return cmd.highlightBounds;
}

export async function fetchRasterViewportDetail(
  api: MiaotuRpcApi,
  baseArtifact: PreviewArtifact,
  detail: DetailRequest,
  marks: ViewerMarkup[],
  requestKey: string,
): Promise<RefineDetailSurfaceInput | null> {
  if (!baseArtifact.sourceDrawing) return null;
  const res = await api.viewerQuery({
    kind: "rasterViewport",
    path: baseArtifact.sourceDrawing,
    layout: baseArtifact.layout,
    theme: baseArtifact.theme,
    sheet: baseArtifact.activeSheet ?? undefined,
    bbox: detail.bbox,
    width: detail.width,
    height: detail.height,
    hideLayers: baseArtifact.hiddenLayers,
    dimLayers: baseArtifact.dimmedLayers,
    marks,
    highlightHandle: baseArtifact.highlightHandle,
    requestKey,
  });
  if (res.kind !== "rasterViewport") return null;
  const { url, revoke } = await resolveAssetObjectUrl(api, res.asset);
  return {
    imageDataUrl: url,
    width: res.width,
    height: res.height,
    viewportBounds: res.viewportBounds,
    filePath: baseArtifact.sourceDrawing,
    elapsedMs: res.elapsedMs,
    revoke,
  };
}
