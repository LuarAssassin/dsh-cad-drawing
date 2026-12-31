import type { Bounds } from "../../shared/cli-types.ts";
import type { WorldBbox } from "../../shared/file-resource.ts";
import type {
  ActiveViewerState,
  NamedHighlightGroup,
  RenderThemeMode,
  SyncViewerStateInput,
  ViewerBridgeCommand,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import * as path from "node:path";

const DEFAULT_SESSION_KEY = "__default__";
const MAX_TRACKED_SESSIONS = 64;

function normalizeKey(sessionId?: string): string {
  const clean = sessionId?.trim();
  return clean && clean.length > 0 ? clean : DEFAULT_SESSION_KEY;
}

export interface DispatchViewerCommandInput {
  filePath: string;
  title?: string;
  layout?: string;
  sheet?: number | null;
  sheetTitle?: string | null;
  units?: string;
  entityCount?: number;
  layerCount?: number;
  sheetCount?: number;
  bbox?: WorldBbox | null;
  highlightHandle?: string | null;
  highlightBounds?: Bounds | null;
  highlights?: NamedHighlightGroup[];
  hideLayers?: string[];
  dimLayers?: string[];
  theme?: RenderThemeMode;
  marks?: ViewerMarkup[];
}

export class CadSessionCoordinator {
  private readonly sessions = new Map<string, ActiveViewerState>();
  private lastActiveKey: string = DEFAULT_SESSION_KEY;

  private pruneIfNeeded(): void {
    while (this.sessions.size > MAX_TRACKED_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      this.sessions.delete(oldest);
    }
  }

  get(sessionId?: string): ActiveViewerState | null {
    const clean = sessionId?.trim();
    if (clean) {
      return (
        this.sessions.get(clean) ??
        this.sessions.get(DEFAULT_SESSION_KEY) ??
        null
      );
    }
    let latestPending: ActiveViewerState | null = null;
    for (const state of this.sessions.values()) {
      if (state.command) latestPending = state;
    }
    if (latestPending) return latestPending;
    return (
      this.sessions.get(this.lastActiveKey) ??
      this.sessions.get(DEFAULT_SESSION_KEY) ??
      null
    );
  }

  resolveOpenFile(sessionId?: string): string | null {
    const state = this.get(sessionId);
    return state?.open && state.filePath ? state.filePath : null;
  }

  sync(input: SyncViewerStateInput): ActiveViewerState {
    const key = normalizeKey(input.sessionId);
    const prev = this.sessions.get(key);
    const now = new Date().toISOString();
    const bridgeRevision = prev?.bridgeRevision ?? 0;

    if (!input.open || !input.filePath) {
      if (
        !input.open &&
        input.filePath &&
        prev?.open &&
        prev.filePath &&
        prev.filePath !== input.filePath
      ) {
        return prev;
      }
      const closed: ActiveViewerState = {
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        bridgeRevision,
        open: false,
        filePath: null,
        command:
          input.acknowledgeRevision !== undefined &&
          prev?.command &&
          input.acknowledgeRevision >= prev.command.revision
            ? null
            : (prev?.command ?? null),
        updatedAt: now,
      };
      this.sessions.delete(key);
      this.sessions.set(key, closed);
      return closed;
    }

    const sameFile = prev?.filePath === input.filePath;
    const acked =
      input.acknowledgeRevision !== undefined &&
      prev?.command &&
      input.acknowledgeRevision >= prev.command.revision;
    const resolvedMarks =
      input.marks !== undefined
        ? input.marks
        : input.marksCount === 0
          ? undefined
          : sameFile
            ? prev?.marks
            : undefined;
    const resolvedMeasurements =
      input.measurements !== undefined
        ? input.measurements.length > 0
          ? input.measurements
          : undefined
        : undefined;

    const next: ActiveViewerState = {
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      bridgeRevision,
      open: true,
      filePath: input.filePath,
      title: input.title ?? path.basename(input.filePath),
      layout: input.layout ?? (sameFile ? prev?.layout : undefined),
      activeSheet:
        input.activeSheet !== undefined
          ? input.activeSheet
          : sameFile
            ? prev?.activeSheet
            : null,
      sheetTitle:
        input.sheetTitle !== undefined
          ? input.sheetTitle
          : sameFile
            ? prev?.sheetTitle
            : null,
      units: input.units ?? (sameFile ? prev?.units : undefined),
      theme: input.theme ?? (sameFile ? prev?.theme : undefined),
      entityCount:
        input.entityCount ?? (sameFile ? prev?.entityCount : undefined),
      layerCount: input.layerCount ?? (sameFile ? prev?.layerCount : undefined),
      sheetCount: input.sheetCount ?? (sameFile ? prev?.sheetCount : undefined),
      hiddenLayers:
        input.hiddenLayers ?? (sameFile ? prev?.hiddenLayers : undefined),
      dimmedLayers:
        input.dimmedLayers ?? (sameFile ? prev?.dimmedLayers : undefined),
      visibleBbox:
        input.visibleBbox !== undefined
          ? input.visibleBbox
          : sameFile
            ? prev?.visibleBbox
            : null,
      selectedHandles:
        input.selectedHandles !== undefined
          ? input.selectedHandles
          : sameFile
            ? prev?.selectedHandles
            : undefined,
      selectedEntities:
        input.selectedEntities !== undefined
          ? input.selectedEntities
          : sameFile
            ? prev?.selectedEntities
            : undefined,
      highlightHandle:
        input.highlightHandle !== undefined
          ? input.highlightHandle
          : sameFile
            ? prev?.highlightHandle
            : null,
      highlightBounds:
        input.highlightBounds !== undefined
          ? input.highlightBounds
          : sameFile
            ? prev?.highlightBounds
            : null,
      highlights:
        input.highlights !== undefined
          ? input.highlights
          : sameFile
            ? prev?.highlights
            : undefined,
      marksCount: input.marksCount ?? resolvedMarks?.length ?? 0,
      ...(resolvedMarks ? { marks: resolvedMarks } : {}),
      ...(resolvedMeasurements ? { measurements: resolvedMeasurements } : {}),
      command: acked ? null : (prev?.command ?? null),
      updatedAt: now,
    };

    this.sessions.delete(key);
    this.sessions.set(key, next);
    this.lastActiveKey = key;
    this.pruneIfNeeded();
    return next;
  }

  dispatchCommand(
    sessionId: string | undefined,
    cmd: DispatchViewerCommandInput,
  ): ActiveViewerState {
    const key = normalizeKey(sessionId);
    const prev = this.sessions.get(key);
    const nextRevision = (prev?.bridgeRevision ?? 0) + 1;
    const now = new Date().toISOString();
    const sameFile = prev?.filePath === cmd.filePath;

    const command: ViewerBridgeCommand = {
      revision: nextRevision,
      filePath: cmd.filePath,
      ...(cmd.layout !== undefined ? { layout: cmd.layout } : {}),
      ...(cmd.sheet !== undefined ? { sheet: cmd.sheet } : {}),
      ...(cmd.bbox !== undefined ? { bbox: cmd.bbox } : {}),
      ...(cmd.highlightHandle !== undefined
        ? { highlightHandle: cmd.highlightHandle }
        : {}),
      ...(cmd.highlightBounds !== undefined
        ? { highlightBounds: cmd.highlightBounds }
        : {}),
      ...(cmd.highlights !== undefined ? { highlights: cmd.highlights } : {}),
      ...(cmd.hideLayers !== undefined ? { hideLayers: cmd.hideLayers } : {}),
      ...(cmd.dimLayers !== undefined ? { dimLayers: cmd.dimLayers } : {}),
      ...(cmd.theme !== undefined ? { theme: cmd.theme } : {}),
      ...(cmd.marks !== undefined ? { marks: cmd.marks } : {}),
      requestedAt: now,
    };

    const nextMarks =
      cmd.marks !== undefined ? cmd.marks : sameFile ? prev?.marks : undefined;

    const next: ActiveViewerState = {
      ...(sessionId?.trim() ? { sessionId: sessionId.trim() } : {}),
      bridgeRevision: nextRevision,
      open: true,
      filePath: cmd.filePath,
      title: cmd.title ?? path.basename(cmd.filePath),
      layout: cmd.layout ?? (sameFile ? prev?.layout : undefined),
      activeSheet:
        cmd.sheet !== undefined
          ? cmd.sheet
          : sameFile
            ? (prev?.activeSheet ?? null)
            : null,
      sheetTitle:
        cmd.sheetTitle !== undefined
          ? cmd.sheetTitle
          : sameFile
            ? prev?.sheetTitle
            : null,
      units: cmd.units ?? (sameFile ? prev?.units : undefined),
      theme: cmd.theme ?? prev?.theme ?? "dark",
      entityCount:
        cmd.entityCount ?? (sameFile ? prev?.entityCount : undefined),
      layerCount: cmd.layerCount ?? (sameFile ? prev?.layerCount : undefined),
      sheetCount: cmd.sheetCount ?? (sameFile ? prev?.sheetCount : undefined),
      hiddenLayers:
        cmd.hideLayers ?? (sameFile ? prev?.hiddenLayers : undefined),
      dimmedLayers:
        cmd.dimLayers ?? (sameFile ? prev?.dimmedLayers : undefined),
      visibleBbox: cmd.bbox ?? (sameFile ? prev?.visibleBbox : null),
      selectedHandles: sameFile ? prev?.selectedHandles : undefined,
      selectedEntities: sameFile ? prev?.selectedEntities : undefined,
      highlightHandle:
        cmd.highlightHandle !== undefined
          ? cmd.highlightHandle
          : sameFile
            ? prev?.highlightHandle
            : null,
      highlightBounds:
        cmd.highlightBounds !== undefined
          ? cmd.highlightBounds
          : sameFile
            ? prev?.highlightBounds
            : null,
      highlights:
        cmd.highlights !== undefined
          ? cmd.highlights
          : sameFile
            ? prev?.highlights
            : undefined,
      marksCount: nextMarks?.length ?? 0,
      ...(nextMarks ? { marks: nextMarks } : {}),
      measurements: sameFile ? prev?.measurements : undefined,
      command,
      updatedAt: now,
    };

    this.sessions.delete(key);
    this.sessions.set(key, next);
    this.lastActiveKey = key;
    this.pruneIfNeeded();
    return next;
  }

  notifyLedgerUpdated(options: {
    drawingPath: string;
    sessionId?: string;
    marks?: ViewerMarkup[];
    measurements?: ViewerSyncedMeasurement[];
    highlights?: NamedHighlightGroup[];
  }): number {
    const absTarget = path.resolve(options.drawingPath);
    let latestRev = 0;
    const now = new Date().toISOString();

    for (const [key, state] of this.sessions.entries()) {
      const matchesFile =
        state.filePath !== null && path.resolve(state.filePath) === absTarget;
      const matchesSession =
        options.sessionId && key === normalizeKey(options.sessionId);
      if (!matchesFile && !matchesSession) continue;
      if (!matchesFile) continue;

      const nextRev = state.bridgeRevision + 1;
      latestRev = Math.max(latestRev, nextRev);
      const nextMarks = options.marks ?? state.marks;
      const updated: ActiveViewerState = {
        ...state,
        bridgeRevision: nextRev,
        ...(nextMarks !== undefined
          ? { marks: nextMarks, marksCount: nextMarks.length }
          : {}),
        ...(options.measurements !== undefined
          ? { measurements: options.measurements }
          : {}),
        ...(options.highlights !== undefined
          ? { highlights: options.highlights }
          : {}),
        command: {
          revision: nextRev,
          filePath: state.filePath!,
          ...(state.layout ? { layout: state.layout } : {}),
          ...(state.activeSheet !== undefined
            ? { sheet: state.activeSheet }
            : {}),
          ...(nextMarks !== undefined ? { marks: nextMarks } : {}),
          ...(options.highlights !== undefined
            ? { highlights: options.highlights }
            : {}),
          requestedAt: now,
        },
        updatedAt: now,
      };
      this.sessions.set(key, updated);
    }

    return latestRev;
  }

  clear(): void {
    this.sessions.clear();
    this.lastActiveKey = DEFAULT_SESSION_KEY;
  }
}
