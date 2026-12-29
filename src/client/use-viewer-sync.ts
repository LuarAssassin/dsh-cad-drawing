import type {
  MiaotuRpcApi,
  PreviewArtifact,
  PreviewDrawingInput,
  SyncViewerStateInput,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../shared/types.ts";
import type { DetailRequest } from "../shared/viewport-camera.ts";
import * as React from "react";

export function buildPreviewUpdateInput(
  baseArtifact: PreviewArtifact,
  requestKey: string,
  changes: Partial<PreviewDrawingInput>,
): PreviewDrawingInput {
  const input: PreviewDrawingInput = {
    path: baseArtifact.sourceDrawing ?? baseArtifact.filePath,
    requestKey,
    theme: baseArtifact.theme,
    sheet: baseArtifact.activeSheet ?? undefined,
    layout: baseArtifact.layout,
    hideLayers: baseArtifact.hiddenLayers,
    dimLayers: baseArtifact.dimmedLayers,
    marks: baseArtifact.marks,
    bbox: baseArtifact.bbox,
    includeMetadata: !baseArtifact.layers && !baseArtifact.sheets,
    ...changes,
  };
  if (input.sheet === (baseArtifact.activeSheet ?? undefined)) {
    const clampDim = (value?: number) =>
      value ? Math.min(4096, Math.max(256, value)) : undefined;
    input.width = clampDim(baseArtifact.width);
    input.height = clampDim(baseArtifact.height);
  }
  return input;
}

export function buildDetailPreviewInput(
  baseArtifact: PreviewArtifact,
  requestKey: string,
  detail: DetailRequest,
): PreviewDrawingInput {
  return {
    path: baseArtifact.sourceDrawing ?? baseArtifact.filePath,
    theme: baseArtifact.theme,
    layout: baseArtifact.layout,
    sheet: baseArtifact.activeSheet ?? undefined,
    hideLayers: baseArtifact.hiddenLayers,
    dimLayers: baseArtifact.dimmedLayers,
    marks: baseArtifact.marks,
    bbox: detail.bbox,
    width: detail.width,
    height: detail.height,
    includeMetadata: false,
    viewportOnly: true,
    requestKey,
  };
}

function fallbackBbox(
  artifact: PreviewArtifact,
): [number, number, number, number] | null {
  if (artifact.bbox) return artifact.bbox;
  const vb = artifact.viewportBounds;
  if (!vb) return null;
  return [vb.min_x, vb.min_y, vb.max_x, vb.max_y];
}

export function buildCanvasResetKey(artifact: PreviewArtifact): string {
  const vb = artifact.viewportBounds;
  const boundsToken = vb
    ? `${vb.min_x},${vb.min_y},${vb.max_x},${vb.max_y}`
    : "";
  return [
    artifact.sourceDrawing ?? artifact.filePath,
    artifact.layout ?? "",
    artifact.activeSheet ?? "",
    artifact.bbox?.join(",") ?? "",
    boundsToken,
    artifact.kind,
  ].join(":");
}

export async function fetchSessionLastPreview(
  api: MiaotuRpcApi,
  sessionId?: string,
): Promise<PreviewArtifact | null> {
  if (!sessionId || typeof api.getViewerState !== "function") {
    return api.getLastPreview();
  }
  const state = await api.getViewerState({ sessionId });
  if (!state?.open || !state.filePath) {
    return null;
  }
  const last = await api.getLastPreview();
  if (!last) return null;
  return (last.sourceDrawing ?? last.filePath) === state.filePath ? last : null;
}

function buildSyncPayload(
  sessionId: string | undefined,
  artifact: PreviewArtifact | null,
  visibleBbox: [number, number, number, number] | null,
  marks?: ViewerMarkup[],
  measurements?: ViewerSyncedMeasurement[],
): SyncViewerStateInput {
  const drawingFile = artifact?.sourceDrawing ?? artifact?.filePath ?? null;
  if (!artifact || !drawingFile || artifact.kind === "pdf") {
    return {
      ...(sessionId ? { sessionId } : {}),
      open: false,
      filePath: null,
    };
  }
  const effectiveMarks =
    marks && marks.length > 0 ? marks : (artifact.marks ?? []);
  const matchedSheet =
    artifact.activeSheet !== null && artifact.activeSheet !== undefined
      ? artifact.sheets?.find((s) => s.index === artifact.activeSheet)
      : undefined;
  return {
    ...(sessionId ? { sessionId } : {}),
    open: true,
    filePath: drawingFile,
    title: artifact.title,
    layout: artifact.layout,
    activeSheet: artifact.activeSheet ?? null,
    sheetTitle: matchedSheet?.title ?? null,
    units: artifact.units,
    theme: artifact.theme,
    entityCount: artifact.entityCount,
    layerCount: artifact.layerCount ?? artifact.layers?.length,
    sheetCount: artifact.sheets?.length,
    hiddenLayers: artifact.hiddenLayers,
    dimmedLayers: artifact.dimmedLayers,
    visibleBbox: visibleBbox ?? fallbackBbox(artifact),
    marksCount: effectiveMarks.length,
    ...(effectiveMarks.length > 0 ? { marks: effectiveMarks.slice(-50) } : {}),
    ...(measurements && measurements.length > 0
      ? { measurements: measurements.slice(-50) }
      : {}),
  };
}

export function useViewerSync(
  api: MiaotuRpcApi | null | undefined,
  sessionId: string | undefined,
  artifact: PreviewArtifact | null,
  visibleBbox: [number, number, number, number] | null,
  visible = true,
  marks?: ViewerMarkup[],
  measurements?: ViewerSyncedMeasurement[],
): void {
  const latestApi = React.useRef(api);
  const latestSession = React.useRef(sessionId);
  const hadOpenRef = React.useRef(false);
  latestApi.current = api;
  latestSession.current = sessionId;

  React.useEffect(() => {
    const syncFn = api?.syncViewerState;
    if (typeof syncFn !== "function") return;
    if (!visible) {
      if (hadOpenRef.current) {
        hadOpenRef.current = false;
        void syncFn({
          ...(sessionId ? { sessionId } : {}),
          open: false,
          filePath: null,
        }).catch(() => {});
      }
      return;
    }
    const payload = buildSyncPayload(
      sessionId,
      artifact,
      visibleBbox,
      marks,
      measurements,
    );
    hadOpenRef.current = payload.open;
    const timer = setTimeout(
      () => {
        void syncFn(payload).catch(() => {});
      },
      payload.open && visibleBbox ? 180 : 0,
    );
    return () => clearTimeout(timer);
  }, [api, sessionId, artifact, visibleBbox, visible, marks, measurements]);

  React.useEffect(() => {
    return () => {
      if (!hadOpenRef.current) return;
      hadOpenRef.current = false;
      const syncFn = latestApi.current?.syncViewerState;
      if (typeof syncFn !== "function") return;
      const sid = latestSession.current;
      void syncFn({
        ...(sid ? { sessionId: sid } : {}),
        open: false,
        filePath: null,
      }).catch(() => {});
    };
  }, []);
}
