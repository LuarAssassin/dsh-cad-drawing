import type {
  ActiveViewerState,
  DrawingSessionDescriptor,
  MiaotuRpcApi,
  OpenDrawingSessionInput,
  PickedEntitySummary,
  PreviewArtifact,
  SyncViewerStateInput,
  ViewerBridgeCommand,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import * as React from "react";
import { ledgerAnnotationsToViewerMarkups } from "../../shared/types.ts";
import { getActivePreviewArtifact } from "../shell/preview-bus.ts";

export type ReconnectSubscribe = (listener: () => void) => () => void;

export const BACKGROUND_HIBERNATE_MS = 90_000;
const BRIDGE_POLL_MS = 1_200;

export function descriptorToPreviewArtifact(
  desc: DrawingSessionDescriptor,
): PreviewArtifact {
  const ledgerMarks = ledgerAnnotationsToViewerMarkups(desc.ledger.annotations);
  return {
    kind: "render",
    title: desc.title,
    filePath: desc.filePath,
    sourceDrawing: desc.filePath,
    layout: desc.activeLayout,
    activeSheet: desc.activeSheet,
    theme: desc.theme,
    units: desc.units,
    entityCount: desc.entityCount,
    layerCount: desc.layerCount,
    sheets: desc.sheets,
    layers: desc.layers,
    hiddenLayers: desc.hiddenLayers,
    dimmedLayers: desc.dimmedLayers,
    ...(desc.highlightHandle
      ? {
          highlightHandle: desc.highlightHandle,
          highlightBounds: desc.highlightBounds,
        }
      : {}),
    ...(desc.highlights ? { highlights: desc.highlights } : {}),
    ...(ledgerMarks.length > 0 ? { marks: ledgerMarks } : {}),
    ...(desc.raster
      ? {
          assetToken: desc.raster.token,
          assetRoute: desc.raster.route,
          width: desc.raster.width,
          height: desc.raster.height,
        }
      : {}),
    viewportBounds: desc.viewportBounds,
    snapSupported: desc.snapSupported,
    ...(desc.warning ? { warning: desc.warning } : {}),
    elapsedMs: desc.elapsedMs,
    updatedAt: desc.updatedAt,
  };
}

export function buildOpenSessionUpdateInput(
  baseArtifact: PreviewArtifact,
  sessionId: string | undefined,
  changes: Partial<OpenDrawingSessionInput>,
): OpenDrawingSessionInput {
  return {
    path: baseArtifact.sourceDrawing ?? baseArtifact.filePath,
    ...(sessionId ? { sessionId } : {}),
    theme: baseArtifact.theme,
    sheet: baseArtifact.activeSheet ?? undefined,
    layout: baseArtifact.layout,
    hideLayers: baseArtifact.hiddenLayers,
    dimLayers: baseArtifact.dimmedLayers,
    marks: baseArtifact.marks,
    bbox: baseArtifact.bbox,
    highlightHandle: baseArtifact.highlightHandle,
    ...changes,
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
    artifact.layout || "Model",
    artifact.activeSheet ?? "",
    artifact.bbox?.join(",") ?? "",
    boundsToken,
    artifact.kind,
  ].join(":");
}

export function buildReopenInputFromState(
  state: ActiveViewerState,
  sessionId?: string,
): OpenDrawingSessionInput | null {
  if (!state.open || !state.filePath) return null;
  return {
    path: state.filePath,
    ...(sessionId ? { sessionId } : {}),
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

export async function restoreSessionViewer(
  api: MiaotuRpcApi,
  sessionId?: string,
): Promise<{
  state: ActiveViewerState | null;
  reopenInput: OpenDrawingSessionInput | null;
}> {
  const state = await api.getSessionViewer(
    sessionId ? { sessionId } : undefined,
  );
  if (!state?.open || !state.filePath) {
    return { state: null, reopenInput: null };
  }
  return {
    state,
    reopenInput: buildReopenInputFromState(state, sessionId),
  };
}

export function applyWebglStyleChanges(
  baseArtifact: PreviewArtifact,
  changes: Partial<OpenDrawingSessionInput>,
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
  selectedHandles?: string[],
  selectedEntities?: PickedEntitySummary[],
  acknowledgeRevision?: number,
): SyncViewerStateInput {
  const drawingFile = artifact?.sourceDrawing ?? artifact?.filePath ?? null;
  if (!artifact || !drawingFile || artifact.kind === "pdf") {
    return {
      ...(sessionId ? { sessionId } : {}),
      open: false,
      filePath: null,
      ...(acknowledgeRevision !== undefined ? { acknowledgeRevision } : {}),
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
    selectedHandles: selectedHandles ?? [],
    selectedEntities: (selectedEntities ?? []).slice(0, 100),
    ...(artifact.highlightHandle
      ? { highlightHandle: artifact.highlightHandle }
      : {}),
    ...(artifact.highlightBounds
      ? { highlightBounds: artifact.highlightBounds }
      : {}),
    ...(artifact.highlights ? { highlights: artifact.highlights } : {}),
    marksCount: effectiveMarks.length,
    ...(effectiveMarks.length > 0 ? { marks: effectiveMarks.slice(-50) } : {}),
    ...(measurements && measurements.length > 0
      ? { measurements: measurements.slice(-50) }
      : {}),
    ...(acknowledgeRevision !== undefined ? { acknowledgeRevision } : {}),
  };
}

export interface ViewerSyncOptions {
  visible?: boolean;
  hydrating?: boolean;
  hibernateDelayMs?: number;
  tabSignal?: AbortSignal;
  subscribeReconnect?: ReconnectSubscribe;
  onBridgeCommand?: (cmd: ViewerBridgeCommand) => void;
}

export function useViewerSync(
  api: MiaotuRpcApi | null | undefined,
  sessionId: string | undefined,
  artifact: PreviewArtifact | null,
  visibleBbox: [number, number, number, number] | null,
  options: ViewerSyncOptions | boolean = true,
  marks?: ViewerMarkup[],
  measurements?: ViewerSyncedMeasurement[],
  selectedHandles?: string[],
  selectedEntities?: PickedEntitySummary[],
): { hibernated: boolean } {
  const opts: ViewerSyncOptions =
    typeof options === "boolean" ? { visible: options } : options;
  const visible = opts.visible ?? true;
  const hydrating = opts.hydrating ?? false;
  const hibernateDelayMs = opts.hibernateDelayMs ?? BACKGROUND_HIBERNATE_MS;
  const { tabSignal, subscribeReconnect, onBridgeCommand } = opts;

  const [hibernated, setHibernated] = React.useState(false);
  const lastSeenRevRef = React.useRef(0);
  const latestApi = React.useRef(api);
  const latestSession = React.useRef(sessionId);
  const latestVisible = React.useRef(visible);
  const latestPayload = React.useRef<SyncViewerStateInput | null>(null);
  const latestBridgeHandler = React.useRef(onBridgeCommand);
  const retryTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const hadOpenRef = React.useRef(false);
  latestApi.current = api;
  latestSession.current = sessionId;
  latestVisible.current = visible;
  latestBridgeHandler.current = onBridgeCommand;

  React.useEffect(() => {
    if (visible) {
      setHibernated(false);
      return;
    }
    const timer = setTimeout(setHibernated, hibernateDelayMs, true);
    return () => clearTimeout(timer);
  }, [visible, hibernateDelayMs]);

  const payload = React.useMemo(
    () =>
      buildSyncPayload(
        sessionId,
        artifact,
        visibleBbox,
        marks,
        measurements,
        selectedHandles,
        selectedEntities,
        lastSeenRevRef.current || undefined,
      ),
    [
      sessionId,
      artifact,
      visibleBbox,
      marks,
      measurements,
      selectedHandles,
      selectedEntities,
    ],
  );
  latestPayload.current = payload;

  const pushLatestOpen = React.useCallback(() => {
    const current = latestPayload.current;
    const syncFn = latestApi.current?.syncSessionViewer;
    if (!current?.open || typeof syncFn !== "function") return;
    void syncFn(current)
      .then((res) => {
        if (
          res.command &&
          res.command.revision > lastSeenRevRef.current &&
          latestBridgeHandler.current
        ) {
          lastSeenRevRef.current = res.command.revision;
          latestBridgeHandler.current(res.command);
        }
      })
      .catch(() => {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => {
          const retry = latestPayload.current;
          if (retry?.open && latestVisible.current) {
            void latestApi.current?.syncSessionViewer?.(retry).catch(() => {});
          }
        }, 1200);
      });
  }, []);

  React.useEffect(() => {
    const syncFn = api?.syncSessionViewer;
    if (typeof syncFn !== "function" || hydrating) return;
    if (!payload.open) {
      if (!hadOpenRef.current) return;
      hadOpenRef.current = false;
      void syncFn(payload).catch(() => {});
      return;
    }
    hadOpenRef.current = true;
    if (!visible) return;
    const timer = setTimeout(pushLatestOpen, visibleBbox ? 180 : 0);
    return () => clearTimeout(timer);
  }, [api, hydrating, payload, visible, visibleBbox, pushLatestOpen]);

  React.useEffect(() => {
    if (!api || !visible || !onBridgeCommand) return;
    const checkBridge = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      void api
        .getSessionViewer(sessionId ? { sessionId } : undefined)
        .then((state) => {
          if (
            state?.command &&
            state.command.revision > lastSeenRevRef.current
          ) {
            lastSeenRevRef.current = state.command.revision;
            latestBridgeHandler.current?.(state.command);
          }
        })
        .catch(() => {});
    };
    const interval = setInterval(checkBridge, BRIDGE_POLL_MS);
    return () => clearInterval(interval);
  }, [api, sessionId, visible, Boolean(onBridgeCommand)]);

  React.useEffect(() => {
    const offReconnect = subscribeReconnect?.(() => pushLatestOpen());
    const onWake = () => {
      if (!latestVisible.current) return;
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      pushLatestOpen();
    };
    if (typeof window !== "undefined") window.addEventListener("focus", onWake);
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", onWake);
    return () => {
      offReconnect?.();
      if (typeof window !== "undefined")
        window.removeEventListener("focus", onWake);
      if (typeof document !== "undefined")
        document.removeEventListener("visibilitychange", onWake);
    };
  }, [subscribeReconnect, pushLatestOpen]);

  const canCloseActiveSession = React.useCallback((): boolean => {
    const sid = latestSession.current;
    const currentFile = latestPayload.current?.filePath;
    if (!latestVisible.current && currentFile) {
      const busActive = getActivePreviewArtifact(sid);
      const busFile = busActive?.sourceDrawing ?? busActive?.filePath;
      if (busFile && busFile !== currentFile) {
        return false;
      }
    }
    return true;
  }, []);

  React.useEffect(() => {
    if (!tabSignal) return;
    const onCloseTab = () => {
      clearTimeout(retryTimerRef.current);
      if (!hadOpenRef.current) return;
      hadOpenRef.current = false;
      if (!canCloseActiveSession()) return;
      const sid = latestSession.current;
      void latestApi.current
        ?.syncSessionViewer?.({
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
  }, [tabSignal, canCloseActiveSession]);

  React.useEffect(() => {
    return () => {
      clearTimeout(retryTimerRef.current);
      if (!hadOpenRef.current) return;
      if (tabSignal && !tabSignal.aborted) return;
      hadOpenRef.current = false;
      if (!canCloseActiveSession()) return;
      const sid = latestSession.current;
      void latestApi.current
        ?.syncSessionViewer?.({
          ...(sid ? { sessionId: sid } : {}),
          open: false,
          filePath: null,
        })
        .catch(() => {});
    };
  }, [tabSignal, canCloseActiveSession]);

  return { hibernated };
}
