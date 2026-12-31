import type { Bounds } from "./cli-types.ts";
import type { WorldBbox } from "./file-resource.ts";

export type Point = [number, number];

export type SyncedMeasurementKind =
  | "distance"
  | "polyline"
  | "area"
  | "count"
  | "arc"
  | "angle";

export type ViewerMarkup =
  | { kind: "cloud"; a: Point; b: Point }
  | { kind: "arrow"; a: Point; b: Point }
  | { kind: "text"; a: Point; height: number; text: string };

export interface LedgerAnnotation {
  id: string;
  layer: string;
  author: "human" | "agent";
  kind: "cloud" | "arrow" | "text";
  points: Point[];
  label?: string;
  height?: number;
  linkedHandles?: string[];
  createdAt: string;
}

export interface LedgerMeasurement {
  id: string;
  category: string;
  author: "human" | "agent";
  kind: SyncedMeasurementKind;
  points: Point[];
  value: number;
  segments: number[];
  units?: string;
}

export interface LedgerTakeoffItem {
  id: string;
  module: string;
  name: string;
  unit: string;
  quantity: number;
  formula: string;
  sourceHandles: string[];
  highlightColor?: string;
  verifiedByHuman: boolean;
}

export type AuditIssueSeverity = "error" | "warning" | "info";
export type AuditIssueStatus = "open" | "confirmed" | "dismissed";

export interface LedgerAuditIssue {
  id: string;
  severity: AuditIssueSeverity;
  kind: string;
  summary: string;
  bbox?: WorldBbox | null;
  handles: string[];
  status: AuditIssueStatus;
}

export interface DrawingLedger {
  schemaVersion: 1;
  drawingPath: string;
  lastSeenSha256?: string;
  activeLayout?: string;
  layerOverrides?: {
    hidden: string[];
    dimmed: string[];
  };
  annotations: LedgerAnnotation[];
  measurements: LedgerMeasurement[];
  takeoffItems: LedgerTakeoffItem[];
  auditIssues: LedgerAuditIssue[];
  updatedAt: string;
  updatedBy?: string;
}

export interface NamedHighlightGroup {
  name: string;
  color?: string;
  handles: string[];
  bounds?: Bounds | null;
}

export interface PickedEntitySummary {
  handle: string;
  kind: string;
  layer: string;
  bounds: Bounds;
  width: number;
  height: number;
  length: number;
  closedArea: number;
  nearbyTexts: string[];
}

export function createEmptyDrawingLedger(
  drawingPath: string,
  nowIso = new Date().toISOString(),
): DrawingLedger {
  return {
    schemaVersion: 1,
    drawingPath,
    annotations: [],
    measurements: [],
    takeoffItems: [],
    auditIssues: [],
    updatedAt: nowIso,
  };
}

export function ledgerAnnotationToViewerMarkup(
  ann: LedgerAnnotation,
  defaultTextHeight = 60,
): ViewerMarkup | null {
  const p0 = ann.points[0];
  const p1 = ann.points[1];
  if (!p0) return null;
  if (ann.kind === "text") {
    const text = ann.label?.trim();
    if (!text) return null;
    return {
      kind: "text",
      a: p0,
      height:
        ann.height && Number.isFinite(ann.height) && ann.height > 0
          ? ann.height
          : defaultTextHeight,
      text,
    };
  }
  if (!p1) return null;
  return {
    kind: ann.kind,
    a: p0,
    b: p1,
  };
}

export function ledgerAnnotationsToViewerMarkups(
  annotations: readonly LedgerAnnotation[],
  defaultTextHeight = 60,
): ViewerMarkup[] {
  const out: ViewerMarkup[] = [];
  for (const item of annotations) {
    const mark = ledgerAnnotationToViewerMarkup(item, defaultTextHeight);
    if (mark) out.push(mark);
  }
  return out;
}

export function viewerMarkupToLedgerAnnotation(
  mark: ViewerMarkup,
  options: {
    id: string;
    layer?: string;
    author?: "human" | "agent";
    linkedHandles?: string[];
    createdAt?: string;
  },
): LedgerAnnotation {
  const base = {
    id: options.id,
    layer: options.layer ?? "审图红线",
    author: options.author ?? "human",
    createdAt: options.createdAt ?? new Date().toISOString(),
    ...(options.linkedHandles?.length
      ? { linkedHandles: [...options.linkedHandles] }
      : {}),
  };
  if (mark.kind === "text") {
    return {
      ...base,
      kind: "text",
      points: [mark.a],
      label: mark.text,
      height: mark.height,
    };
  }
  return {
    ...base,
    kind: mark.kind,
    points: [mark.a, mark.b],
  };
}
