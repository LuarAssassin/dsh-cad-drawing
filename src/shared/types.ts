import type { Bounds, Diagnostics } from "./cli-types.ts";
import type { VectorRpcApi } from "./vector-types.ts";

export * from "./dsh-services.ts";

export const PLUGIN_ID = "dsh-cad-drawing";
export const LEGACY_PLUGIN_ID = "dsh-miaotu";
export const PLUGIN_VERSION = "1.1.3";
export const TYPERT_NAMESPACE = "miaotu";
export const SKILL_NAME = "cad-drawing";
export const SKILL_RANK = 600;
export const DEFAULT_CLI_VERSION = "1.0.5";
export const CAD_ENTRY_TOOL_NAMES = ["cad_viewer", "cad_inspect"] as const;
export const CAD_SPECIALIST_TOOL_NAMES = [
  "cad_sheets",
  "cad_layers",
  "cad_search",
  "cad_blocks",
  "cad_query",
  "cad_diff",
  "cad_render",
  "cad_export_pdf",
  "cad_export_table",
  "cad_batch",
  "cad_open_desktop",
] as const;
export const CAD_TOOL_NAMES = [
  ...CAD_ENTRY_TOOL_NAMES,
  ...CAD_SPECIALIST_TOOL_NAMES,
] as const;
export const LEGACY_MIAOTU_TOOL_NAMES = [
  "miaotu_inspect",
  "miaotu_sheets",
  "miaotu_layers",
  "miaotu_search",
  "miaotu_blocks",
  "miaotu_query",
  "miaotu_diff",
  "miaotu_render",
  "miaotu_export_pdf",
  "miaotu_export_table",
  "miaotu_batch",
  "miaotu_open",
] as const;
export const PRIMARY_RELEASE_BASE_URL = "https://miaotu.x3yun.com/releases/cli";
export const FALLBACK_RELEASE_BASE_URL =
  "https://github.com/LuarAssassin/dsh-cad-drawing/releases/download";
export const MIAOTU_INSTALL_URL = "https://miaotu.x3yun.com/INSTALL.md";
export const MIAOTU_INSTALL_PROMPT = `Install Miaotu CAD desktop viewer by following ${MIAOTU_INSTALL_URL}`;

export type PdfColorMode = "paper" | "mono" | "color";
export type RenderThemeMode = "dark" | "light";

export type BinaryStatusState =
  | "idle"
  | "checking"
  | "downloading"
  | "verifying"
  | "ready"
  | "error";
export type BinarySource = "custom" | "env" | "cache" | "download" | null;
export type SyncedMeasurementKind =
  | "distance"
  | "polyline"
  | "area"
  | "arc"
  | "angle";

export interface BinaryStatus {
  state: BinaryStatusState;
  binaryPath: string | null;
  version: string;
  source: BinarySource;
  sha256: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  error: string | null;
}

export interface PluginSettingsState {
  customBinaryPath: string;
  releaseBaseUrl: string;
  fontDirs: string[];
  defaultPdfColor: PdfColorMode;
  defaultRenderTheme: RenderThemeMode;
}

export const DEFAULT_PLUGIN_SETTINGS: PluginSettingsState = {
  customBinaryPath: "",
  releaseBaseUrl: "",
  fontDirs: [],
  defaultPdfColor: "paper",
  defaultRenderTheme: "dark",
};

export interface DesktopAppStatus {
  installed: boolean;
  appPath: string | null;
  platform: string;
  installUrl: string;
  installPrompt: string;
}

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

export interface PreviewArtifact {
  theme?: RenderThemeMode;
  activeSheet?: number | null;
  hiddenLayers?: string[];
  dimmedLayers?: string[];
  marks?: ViewerMarkup[];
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

export interface PluginStateSnapshot {
  pluginVersion: string;
  settings: PluginSettingsState;
  binary: BinaryStatus;
  desktopApp: DesktopAppStatus;
  lastPreview: PreviewArtifact | null;
  activeViewer?: ActiveViewerState | null;
}

export interface OpenDesktopResult {
  installed: boolean;
  launched: boolean;
  uri: string;
  appPath: string | null;
  installUrl: string;
  installPrompt: string;
  message: string;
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

export type MiaotuErrorCode =
  | "INVALID_ARGS"
  | "FILE_NOT_FOUND"
  | "CORRUPT_DRAWING"
  | "GPU_UNAVAILABLE"
  | "CLI_ERROR"
  | "CLI_NOT_FOUND"
  | "CLI_OUTPUT_TOO_LARGE"
  | "CLI_INVALID_JSON"
  | "BINARY_DOWNLOAD_FAILED"
  | "BINARY_CHECKSUM_MISMATCH"
  | "UNSAFE_DEEP_LINK"
  | "DESKTOP_LAUNCH_FAILED";

export class MiaotuPluginError extends Error {
  readonly code: MiaotuErrorCode;
  readonly exitCode?: number;

  constructor(code: MiaotuErrorCode, message: string, exitCode?: number) {
    super(message);
    this.name = "MiaotuPluginError";
    this.code = code;
    this.exitCode = exitCode;
  }
}

export interface MiaotuRpcApi extends ViewerActions, Partial<VectorRpcApi> {
  getState: () => Promise<PluginStateSnapshot>;
  updateSettings: (
    patch: Partial<PluginSettingsState>,
  ) => Promise<PluginStateSnapshot>;
  addFontDir: (dir: string) => Promise<PluginStateSnapshot>;
  removeFontDir: (dir: string) => Promise<PluginStateSnapshot>;
  checkBinary: () => Promise<PluginStateSnapshot>;
  downloadBinary: () => Promise<PluginStateSnapshot>;
  detectDesktopApp: () => Promise<PluginStateSnapshot>;
  openInDesktop: (input: {
    path: string;
    layout?: string;
    sheet?: number;
    handle?: string;
  }) => Promise<OpenDesktopResult>;
  previewDrawing: (input: PreviewDrawingInput) => Promise<PreviewArtifact>;
  getLastPreview: () => Promise<PreviewArtifact | null>;
  setLastPreview: (
    artifact: PreviewArtifact | null,
  ) => Promise<PreviewArtifact | null>;
  getViewerState?: (input?: {
    sessionId?: string;
  }) => Promise<ActiveViewerState | null>;
  syncViewerState?: (
    input: SyncViewerStateInput,
  ) => Promise<ActiveViewerState | null>;
}

export function hasDiagnosticsWarning(
  diagnostics: Diagnostics | undefined,
): boolean {
  if (!diagnostics) return false;
  return (
    diagnostics.missing_xrefs.length > 0 ||
    diagnostics.missing_font_count > 0 ||
    diagnostics.truncated ||
    diagnostics.entity_limit_hit ||
    diagnostics.segment_budget_hit ||
    diagnostics.triangle_budget_hit
  );
}
