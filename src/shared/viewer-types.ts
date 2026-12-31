import type { Bounds } from "./cli-types.ts";

export type PdfColorMode = "paper" | "mono" | "color";
export type RenderThemeMode = "dark" | "light";
export type SyncedMeasurementKind =
  | "distance"
  | "polyline"
  | "area"
  | "arc"
  | "angle";

export type Point = [number, number];
export type ViewerMarkup =
  | { kind: "cloud"; a: Point; b: Point }
  | { kind: "arrow"; a: Point; b: Point }
  | { kind: "text"; a: Point; height: number; text: string };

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
  radius?: null;
}

export interface MeasurementRecord extends Measurement {
  category: string;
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

export type PdfRange = "view" | "sheets" | "all";
export type TableFormat = "xlsx" | "csv";

interface ExportFile {
  outPath: string;
  bytes: number;
  elapsedMs: number;
}

export interface ExportPdfResult extends ExportFile {
  mode: PdfRange;
  color: PdfColorMode;
  pages: number;
  rasterImages: 0;
  pdfBase64?: string;
}

export interface ExportTableResult extends ExportFile {
  format: TableFormat;
  recordCount: number;
  totals: MeasurementTotals;
  fileBase64?: string;
}

interface DrawingSource {
  path: string;
  layout?: string;
}

export interface ViewerActions {
  searchDrawing: (
    input: DrawingSource & { query: string; offset?: number; limit?: number },
  ) => Promise<{
    query: string;
    totalMatches: number;
    matches: SearchMatch[];
    elapsedMs: number;
  }>;
  snapDrawing: (
    input: DrawingSource & {
      x: number;
      y: number;
      tolerance: number;
      modeMask?: number;
      hideLayers?: string[];
    },
  ) => Promise<{ hit: SnapHit | null; elapsedMs: number }>;
  exportDrawingPdf: (
    input: Pick<
      PreviewDrawingInput,
      "path" | "layout" | "bbox" | "hideLayers" | "dimLayers" | "marks"
    > & { mode: PdfRange; color?: PdfColorMode },
  ) => Promise<ExportPdfResult>;
  exportMeasurements: (input: {
    path?: string;
    records: MeasurementRecord[];
    format: TableFormat;
  }) => Promise<ExportTableResult>;
}

export interface PreviewDrawingInput {
  path: string;
  theme?: RenderThemeMode;
  width?: number;
  height?: number;
  sheet?: number;
  bbox?: [number, number, number, number];
  hideLayers?: string[];
  dimLayers?: string[];
  marks?: ViewerMarkup[];
  highlightHandle?: string;
  layout?: string;
  includeMetadata?: boolean;
  viewportOnly?: boolean;
  requestKey?: string;
}

export interface ToolPresentationWarning {
  missingXrefs: string[];
  missingFontCount: number;
  truncated: boolean;
}

export interface ToolPresentationMetric {
  label: string;
  value: string;
}

export interface PreviewArtifact {
  theme?: RenderThemeMode;
  activeSheet?: number | null;
  hiddenLayers?: string[];
  dimmedLayers?: string[];
  marks?: ViewerMarkup[];
  highlightHandle?: string;
  highlightBounds?: Bounds | null;
  snapSupported?: boolean;
  sheets?: Array<{
    index: number;
    title?: string | null;
    width: number;
    height: number;
    entityCount: number;
  }>;
  layers?: Array<{ name: string; visible: boolean; entityCount: number }>;
  entityCount?: number;
  layerCount?: number;
  units?: string;
  elapsedMs?: number;
  warning?: ToolPresentationWarning;
  layout?: string;
  bbox?: PreviewDrawingInput["bbox"];
  kind: "render" | "diff" | "pdf";
  title: string;
  filePath: string;
  sourceDrawing?: string;
  imageDataUrl?: string;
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

interface ActiveViewerFields {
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
  visibleBbox?: [number, number, number, number] | null;
  highlightHandle?: string | null;
  highlightBounds?: Bounds | null;
  marksCount?: number;
  marks?: ViewerMarkup[];
  measurements?: ViewerSyncedMeasurement[];
}

export interface ActiveViewerState extends ActiveViewerFields {
  filePath: string | null;
  updatedAt: string;
}

export interface SyncViewerStateInput extends ActiveViewerFields {
  filePath?: string | null;
}

export interface ToolPresentationMeta {
  tool: string;
  title: string;
  kpiLine: string;
  offline: true;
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
