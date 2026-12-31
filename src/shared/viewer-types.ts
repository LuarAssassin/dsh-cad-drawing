import type { Bounds } from "./cli-types.ts";
import type { WorldBbox } from "./file-resource.ts";
import type {
  AuditIssueStatus,
  DrawingLedger,
  NamedHighlightGroup,
  PickedEntitySummary,
  Point,
  SyncedMeasurementKind,
  ViewerMarkup,
} from "./ledger-types.ts";
import type { OpenVectorResult } from "./vector-types.ts";

export type {
  AuditIssueSeverity,
  AuditIssueStatus,
  DrawingLedger,
  LedgerAnnotation,
  LedgerAuditIssue,
  LedgerMeasurement,
  LedgerTakeoffItem,
  NamedHighlightGroup,
  PickedEntitySummary,
  Point,
  SyncedMeasurementKind,
  ViewerMarkup,
} from "./ledger-types.ts";
export {
  createEmptyDrawingLedger,
  ledgerAnnotationsToViewerMarkups,
  ledgerAnnotationToViewerMarkup,
  viewerMarkupToLedgerAnnotation,
} from "./ledger-types.ts";

export type PdfColorMode = "paper" | "mono" | "color";
export type RenderThemeMode = "dark" | "light";
export type PdfRange = "view" | "sheets" | "all";
export type TableFormat = "xlsx" | "csv";

export interface SearchMatch {
  handle: string;
  text: string;
  layer: string;
  bounds: Bounds;
  sheetIndex: number | null;
}

export interface SnapHit {
  x: number;
  y: number;
  kind: "endpoint" | "midpoint" | "intersection" | "nearest";
  distance: number;
}

export interface Measurement {
  kind: "distance" | "polyline" | "area";
  value: number;
  segments: number[];
  radius?: number | null;
}

export interface MeasurementRecord extends Measurement {
  category: string;
  points?: Point[];
}

export interface ViewerSyncedMeasurement {
  category: string;
  kind: SyncedMeasurementKind;
  value: number;
  segments: number[];
  points?: Point[];
  active?: boolean;
}

export type MeasurementTotals = Record<
  string,
  { length: number; area: number; count: number }
>;

export interface ToolPresentationWarning {
  missingXrefs: string[];
  missingFontCount: number;
  truncated: boolean;
}

export interface ToolPresentationMetric {
  label: string;
  value: string;
}

export interface AssetTokenDescriptor {
  token: string;
  route: string | null;
  mediaType: string;
  fileName?: string;
  bytes?: number;
  width?: number;
  height?: number;
}

export interface ViewerSheetSummary {
  index: number;
  title?: string | null;
  bounds?: Bounds;
  width: number;
  height: number;
  entityCount: number;
}

export interface ViewerLayerSummary {
  name: string;
  visible: boolean;
  entityCount: number;
  colorRgb?: [number, number, number];
}

export interface ViewerBridgeCommand {
  revision: number;
  filePath: string;
  layout?: string;
  sheet?: number | null;
  bbox?: WorldBbox | null;
  highlightHandle?: string | null;
  highlightBounds?: Bounds | null;
  highlights?: NamedHighlightGroup[];
  hideLayers?: string[];
  dimLayers?: string[];
  theme?: RenderThemeMode;
  marks?: ViewerMarkup[];
  requestedAt: string;
}

interface ViewerSessionFields {
  sessionId?: string;
  open: boolean;
  title?: string;
  layout?: string;
  activeSheet?: number | null;
  sheetTitle?: string | null;
  units?: string;
  theme?: RenderThemeMode;
  entityCount?: number;
  layerCount?: number;
  sheetCount?: number;
  hiddenLayers?: string[];
  dimmedLayers?: string[];
  visibleBbox?: WorldBbox | null;
  selectedHandles?: string[];
  selectedEntities?: PickedEntitySummary[];
  highlightHandle?: string | null;
  highlightBounds?: Bounds | null;
  highlights?: NamedHighlightGroup[];
  marksCount?: number;
  marks?: ViewerMarkup[];
  measurements?: ViewerSyncedMeasurement[];
}

export interface ActiveViewerState extends ViewerSessionFields {
  bridgeRevision: number;
  filePath: string | null;
  command?: ViewerBridgeCommand | null;
  updatedAt: string;
}

export interface SyncViewerStateInput extends ViewerSessionFields {
  filePath?: string | null;
  acknowledgeRevision?: number;
}

export interface OpenDrawingSessionInput {
  path: string;
  sessionId?: string;
  layout?: string;
  sheet?: number;
  theme?: RenderThemeMode;
  bbox?: WorldBbox;
  hideLayers?: string[];
  dimLayers?: string[];
  marks?: ViewerMarkup[];
  highlightHandle?: string;
  preferRaster?: boolean;
  width?: number;
  height?: number;
}

export interface DrawingSessionDescriptor {
  filePath: string;
  title: string;
  format: "dwg" | "dxf" | "ncad";
  units: string;
  activeLayout: string;
  layouts: string[];
  bounds: Bounds;
  viewportBounds: Bounds;
  entityCount: number;
  layerCount: number;
  sheets: ViewerSheetSummary[];
  layers: ViewerLayerSummary[];
  warning?: ToolPresentationWarning;
  docRevision: number;
  snapSupported: boolean;
  theme: RenderThemeMode;
  activeSheet: number | null;
  hiddenLayers: string[];
  dimmedLayers: string[];
  highlightHandle?: string;
  highlightBounds?: Bounds | null;
  highlights?: NamedHighlightGroup[];
  ledger: DrawingLedger;
  vector: OpenVectorResult;
  raster?: AssetTokenDescriptor | null;
  elapsedMs: number;
  updatedAt: string;
}

