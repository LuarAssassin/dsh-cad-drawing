import type {
  ActiveViewerState,
  MiaotuRpcApi,
  PreviewArtifact,
  PreviewDrawingInput,
  SyncViewerStateInput,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../shared/types.ts";
import type { DetailRequest } from "../shared/viewport-camera.ts";
import * as React from "react";

export type ReconnectSubscribe = (listener: () => void) => () => void;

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
    highlightHandle: baseArtifact.highlightHandle,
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

function buildReopenInputFromState(
  state: ActiveViewerState,
): PreviewDrawingInput | null {
  if (!state.open || !state.filePath) return null;
  return {
    path: state.filePath,
    ...(state.layout ? { layout: state.layout } : {}),
    ...(state.activeSheet !== null && state.activeSheet !== undefined
      ? { sheet: state.activeSheet }
      : {}),
    ...(state.visibleBbox ? { bbox: state.visibleBbox } : {}),
    ...(state.theme ? { theme: state.theme } : {}),
    ...(state.hiddenLayers?.length ? { hideLayers: state.hiddenLayers } : {}),
    ...(state.dimmedLayers?.length ? { dimLayers: state.dimmedLayers } : {}),
    ...(state.highlightHandle
      ? { highlightHandle: state.highlightHandle }
      : {}),
    ...(state.marks?.length ? { marks: state.marks } : {}),
  };
}

export interface RestoredSessionPreview {
  artifact: PreviewArtifact | null;
  reopenInput: PreviewDrawingInput | null;
}

export async function restoreSessionViewer(
  api: MiaotuRpcApi,
  sessionId?: string,
): Promise<RestoredSessionPreview> {
  if (!sessionId || typeof api.getViewerState !== "function") {
    return { artifact: await api.getLastPreview(), reopenInput: null };
  }
  const state = await api.getViewerState({ sessionId });
  if (!state?.open || !state.filePath) {
    return { artifact: null, reopenInput: null };
  }
  const last = await api.getLastPreview({ sessionId });
  if (last && (last.sourceDrawing ?? last.filePath) === state.filePath) {
    return {
      artifact: {
        ...last,
        ...(state.highlightHandle && !last.highlightHandle
          ? { highlightHandle: state.highlightHandle }
          : {}),
        ...(state.highlightBounds && !last.highlightBounds
          ? { highlightBounds: state.highlightBounds }
          : {}),
        ...(state.marks && !last.marks ? { marks: state.marks } : {}),
      },
      reopenInput: null,
    };
  }
  return {
    artifact: null,
    reopenInput: buildReopenInputFromState(state),
  };
}

export function mergePreviewMetadata(
  next: PreviewArtifact,
  base?: PreviewArtifact,
): PreviewArtifact {
  if (!base) return next;
  return {
    ...next,
    layers: next.layers ?? base.layers,
    sheets: next.sheets ?? base.sheets,
    layerCount: next.layerCount ?? base.layerCount,
    units: next.units ?? base.units,
  };
}

export function applyWebglStyleChanges(
  baseArtifact: PreviewArtifact,
  changes: Partial<PreviewDrawingInput>,
): PreviewArtifact | null {
  const keys = Object.keys(changes);
  const styleOnly =
    keys.length > 0 &&
    keys.every((key) =>
      ["theme", "hideLayers", "dimLayers", "marks"].includes(key),
    );
  if (!styleOnly) return null;
  return {
    ...baseArtifact,
    theme: changes.theme ?? baseArtifact.theme,
    hiddenLayers: changes.hideLayers ?? baseArtifact.hiddenLayers,
    dimmedLayers: changes.dimLayers ?? baseArtifact.dimmedLayers,
    marks: "marks" in changes ? changes.marks : baseArtifact.marks,
  };
}

export function buildSyncPayload(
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
  const effectiveMarks = marks ?? artifact.marks ?? [];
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
    ...(artifact.highlightHandle
      ? { highlightHandle: artifact.highlightHandle }
      : {}),
    ...(artifact.highlightBounds
      ? { highlightBounds: artifact.highlightBounds }
      : {}),
    marksCount: effectiveMarks.length,
    ...(effectiveMarks.length > 0 ? { marks: effectiveMarks.slice(-50) } : {}),
    ...(measurements && measurements.length > 0
      ? { measurements: measurements.slice(-50) }
      : {}),
  };
}

