import type { Bounds } from "../../shared/cli-types.ts";
import type {
  ActiveViewerState,
  ContentBlock,
  NamedHighlightGroup,
  OpenDesktopResult,
  PickedEntitySummary,
  PreviewArtifact,
  RenderThemeMode,
  ToolPresentationMeta,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import * as path from "node:path";
import {
  arrSchema,
  BOOL_S,
  BOUNDS_OUTPUT_SCHEMA,
  buildSafeDeepLink,
  fmtN,
  formatBoundsText,
  INT_S,
  nullableSchema,
  NUM_S,
  objSchema,
  STR_S,
  toMetaRecord,
  VIEWER_MARKUP_OUTPUT_SCHEMA,
} from "./shared.ts";

export interface CadViewerOutput {
  action: "status" | "control";
  open: boolean;
  bridge_revision: number;
  file: string | null;
  title: string | null;
  layout: string | null;
  active_sheet: number | null;
  sheet_title: string | null;
  units: string | null;
  theme: RenderThemeMode | null;
  entity_count: number | null;
  layer_count: number | null;
  sheet_count: number | null;
  visible_bbox: [number, number, number, number] | null;
  selected_handles: string[];
  selected_entities: PickedEntitySummary[];
  highlighted_handle: string | null;
  highlighted_bounds: Bounds | null;
  highlights: NamedHighlightGroup[];
  hidden_layers: string[];
  dimmed_layers: string[];
  marks_count: number;
  marks: ViewerMarkup[];
  measurements: ViewerSyncedMeasurement[];
  desktop_companion: OpenDesktopResult | null;
  updated_at: string;
}

const VIEWER_REQ = [
  "action",
  "open",
  "bridge_revision",
  "file",
  "title",
  "layout",
  "active_sheet",
  "sheet_title",
  "units",
  "theme",
  "entity_count",
  "layer_count",
  "sheet_count",
  "visible_bbox",
  "selected_handles",
  "selected_entities",
  "highlighted_handle",
  "highlighted_bounds",
  "highlights",
  "hidden_layers",
  "dimmed_layers",
  "marks_count",
  "marks",
  "measurements",
  "desktop_companion",
  "updated_at",
] as const;

export const VIEWER_OUTPUT_SCHEMA = objSchema(VIEWER_REQ, {
  action: { type: "string", enum: ["status", "control"] },
  open: BOOL_S,
  bridge_revision: INT_S,
  file: nullableSchema(STR_S),
  title: nullableSchema(STR_S),
  layout: nullableSchema(STR_S),
  active_sheet: nullableSchema(INT_S),
  sheet_title: nullableSchema(STR_S),
  units: nullableSchema(STR_S),
  theme: nullableSchema({ type: "string", enum: ["dark", "light"] }),
  entity_count: nullableSchema(INT_S),
  layer_count: nullableSchema(INT_S),
  sheet_count: nullableSchema(INT_S),
  visible_bbox: nullableSchema(arrSchema(NUM_S)),
  selected_handles: arrSchema(STR_S),
  selected_entities: arrSchema(
    objSchema(
      [
        "handle",
        "kind",
        "layer",
        "bounds",
        "width",
        "height",
        "length",
        "closedArea",
        "nearbyTexts",
      ],
      {
        handle: STR_S,
        kind: STR_S,
        layer: STR_S,
        bounds: BOUNDS_OUTPUT_SCHEMA,
        width: NUM_S,
        height: NUM_S,
        length: NUM_S,
        closedArea: NUM_S,
        nearbyTexts: arrSchema(STR_S),
      },
    ),
  ),
  highlighted_handle: nullableSchema(STR_S),
  highlighted_bounds: nullableSchema(BOUNDS_OUTPUT_SCHEMA),
  highlights: arrSchema(
    objSchema(["name", "handles"], {
      name: STR_S,
      color: STR_S,
      handles: arrSchema(STR_S),
      bounds: nullableSchema(BOUNDS_OUTPUT_SCHEMA),
    }),
  ),
  hidden_layers: arrSchema(STR_S),
  dimmed_layers: arrSchema(STR_S),
  marks_count: INT_S,
  marks: arrSchema(VIEWER_MARKUP_OUTPUT_SCHEMA),
  measurements: arrSchema(
    objSchema(["category", "kind", "value", "segments"], {
      category: STR_S,
      kind: {
        type: "string",
        enum: ["distance", "polyline", "area", "arc", "angle"],
      },
      value: NUM_S,
      segments: arrSchema(NUM_S),
      points: arrSchema(arrSchema(NUM_S)),
      active: BOOL_S,
    }),
  ),
  desktop_companion: nullableSchema(
    objSchema(
      [
        "installed",
        "launched",
        "uri",
        "appPath",
        "installUrl",
        "installPrompt",
        "message",
      ],
      {
        installed: BOOL_S,
        launched: BOOL_S,
        uri: STR_S,
        appPath: nullableSchema(STR_S),
        installUrl: STR_S,
        installPrompt: STR_S,
        message: STR_S,
      },
    ),
  ),
  updated_at: STR_S,
});

export function toViewerOutput(
  action: "status" | "control",
  state: ActiveViewerState | null,
  desktop: OpenDesktopResult | null = null,
): CadViewerOutput {
  const open = Boolean(state?.open && state.filePath);
  const s = open ? state : null;
  const marks = s?.marks ?? [];
  return {
    action,
    open,
    bridge_revision: state?.bridgeRevision ?? 0,
    file: s?.filePath ?? null,
    title: s?.filePath ? (s.title ?? path.basename(s.filePath)) : null,
    layout: s?.layout ?? null,
    active_sheet: s?.activeSheet ?? null,
    sheet_title: s?.sheetTitle ?? null,
    units: s?.units ?? null,
    theme: s?.theme ?? null,
    entity_count: s?.entityCount ?? null,
    layer_count: s?.layerCount ?? null,
    sheet_count: s?.sheetCount ?? null,
    visible_bbox: s?.visibleBbox ?? null,
    selected_handles: s?.selectedHandles ?? [],
    selected_entities: s?.selectedEntities ?? [],
    highlighted_handle: s?.highlightHandle ?? null,
    highlighted_bounds: s?.highlightBounds ?? null,
    highlights: s?.highlights ?? [],
    hidden_layers: s?.hiddenLayers ?? [],
    dimmed_layers: s?.dimmedLayers ?? [],
    marks_count: s ? (s.marksCount ?? marks.length) : 0,
    marks,
    measurements: s?.measurements ?? [],
    desktop_companion: desktop,
    updated_at: state?.updatedAt ?? new Date().toISOString(),
  };
}

export function renderViewerBlocks(out: CadViewerOutput): ContentBlock[] {
  if (!out.open || !out.file) {
    return [
      {
        type: "text",
        text: "Right-sidebar CAD viewer: no drawing is currently open. Pass `file` to `cad_viewer` to open one.",
      },
    ];
  }
  const lines = [
    `CAD Viewer (${out.action}, rev=${out.bridge_revision}): ${out.file}`,
    `Layout: ${out.layout ?? "Model"} | Sheet: ${out.active_sheet !== null ? `#${out.active_sheet}${out.sheet_title ? ` (${out.sheet_title})` : ""}` : "full layout"} | Units: ${out.units ?? "n/a"} | Theme: ${out.theme ?? "dark"}`,
  ];
  if (out.visible_bbox) {
    lines.push(
      `Visible bbox: [${out.visible_bbox.map((v) => fmtN(v)).join(", ")}]`,
    );
  }
  if (out.selected_handles.length > 0) {
    lines.push(
      `Selected handles (${out.selected_handles.length}): ${out.selected_handles.slice(0, 25).join(", ")}`,
    );
  }
  if (out.highlighted_handle) {
    lines.push(
      `Highlighted handle: ${out.highlighted_handle} (bounds ${formatBoundsText(out.highlighted_bounds)})`,
    );
  }
  if (out.highlights.length > 0) {
    lines.push(
      `Highlight groups (${out.highlights.length}): ${out.highlights.map((g) => `${g.name}[${g.handles.length}]`).join(", ")}`,
    );
  }
  if (out.marks.length > 0) {
    const preview = out.marks
      .slice(0, 6)
      .map((m) =>
        m.kind === "text"
          ? `text "${m.text}"@[${fmtN(m.a[0])},${fmtN(m.a[1])}]`
          : `${m.kind}[${fmtN(m.a[0])},${fmtN(m.a[1])}->${fmtN(m.b[0])},${fmtN(m.b[1])}]`,
      );
    lines.push(`Markups (${out.marks_count}): ${preview.join("; ")}`);
  }
  if (out.measurements.length > 0) {
    const meas = out.measurements
      .slice(0, 6)
      .map(
        (m) =>
          `[${m.category}] ${m.kind}=${fmtN(m.value)}${m.kind === "angle" ? "°" : out.units ? ` ${out.units}${m.kind === "area" ? "²" : ""}` : ""}`,
      );
    lines.push(`Measurements (${out.measurements.length}): ${meas.join("; ")}`);
  }
  if (out.desktop_companion) {
    lines.push(`Desktop companion: ${out.desktop_companion.message}`);
  }
  return [{ type: "text", text: lines.join("\n") }];
}

export function buildViewerPresentationMeta(
  out: CadViewerOutput,
): Record<string, unknown> {
  const deepLinkUri = out.file
    ? buildSafeDeepLink({
        path: out.file,
        layout: out.layout ?? undefined,
        sheet: out.active_sheet ?? undefined,
        handle: out.highlighted_handle ?? undefined,
      })
    : undefined;
  const previewArtifact: PreviewArtifact | undefined =
    out.action === "control" && out.open && out.file
      ? {
          kind: "render",
          title: out.title ?? path.basename(out.file),
          filePath: out.file,
          sourceDrawing: out.file,
          ...(out.layout ? { layout: out.layout } : {}),
          ...(out.active_sheet !== null
            ? { activeSheet: out.active_sheet }
            : {}),
          ...(out.visible_bbox ? { bbox: out.visible_bbox } : {}),
          ...(out.theme ? { theme: out.theme } : {}),
          ...(out.hidden_layers.length
            ? { hiddenLayers: out.hidden_layers }
            : {}),
          ...(out.dimmed_layers.length
            ? { dimmedLayers: out.dimmed_layers }
            : {}),
          ...(out.highlighted_handle
            ? {
                highlightHandle: out.highlighted_handle,
                highlightBounds: out.highlighted_bounds,
              }
            : {}),
          ...(out.highlights.length ? { highlights: out.highlights } : {}),
          ...(out.marks.length ? { marks: out.marks } : {}),
          ...(out.units ? { units: out.units } : {}),
          ...(out.entity_count !== null
            ? { entityCount: out.entity_count }
            : {}),
          ...(out.layer_count !== null ? { layerCount: out.layer_count } : {}),
          deepLinkUri,
          updatedAt: out.updated_at,
        }
      : undefined;
  const meta: ToolPresentationMeta = {
    tool: "cad_viewer",
    title: out.title ? `CAD Viewer · ${out.title}` : "CAD Viewer",
    kpiLine: !out.open
      ? "No drawing open"
      : `${out.layout ?? "Model"}${out.active_sheet !== null ? ` · Sheet #${out.active_sheet}` : ""} · ${out.selected_handles.length} selected · ${out.marks_count} markups`,
    details: out.file
      ? [
          { label: "File", value: out.file },
          { label: "Revision", value: String(out.bridge_revision) },
          ...(out.highlighted_handle
            ? [{ label: "Handle", value: out.highlighted_handle }]
            : []),
        ]
      : [],
    ...(previewArtifact ? { previewArtifact, autoFocusSidebar: true } : {}),
    ...(out.file ? { sourcePath: out.file, deepLinkUri } : {}),
  };
  return toMetaRecord(meta);
}