export type ViewerQueryInput =
  | {
      kind: "search";
      path: string;
      layout?: string;
      query: string;
      regex?: boolean;
      sheet?: number;
      offset?: number;
      limit?: number;
    }
  | {
      kind: "snap";
      path: string;
      layout?: string;
      x: number;
      y: number;
      tolerance: number;
      modeMask?: number;
      hideLayers?: string[];
    }
  | {
      kind: "pick";
      path: string;
      layout?: string;
      bbox: WorldBbox;
      hideLayers?: string[];
      limit?: number;
    }
  | {
      kind: "vectorTiles";
      token: string;
      ids: number[];
    }
  | {
      kind: "closeVector";
      token: string;
    }
  | {
      kind: "rasterViewport";
      path: string;
      layout?: string;
      theme?: RenderThemeMode;
      sheet?: number;
      bbox?: WorldBbox;
      width?: number;
      height?: number;
      hideLayers?: string[];
      dimLayers?: string[];
      marks?: ViewerMarkup[];
      highlightHandle?: string;
      requestKey?: string;
    }
  | {
      kind: "readAsset";
      token: string;
    };

export type ViewerQueryResult =
  | {
      kind: "search";
      query: string;
      totalMatches: number;
      matches: SearchMatch[];
      elapsedMs: number;
    }
  | {
      kind: "snap";
      hit: SnapHit | null;
      elapsedMs: number;
    }
  | {
      kind: "pick";
      entities: PickedEntitySummary[];
      totalMatched: number;
      aggregateBounds: Bounds | null;
      elapsedMs: number;
    }
  | {
      kind: "vectorTiles";
      data: string;
    }
  | {
      kind: "closeVector";
      closed: boolean;
    }
  | {
      kind: "rasterViewport";
      asset: AssetTokenDescriptor;
      width: number;
      height: number;
      viewportBounds: Bounds;
      elapsedMs: number;
    }
  | {
      kind: "readAsset";
      mediaType: string;
      fileName: string;
      dataBase64: string;
    };

export interface MutateLedgerInput {
  path: string;
  sessionId?: string;
  author?: "human" | "agent";
  layer?: string;
  annotations?: ViewerMarkup[];
  measurements?: ViewerSyncedMeasurement[];
  layerOverrides?: {
    hidden: string[];
    dimmed: string[];
  };
  verifyTakeoffItem?: {
    id: string;
    verified: boolean;
  };
  updateAuditIssue?: {
    id: string;
    status: AuditIssueStatus;
  };
}

export interface MutateLedgerResult {
  ledger: DrawingLedger;
  workspaceStoreDir: string;
  indexPath: string;
  bridgeRevision: number;
}

export type ExportFromViewerInput =
  | {
      kind: "pdf";
      path: string;
      sessionId?: string;
      layout?: string;
      mode: PdfRange;
      color?: PdfColorMode;
      bbox?: WorldBbox;
      hideLayers?: string[];
      dimLayers?: string[];
      marks?: ViewerMarkup[];
    }
  | {
      kind: "table";
      path?: string;
      sessionId?: string;
      format: TableFormat;
      records: MeasurementRecord[];
    };

export type ViewerExportResult =
  | {
      kind: "pdf";
      outPath: string;
      bytes: number;
      elapsedMs: number;
      pages: number;
      mode: PdfRange;
      color: PdfColorMode;
      rasterImages: 0;
      asset: AssetTokenDescriptor;
    }
  | {
      kind: "table";
      outPath: string;
      bytes: number;
      elapsedMs: number;
      format: TableFormat;
      recordCount: number;
      totals: MeasurementTotals;
      asset: AssetTokenDescriptor;
    };

export interface PreviewArtifact {
  theme?: RenderThemeMode;
  activeSheet?: number | null;
  hiddenLayers?: string[];
  dimmedLayers?: string[];
  marks?: ViewerMarkup[];
  highlightHandle?: string;
  highlightBounds?: Bounds | null;
  highlights?: NamedHighlightGroup[];
  snapSupported?: boolean;
  sheets?: ViewerSheetSummary[];
  layers?: ViewerLayerSummary[];
  entityCount?: number;
  layerCount?: number;
  units?: string;
  elapsedMs?: number;
  warning?: ToolPresentationWarning;
  layout?: string;
  bbox?: WorldBbox;
  kind: "render" | "diff" | "pdf";
  title: string;
  filePath: string;
  sourceDrawing?: string;
  assetToken?: string;
  assetRoute?: string | null;
  assetUrl?: string;
  width?: number;
  height?: number;
  bytes?: number;
  pages?: number;
  rasterImages?: number;
  viewportBounds?: Bounds | null;
  hotspotsCount?: number;
  addedSegments?: number;
  removedSegments?: number;
  deepLinkUri?: string;
  updatedAt: string;
}

export interface ToolPresentationMeta {
  tool: string;
  title: string;
  kpiLine: string;
  elapsedMs?: number;
  warning?: ToolPresentationWarning;
  details: ToolPresentationMetric[];
  previewArtifact?: PreviewArtifact;
  autoFocusSidebar?: boolean;
  deepLinkUri?: string;
  sourcePath?: string;
  handle?: string;
  sheet?: number;
  layout?: string;
}
