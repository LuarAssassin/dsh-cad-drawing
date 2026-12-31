import type {
  ActiveViewerState,
  DrawingSessionDescriptor,
  MiaotuRpcApi,
  OpenDrawingSessionInput,
  PickedEntitySummary,
  PreviewArtifact,
  SyncViewerStateInput,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import { ledgerAnnotationsToViewerMarkups } from "../../shared/types.ts";

export interface StyleChangesInput extends Partial<OpenDrawingSessionInput> {
  unlockLayers?: string[];
}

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
    layouts: desc.layouts,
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
    ...(desc.hasOriginalBackup !== undefined
      ? {
          hasOriginalBackup: desc.hasOriginalBackup,
          originalBackupPath: desc.originalBackupPath ?? null,
        }
      : {}),
    ledger: desc.ledger,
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

function buildReopenInputFromState(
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

export function isStyleOnlyChanges(changes: StyleChangesInput): boolean {
  const keys = Object.keys(changes);
  return (
    keys.length > 0 &&
    keys.every((key) =>
      ["theme", "hideLayers", "dimLayers", "unlockLayers", "marks"].includes(
        key,
      ),
    )
  );
}

export function applyWebglStyleChanges(
  baseArtifact: PreviewArtifact,
  changes: StyleChangesInput,
): PreviewArtifact | null {
  if (!isStyleOnlyChanges(changes)) return null;
  return {
    ...baseArtifact,
    theme: changes.theme ?? baseArtifact.theme,
    hiddenLayers: changes.hideLayers ?? baseArtifact.hiddenLayers,
    dimmedLayers: changes.dimLayers ?? baseArtifact.dimmedLayers,
    unlockedLayers: changes.unlockLayers ?? baseArtifact.unlockedLayers,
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