export interface ViewerSyncOptions {
  visible?: boolean;
  hydrating?: boolean;
  tabSignal?: AbortSignal;
  subscribeReconnect?: ReconnectSubscribe;
}

export function useViewerSync(
  api: MiaotuRpcApi | null | undefined,
  sessionId: string | undefined,
  artifact: PreviewArtifact | null,
  visibleBbox: [number, number, number, number] | null,
  options: ViewerSyncOptions | boolean = true,
  marks?: ViewerMarkup[],
  measurements?: ViewerSyncedMeasurement[],
): void {
  const opts: ViewerSyncOptions =
    typeof options === "boolean" ? { visible: options } : options;
  const visible = opts.visible ?? true;
  const hydrating = opts.hydrating ?? false;
  const { tabSignal, subscribeReconnect } = opts;

  const latestApi = React.useRef(api);
  const latestSession = React.useRef(sessionId);
  const latestPayload = React.useRef<SyncViewerStateInput | null>(null);
  const hadOpenRef = React.useRef(false);
  latestApi.current = api;
  latestSession.current = sessionId;

  const payload = React.useMemo(
    () =>
      buildSyncPayload(sessionId, artifact, visibleBbox, marks, measurements),
    [sessionId, artifact, visibleBbox, marks, measurements],
  );
  latestPayload.current = payload;

  const pushLatestOpen = React.useCallback(() => {
    const current = latestPayload.current;
    const syncFn = latestApi.current?.syncViewerState;
    if (!current?.open || typeof syncFn !== "function") return;
    void syncFn(current).catch(() => {
      setTimeout(() => {
        const retry = latestPayload.current;
        if (retry?.open) {
          void latestApi.current?.syncViewerState?.(retry).catch(() => {});
        }
      }, 1200);
    });
  }, []);

  React.useEffect(() => {
    const syncFn = api?.syncViewerState;
    if (typeof syncFn !== "function" || hydrating) return;
    if (!payload.open) {
      if (!hadOpenRef.current) return;
      hadOpenRef.current = false;
      void syncFn(payload).catch(() => {});
      return;
    }
    hadOpenRef.current = true;
    if (!visible) return;
    const timer = setTimeout(
      () => {
        pushLatestOpen();
      },
      visibleBbox ? 180 : 0,
    );
    return () => clearTimeout(timer);
  }, [api, hydrating, payload, visible, visibleBbox, pushLatestOpen]);

  React.useEffect(() => {
    const offReconnect = subscribeReconnect?.(() => {
      pushLatestOpen();
    });
    const onWake = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      pushLatestOpen();
    };
    if (typeof window !== "undefined") {
      window.addEventListener("focus", onWake);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onWake);
    }
    return () => {
      offReconnect?.();
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", onWake);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onWake);
      }
    };
  }, [subscribeReconnect, pushLatestOpen]);

  React.useEffect(() => {
    if (!tabSignal) return;
    const onCloseTab = () => {
      if (!hadOpenRef.current) return;
      hadOpenRef.current = false;
      const sid = latestSession.current;
      void latestApi.current
        ?.syncViewerState?.({
          ...(sid ? { sessionId: sid } : {}),
          open: false,
          filePath: null,
        })
        .catch(() => {});
    };
    if (tabSignal.aborted) {
      onCloseTab();
      return;
    }
    tabSignal.addEventListener("abort", onCloseTab, { once: true });
    return () => tabSignal.removeEventListener("abort", onCloseTab);
  }, [tabSignal]);

  React.useEffect(() => {
    return () => {
      if (!hadOpenRef.current) return;
      if (tabSignal && !tabSignal.aborted) return;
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
  }, [tabSignal]);
}
