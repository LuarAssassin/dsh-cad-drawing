import type { Bounds } from "./cli-types.ts";
import type { WorldBbox } from "./file-resource.ts";
import type {
  AuditIssueStatus,
  DrawingLedger,
  PickedEntitySummary,
  ViewerMarkup,
} from "./ledger-types.ts";
import type {
  AssetTokenDescriptor,
  MeasurementRecord,
  MeasurementTotals,
  PdfColorMode,
  PdfRange,
  RenderThemeMode,
  SearchMatch,
  SnapHit,
  TableFormat,
  ViewerSyncedMeasurement,
} from "./viewer-types.ts";

export interface WorkspaceDrawingSummary {
  name: string;
  path: string;
  displayPath: string;
  bytes: number;
  updatedAtMs: number;
  hasOriginalBackup: boolean;
  takeoffCount: number;
  openAuditIssueCount: number;
  annotationCount: number;
  measurementCount: number;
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
      bbox?: WorldBbox;
      handles?: string[];
      mode?: "window" | "crossing";
      hideLayers?: string[];
      limit?: number;
    }
  | {
      kind: "listWorkspaceDrawings";
      sessionId?: string;
      query?: string;
      limit?: number;
    }
  | {
      kind: "diffBackup";
      path: string;
      basePath?: string;
      sessionId?: string;
      layout?: string;
      theme?: RenderThemeMode;
    }
  | {
      kind: "restoreBackup";
      path: string;
      sessionId?: string;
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
      kind: "listWorkspaceDrawings";
      workspaceRoot: string | null;
      drawings: WorkspaceDrawingSummary[];
    }
  | {
      kind: "diffBackup";
      basePath: string;
      revisedPath: string;
      addedSegments: number;
      removedSegments: number;
      hotspots: Bounds[];
      diffAsset: AssetTokenDescriptor | null;
      viewportBounds: Bounds | null;
    }
  | {
      kind: "restoreBackup";
      restored: boolean;
      drawingPath: string;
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
      includeTakeoff?: boolean;
      records?: MeasurementRecord[];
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
