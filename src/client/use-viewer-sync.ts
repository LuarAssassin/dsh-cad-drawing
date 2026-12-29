import type {
  MiaotuRpcApi,
  PreviewArtifact,
  SyncViewerStateInput,
} from "../shared/types.ts";
import * as React from "react";

function fallbackBbox(
  artifact: PreviewArtifact,
): [number, number, number, number] | null {
  if (artifact.bbox) return artifact.bbox;
  const vb = artifact.viewportBounds;
  if (!vb) return null;
  return [vb.min_x, vb.min_y, vb.max_x, vb.max_y];
}

function buildSyncPayload(
  sessionId: string | undefined,
  artifact: PreviewArtifact | null,
  visibleBbox: [number, number, number, number] | null,
): SyncViewerStateInput {
  const drawingFile = artifact?.sourceDrawing ?? artifact?.filePath ?? null;
  if (!artifact || !drawingFile || artifact.kind === "pdf") {
    return {
      ...(sessionId ? { sessionId } : {}),
      open: false,
      filePath: null,
    };
  }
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
    marksCount: artifact.marks?.length ?? 0,
  };
}

export function useViewerSync(
  api: MiaotuRpcApi | null | undefined,
  sessionId: string | undefined,
  artifact: PreviewArtifact | null,
  visibleBbox: [number, number, number, number] | null,
  visible = true,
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
    const payload = buildSyncPayload(sessionId, artifact, visibleBbox);
    hadOpenRef.current = payload.open;
    const timer = setTimeout(
      () => {
        void syncFn(payload).catch(() => {});
      },
      payload.open && visibleBbox ? 200 : 0,
    );
    return () => clearTimeout(timer);
  }, [api, sessionId, artifact, visibleBbox, visible]);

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
