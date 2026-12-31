export interface Bounds {
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

export interface Diagnostics {
  truncated: boolean;
  entity_limit_hit: boolean;
  segment_budget_hit: boolean;
  triangle_budget_hit: boolean;
  missing_xrefs: string[];
  missing_font_count: number;
  recovery_warnings: number;
}

export interface CliBaseEnvelope {
  ok: true;
  schema_version: number;
  elapsed_ms: number;
  id?: number | string;
  doc_rev?: number;
}

export interface CliErrorEnvelope {
  ok: false;
  schema_version: number;
  code: string;
  message: string;
  id?: number | string;
}

export interface CliVersionResult extends CliBaseEnvelope {
  version: string;
  platform: string;
  gpu_offscreen: boolean;
  serve?: boolean;
  serve_protocol?: number;
  vector?: number;
}

export interface CliInspectResult extends CliBaseEnvelope {
  file: string;
  sha256: string;
  format: "dwg" | "dxf" | "ncad";
  dwg_version: string | null;
  units: string;
  active_layout: string;
  layouts: string[];
  bounds: Bounds;
  entity_count: number;
  segment_count: number;
  triangle_count: number;
  layer_count: number;
  text_count: number;
  sheet_count: number;
  block_ref_count: number;
  diagnostics: Diagnostics;
}

export interface CliSheetItem {
  index: number;
  title: string | null;
  bounds: Bounds;
  width: number;
  height: number;
  aspect_ratio: number;
  entity_count: number;
}

export interface CliSheetsResult extends CliBaseEnvelope {
  active_layout: string;
  sheets: CliSheetItem[];
  diagnostics: Diagnostics;
}

export interface CliLayerItem {
  index: number;
  name: string;
  visible: boolean;
  color_rgb: [number, number, number];
  entity_count: number;
  segment_count: number;
  total_length: number;
  closed_area: number;
}

export interface CliLayersResult extends CliBaseEnvelope {
  active_layout: string;
  units: string;
  layers: CliLayerItem[];
  diagnostics: Diagnostics;
}

export interface CliSearchMatch {
  handle: string;
  text: string;
  layer: string;
  bounds: Bounds;
  sheet_index: number | null;
}

export interface CliSearchResult extends CliBaseEnvelope {
  query: string;
  total_matches: number;
  offset: number;
  limit: number;
  matches: CliSearchMatch[];
  diagnostics: Diagnostics;
}

export interface CliBlockSummary {
  name: string;
  count: number;
  layers: string[];
  attribute_tags: string[];
}

export interface CliBlockAttribute {
  tag: string;
  value: string;
}

export interface CliBlockInstance {
  handle: string;
  name: string;
  layer: string;
  position: [number, number];
  rotation_deg: number;
  scale: [number, number];
  sheet_index: number | null;
  attributes: CliBlockAttribute[];
}

export interface CliBlocksResult extends CliBaseEnvelope {
  total_definitions: number;
  total_references: number;
  summary: CliBlockSummary[];
  instances?: CliBlockInstance[];
  diagnostics: Diagnostics;
}

export interface CliQueryEntity {
  handle: string;
  kind: string;
  layer: string;
  bounds: Bounds;
  width: number;
  height: number;
  segment_count: number;
  length: number;
  closed_area: number;
  nearby_texts: string[];
}

export interface CliQueryResult extends CliBaseEnvelope {
  total_matched: number;
  total_length: number;
  total_closed_area: number;
  aggregate_bounds: Bounds | null;
  entities: CliQueryEntity[];
  diagnostics: Diagnostics;
}

export interface CliDiffHotspot {
  index: number;
  bounds: Bounds;
  changed_segments: number;
}

export interface CliSheetShift {
  title: string;
  dx: number;
  dy: number;
}

export interface CliDiffResult extends CliBaseEnvelope {
  base_file: string;
  revised_file: string;
  tolerance: number;
  common_segments: number;
  removed_segments: number;
  added_segments: number;
  diff_bounds: Bounds | null;
  aligned_sheets: CliSheetShift[];
  hotspots: CliDiffHotspot[];
  render_path: string | null;
  diagnostics: Diagnostics;
}

export interface CliRenderResult extends CliBaseEnvelope {
  out_path: string;
  width: number;
  height: number;
  bytes: number;
  theme: "dark" | "light";
  viewport_bounds: Bounds;
  entity_count: number;
  segment_count: number;
  adapter_kind?: string;
  diagnostics: Diagnostics;
}

export interface CliExportPdfResult extends CliBaseEnvelope {
  out_path: string;
  bytes: number;
  pages: number;
  mode: "all" | "sheets" | "view";
  color: "paper" | "mono" | "color";
  raster_images: number;
  pdf_base64?: string;
  diagnostics: Diagnostics;
}

export interface CliMeasureCategoryTotal {
  length: number;
  area: number;
  count: number;
}

export type CliTableTotalValue = CliMeasureCategoryTotal | number;

export interface CliExportTableResult<TTotal = CliMeasureCategoryTotal>
  extends CliBaseEnvelope {
  out_path: string;
  format: "xlsx" | "csv";
  bytes: number;
  record_count: number;
  columns?: string[];
  sheet_names?: string[];
  totals: Record<string, TTotal>;
  file_base64?: string;
}

export interface CliBatchErrorItem {
  file: string;
  code: string;
  message: string;
}

export interface CliBatchResult extends CliBaseEnvelope {
  action: "inspect" | "search" | "sheets" | "export-pdf";
  total_files: number;
  succeeded: number;
  failed: number;
  items: Array<Record<string, unknown>>;
  errors: CliBatchErrorItem[];
}

export interface CliServeOpenResult extends CliBaseEnvelope {
  inspect: Omit<CliInspectResult, keyof CliBaseEnvelope>;
  sheets: Omit<CliSheetsResult, keyof CliBaseEnvelope>;
  layers: Omit<CliLayersResult, keyof CliBaseEnvelope>;
}
