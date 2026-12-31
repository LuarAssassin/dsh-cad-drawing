import type {
  ActiveViewerState,
  DshPluginContext,
  DshSystemPromptAssembleContext,
  Point,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../shared/types.ts";
import type { ViewerStateTracker } from "./viewer-state.ts";
import { readCtxService } from "../shared/types.ts";
import { extractSessionIdFromScope } from "./viewer-state.ts";

export const CAD_PROMPT_SECTION_NAME = "plugin:cad-drawing";
export const CAD_PROMPT_CONTEXT_NAME = "cad:active-drawing";
const DEFAULT_CAD_SECTION_ORDER = 3050;
const DEFAULT_CAD_CONTEXT_ORDER = 215;

export const CAD_SYSTEM_PROMPT_TEXT = [
  "DSH includes an in-app right-sidebar CAD viewer and 13 deterministic local `cad_*` tools for DWG/DXF drawings (图纸 / 施工图 / 平面图). Although the browser provides no generic DOM or screenshot context, the right-sidebar CAD viewer exposes any currently open drawing live per turn in runtime context and via `cad_viewer`.",
  "- When the user refers to an open or active CAD drawing, blueprint, or layout, check the active CAD runtime context; if none is shown, call `cad_viewer` (`{}`) — NEVER use `cua` / `cua_run_code` or desktop screenshots to inspect CAD drawings.",
  "- Always run `cad_inspect` first before quantity takeoff or engineering review, and never guess counts, lengths, or areas from images. Relative paths passed to `cad_*` tools automatically resolve against the active session working directory. Do not use `cad_*` on non-CAD source code, Office documents, or ordinary images.",
].join("\n");

function fmtN(n: number): number {
  return Number(n.toFixed(2));
}

function formatBbox(bbox: [number, number, number, number]): string {
  return `[${bbox.map(fmtN).join(", ")}]`;
}

function pointsBbox(
  pts: readonly Point[],
): [number, number, number, number] | null {
  if (pts.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function formatMarkupSummary(m: ViewerMarkup, idx: number): string {
  if (m.kind === "text") {
    return `#${idx + 1} text at [${fmtN(m.a[0])}, ${fmtN(m.a[1])}]: "${m.text}"`;
  }
  const box = pointsBbox([m.a, m.b]);
  if (m.kind === "cloud") {
    return `#${idx + 1} cloud bbox ${box ? formatBbox(box) : "n/a"}`;
  }
  return `#${idx + 1} arrow [${fmtN(m.a[0])}, ${fmtN(m.a[1])}] -> [${fmtN(m.b[0])}, ${fmtN(m.b[1])}]`;
}

function formatMeasurementSummary(
  item: ViewerSyncedMeasurement,
  units: string | undefined,
): string {
  const unitSuffix =
    item.kind === "angle"
      ? "°"
      : units
        ? ` ${units}${item.kind === "area" ? "²" : ""}`
        : "";
  const tag = item.active ? `${item.category} (active)` : item.category;
  const pts = item.points;
  const p0 = pts?.[0];
  const p1 = pts?.[1];
  let coords = "";
  if (pts?.length === 2 && p0 && p1 && item.kind === "distance") {
    coords = ` ([${fmtN(p0[0])}, ${fmtN(p0[1])}] -> [${fmtN(p1[0])}, ${fmtN(p1[1])}])`;
  } else if (pts && pts.length > 0) {
    const box = pointsBbox(pts);
    coords = box ? ` (${pts.length} pts, bbox ${formatBbox(box)})` : "";
  }
  return `[${tag}] ${item.kind}=${fmtN(item.value)}${unitSuffix}${coords}`;
}

export function formatActiveViewerContext(
  state: ActiveViewerState | null,
): string {
  if (!state?.open || !state.filePath) {
    return "";
  }
  const viewParts: string[] = [];
  if (state.layout) viewParts.push(`layout "${state.layout}"`);
  if (state.activeSheet !== null && state.activeSheet !== undefined) {
    const label = state.sheetTitle
      ? `#${state.activeSheet} ("${state.sheetTitle}")`
      : `#${state.activeSheet}`;
    viewParts.push(`sheet ${label}`);
  }
  if (state.units) viewParts.push(`units ${state.units}`);
  if (state.theme) viewParts.push(`theme ${state.theme}`);

  const detailParts: string[] = [];
  if (state.entityCount !== undefined) {
    detailParts.push(`${state.entityCount} entities`);
  }
  if (state.layerCount !== undefined) {
    const hidden = state.hiddenLayers?.length
      ? `${state.hiddenLayers.length} hidden: ${state.hiddenLayers.slice(0, 6).join(", ")}`
      : "0 hidden";
    detailParts.push(`${state.layerCount} layers (${hidden})`);
  }
  if (state.sheetCount !== undefined) {
    detailParts.push(`${state.sheetCount} sheets`);
  }
  if (state.visibleBbox) {
    detailParts.push(`visible world bbox ${formatBbox(state.visibleBbox)}`);
  }
  if (state.highlightHandle) {
    const hb = state.highlightBounds;
    const hbText = hb
      ? ` (bounds ${formatBbox([hb.min_x, hb.min_y, hb.max_x, hb.max_y])})`
      : "";
    detailParts.push(`highlighted handle ${state.highlightHandle}${hbText}`);
  }
  const marksTotal = state.marksCount ?? state.marks?.length ?? 0;
  if (marksTotal > 0) {
    detailParts.push(`${marksTotal} user markup(s)`);
  }
  if (state.measurements?.length) {
    detailParts.push(`${state.measurements.length} measurement(s)`);
  }

  const lines = [
    "Active CAD drawing currently open in the DSH right-sidebar viewer (live snapshot):",
    `- File: "${state.filePath}"`,
  ];
  if (viewParts.length > 0) {
    lines.push(`- View: ${viewParts.join(", ")}`);
  }
  if (detailParts.length > 0) {
    lines.push(`- State: ${detailParts.join(", ")}`);
  }
  if (state.marks?.length) {
    const shown = state.marks.slice(0, 8).map(formatMarkupSummary);
    const extra =
      state.marks.length > 8
        ? ` (+${state.marks.length - 8} more via cad_viewer)`
        : "";
    lines.push(`- User redline markups: ${shown.join("; ")}${extra}`);
  }
  if (state.measurements?.length) {
    const shown = state.measurements
      .slice(0, 8)
      .map((m) => formatMeasurementSummary(m, state.units));
    const extra =
      state.measurements.length > 8
        ? ` (+${state.measurements.length - 8} more via cad_viewer)`
        : "";
    lines.push(`- User measurements: ${shown.join("; ")}${extra}`);
  }
  lines.push(
    "You can see and analyze this open drawing directly with `cad_*` tools (pass this `file` or omit `file` to target it). Do not use `cua` screenshots.",
  );
  return lines.join("\n");
}

function extractAssembleSessionId(
  context: DshSystemPromptAssembleContext | undefined,
): string | undefined {
  if (!context) return undefined;
  return (
    context.session?.id?.trim() ||
    extractSessionIdFromScope(context.scope) ||
    extractSessionIdFromScope(context.agent)
  );
}

export function registerCadSystemPrompt(
  ctx: DshPluginContext,
  viewerState: ViewerStateTracker,
): () => void {
  const sysPrompt = readCtxService(ctx, "systemPrompt");
  if (!sysPrompt) {
    return () => {};
  }
  const disposers: Array<() => void> = [];

  if (typeof sysPrompt.section === "function") {
    let sectionOrder = DEFAULT_CAD_SECTION_ORDER;
    if (typeof sysPrompt.getSectionOrder === "function") {
      try {
        sectionOrder = sysPrompt.getSectionOrder("TOOL_COMPUTER_USE") + 50;
      } catch {
        sectionOrder = DEFAULT_CAD_SECTION_ORDER;
      }
    }
    const offSection = sysPrompt.section({
      name: CAD_PROMPT_SECTION_NAME,
      order: sectionOrder,
      interpolate: false,
      retirement:
        "The CAD drawing sidebar viewer and cad_* tool instructions no longer apply.",
      text: CAD_SYSTEM_PROMPT_TEXT,
    });
    if (typeof offSection === "function") disposers.push(offSection);
  }

  if (typeof sysPrompt.context === "function") {
    let contextOrder = DEFAULT_CAD_CONTEXT_ORDER;
    if (typeof sysPrompt.getContextOrder === "function") {
      try {
        contextOrder = sysPrompt.getContextOrder("WEB_SURFACE") + 5;
      } catch {
        contextOrder = DEFAULT_CAD_CONTEXT_ORDER;
      }
    }
    const offContext = sysPrompt.context({
      name: CAD_PROMPT_CONTEXT_NAME,
      order: contextOrder,
      interpolate: false,
      text: (assembleCtx) =>
        formatActiveViewerContext(
          viewerState.get(extractAssembleSessionId(assembleCtx)),
        ),
    });
    if (typeof offContext === "function") disposers.push(offContext);
  }

  return () => {
    while (disposers.length > 0) {
      const fn = disposers.pop();
      try {
        fn?.();
      } catch {
        continue;
      }
    }
  };
}
