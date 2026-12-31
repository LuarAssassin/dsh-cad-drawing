import type { Diagnostics } from "./cli-types.ts";
import type {
  ActiveViewerState,
  DrawingSessionDescriptor,
  ExportFromViewerInput,
  MutateLedgerInput,
  MutateLedgerResult,
  OpenDrawingSessionInput,
  PdfColorMode,
  RenderThemeMode,
  SyncViewerStateInput,
  ViewerExportResult,
  ViewerQueryInput,
  ViewerQueryResult,
} from "./viewer-types.ts";

export * from "./dsh-services.ts";
export * from "./viewer-types.ts";

export const PLUGIN_ID = "dsh-cad-drawing";
export const LEGACY_PLUGIN_ID = "dsh-miaotu";
export const PLUGIN_VERSION = "2.1.1";
export const CURRENT_SETTINGS_SCHEMA_VERSION = 2;
export const TYPERT_NAMESPACE = "miaotu";
export const SKILL_NAME = "cad-drawing";
export const SKILL_RANK = 600;
export const DEFAULT_CLI_VERSION = "1.0.5";

export const CAD_ENTRY_TOOL_NAMES = ["cad_viewer", "cad_inspect"] as const;
export const CAD_SPECIALIST_TOOL_NAMES = [
  "cad_query",
  "cad_audit",
  "cad_annotate",
  "cad_export",
] as const;
export const CAD_TOOL_NAMES = [
  ...CAD_ENTRY_TOOL_NAMES,
  ...CAD_SPECIALIST_TOOL_NAMES,
] as const;

export const LEGACY_CAD_TOOL_NAMES = [
  "cad_sheets",
  "cad_layers",
  "cad_search",
  "cad_blocks",
  "cad_diff",
  "cad_render",
  "cad_export_pdf",
  "cad_export_table",
  "cad_batch",
  "cad_open_desktop",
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

export const ALL_SUPPORTED_TOOLVIEW_NAMES = [
  ...CAD_TOOL_NAMES,
  ...LEGACY_CAD_TOOL_NAMES,
  ...LEGACY_MIAOTU_TOOL_NAMES,
] as const;

export const PRIMARY_RELEASE_BASE_URL = "https://miaotu.x3yun.com/releases/cli";
export const FALLBACK_RELEASE_BASE_URL =
  "https://github.com/LuarAssassin/dsh-cad-drawing/releases/download";
export const MIAOTU_INSTALL_URL = "https://miaotu.x3yun.com/INSTALL.md";
export const MIAOTU_INSTALL_PROMPT = `Install Miaotu CAD desktop viewer by following ${MIAOTU_INSTALL_URL}`;

export type BinaryStatusState =
  | "idle"
  | "checking"
  | "downloading"
  | "verifying"
  | "ready"
  | "error";
export type BinarySource = "custom" | "env" | "cache" | "download" | null;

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
  schemaVersion: number;
  customBinaryPath: string;
  releaseBaseUrl: string;
  fontDirs: string[];
  defaultPdfColor: PdfColorMode;
  defaultRenderTheme: RenderThemeMode;
}

export interface PluginSettingsPatch {
  customBinaryPath?: string;
  releaseBaseUrl?: string;
  fontDirs?: string[];
  addFontDir?: string;
  removeFontDir?: string;
  defaultPdfColor?: PdfColorMode;
  defaultRenderTheme?: RenderThemeMode;
}

export const DEFAULT_PLUGIN_SETTINGS: PluginSettingsState = {
  schemaVersion: CURRENT_SETTINGS_SCHEMA_VERSION,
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

export interface PluginStateSnapshot {
  pluginVersion: string;
  settings: PluginSettingsState;
  binary: BinaryStatus;
  desktopApp: DesktopAppStatus;
}

export interface ManageBinaryInput {
  action: "check" | "download" | "detectDesktop";
}

export interface OpenDesktopInput {
  path: string;
  layout?: string;
  sheet?: number;
  handle?: string;
  isRemoteClient?: boolean;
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
  | "DESKTOP_LAUNCH_FAILED"
  | "REMOTE_EXEC_HOST_UNSUPPORTED";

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

export interface MiaotuRpcApi {
  getPluginState: () => Promise<PluginStateSnapshot>;
  updatePluginSettings: (
    patch: PluginSettingsPatch,
  ) => Promise<PluginStateSnapshot>;
  manageBinary: (input: ManageBinaryInput) => Promise<PluginStateSnapshot>;
  syncSessionViewer: (
    input: SyncViewerStateInput,
  ) => Promise<ActiveViewerState>;
  getSessionViewer: (input?: {
    sessionId?: string;
  }) => Promise<ActiveViewerState | null>;
  openDrawingSession: (
    input: OpenDrawingSessionInput,
  ) => Promise<DrawingSessionDescriptor>;
  viewerQuery: (input: ViewerQueryInput) => Promise<ViewerQueryResult>;
  mutateLedger: (input: MutateLedgerInput) => Promise<MutateLedgerResult>;
  exportFromViewer: (
    input: ExportFromViewerInput,
  ) => Promise<ViewerExportResult>;
  openDesktopCompanion: (input: OpenDesktopInput) => Promise<OpenDesktopResult>;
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

export function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error && reason.name === "AbortError") {
    return reason;
  }
  const message =
    typeof reason === "string" && reason.length > 0
      ? reason
      : "Operation aborted";
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError(signal.reason);
}
