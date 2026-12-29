import type {
  ActiveViewerState,
  DshToolExecuteContext,
  PreviewArtifact,
  SyncViewerStateInput,
} from "../shared/types.ts";

const DEFAULT_SESSION_KEY = "__default__";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cleanSessionId(sessionId: string | undefined): string | undefined {
  const trimmed = sessionId?.trim();
  return trimmed || undefined;
}

export function extractSessionIdFromScope(scope: unknown): string | undefined {
  if (!isRecord(scope)) return undefined;
  if (typeof scope.sessionId === "string") {
    return cleanSessionId(scope.sessionId);
  }
  if (isRecord(scope.session) && typeof scope.session.id === "string") {
    return cleanSessionId(scope.session.id);
  }
  if (isRecord(scope.agent)) {
    return extractSessionIdFromScope(scope.agent);
  }
  return undefined;
}

export function extractExecSessionId(
  exec?: DshToolExecuteContext,
): string | undefined {
  if (!exec) return undefined;
  return (
    cleanSessionId(exec.sessionId) ?? extractSessionIdFromScope(exec.agent)
  );
}

function bboxFromArtifact(
  artifact: PreviewArtifact,
): [number, number, number, number] | null {
  if (artifact.bbox) return artifact.bbox;
  const vb = artifact.viewportBounds;
  if (!vb) return null;
  return [vb.min_x, vb.min_y, vb.max_x, vb.max_y];
}

export class ViewerStateTracker {
  private readonly bySession = new Map<string, ActiveViewerState>();
  private latestOpenKey: string | null = null;
  private readonly onOpenSession?: (sessionId: string | undefined) => void;

  constructor(options?: {
    onOpenSession?: (sessionId: string | undefined) => void;
  }) {
    this.onOpenSession = options?.onOpenSession;
  }

  sync(input: SyncViewerStateInput): ActiveViewerState {
    const sessionId = cleanSessionId(input.sessionId);
    const key = sessionId ?? DEFAULT_SESSION_KEY;
    const filePath = input.filePath?.trim() ? input.filePath.trim() : null;
    const open = Boolean(input.open && filePath);
    const state: ActiveViewerState = {
      ...(sessionId ? { sessionId } : {}),
      open,
      filePath: open ? filePath : null,
      ...(open && input.title ? { title: input.title } : {}),
      ...(open && input.layout ? { layout: input.layout } : {}),
      ...(open && input.activeSheet !== undefined
        ? { activeSheet: input.activeSheet }
        : {}),
      ...(open && input.sheetTitle !== undefined
        ? { sheetTitle: input.sheetTitle }
        : {}),
      ...(open && input.units ? { units: input.units } : {}),
      ...(open && input.theme ? { theme: input.theme } : {}),
      ...(open && input.entityCount !== undefined
        ? { entityCount: input.entityCount }
        : {}),
      ...(open && input.layerCount !== undefined
        ? { layerCount: input.layerCount }
        : {}),
      ...(open && input.sheetCount !== undefined
        ? { sheetCount: input.sheetCount }
        : {}),
      ...(open && input.hiddenLayers?.length
        ? { hiddenLayers: [...input.hiddenLayers] }
        : {}),
      ...(open && input.dimmedLayers?.length
        ? { dimmedLayers: [...input.dimmedLayers] }
        : {}),
      ...(open && input.visibleBbox !== undefined
        ? { visibleBbox: input.visibleBbox }
        : {}),
      ...(open && input.marksCount !== undefined
        ? { marksCount: input.marksCount }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.bySession.set(key, state);
    if (open) {
      this.latestOpenKey = key;
      this.onOpenSession?.(sessionId);
    } else if (this.latestOpenKey === key) {
      this.latestOpenKey = this.findLatestOpenKey();
    }
    return state;
  }

  recordFromArtifact(
    artifact: PreviewArtifact | null,
    sessionId?: string,
  ): ActiveViewerState | null {
    const cleanId = cleanSessionId(sessionId);
    if (!artifact) {
      if (!cleanId && !this.bySession.has(DEFAULT_SESSION_KEY)) return null;
      return this.sync({ sessionId: cleanId, open: false, filePath: null });
    }
    const drawingFile = artifact.sourceDrawing ?? artifact.filePath;
    if (!drawingFile || artifact.kind === "pdf") {
      return this.get(cleanId);
    }
    const matchedSheet =
      artifact.activeSheet !== null && artifact.activeSheet !== undefined
        ? artifact.sheets?.find((s) => s.index === artifact.activeSheet)
        : undefined;
    return this.sync({
      sessionId: cleanId,
      open: true,
      filePath: drawingFile,
      title: artifact.title,
      layout: artifact.layout,
      activeSheet: artifact.activeSheet,
      sheetTitle: matchedSheet?.title ?? null,
      units: artifact.units,
      theme: artifact.theme,
      entityCount: artifact.entityCount,
      layerCount: artifact.layerCount ?? artifact.layers?.length,
      sheetCount: artifact.sheets?.length,
      hiddenLayers: artifact.hiddenLayers,
      dimmedLayers: artifact.dimmedLayers,
      visibleBbox: bboxFromArtifact(artifact),
      marksCount: artifact.marks?.length ?? 0,
    });
  }

  get(sessionId?: string): ActiveViewerState | null {
    const cleanId = cleanSessionId(sessionId);
    if (cleanId) {
      const exact = this.bySession.get(cleanId);
      if (exact) return exact;
      const fallback = this.bySession.get(DEFAULT_SESSION_KEY);
      return fallback?.open ? fallback : null;
    }
    if (this.latestOpenKey) {
      return this.bySession.get(this.latestOpenKey) ?? null;
    }
    return this.bySession.get(DEFAULT_SESSION_KEY) ?? null;
  }

  resolveOpenFile(sessionId?: string): string | null {
    const state = this.get(sessionId);
    return state?.open && state.filePath ? state.filePath : null;
  }

  hasOpenDrawing(sessionId?: string): boolean {
    return this.resolveOpenFile(sessionId) !== null;
  }

  clear(): void {
    this.bySession.clear();
    this.latestOpenKey = null;
  }

  private findLatestOpenKey(): string | null {
    let candidate: string | null = null;
    for (const [key, value] of this.bySession.entries()) {
      if (value.open && value.filePath) candidate = key;
    }
    return candidate;
  }
}
