import type {
  ActiveViewerState,
  DshPluginContext,
  DshSystemPromptAssembleContext,
} from "../shared/types.ts";
import type { ViewerStateTracker } from "./viewer-state.ts";
import { readCtxService } from "../shared/types.ts";
import { extractSessionIdFromScope } from "./viewer-state.ts";

export const CAD_PROMPT_SECTION_NAME = "plugin:cad-drawing";
export const CAD_PROMPT_CONTEXT_NAME = "cad:active-drawing";
const DEFAULT_CAD_SECTION_ORDER = 3050;
const DEFAULT_CAD_CONTEXT_ORDER = 215;

export const CAD_SYSTEM_PROMPT_TEXT = [
  "DSH includes an in-app right-sidebar CAD viewer and local `cad_*` tools for DWG/DXF drawings (图纸 / 施工图 / 平面图). Although the browser provides no generic DOM or screenshot context, the right-sidebar CAD viewer exposes any currently open drawing live per turn in runtime context and via `cad_viewer`.",
  "- When the user refers to an open or active CAD drawing, blueprint, or layout, check the active CAD runtime context; if none is shown, call `cad_viewer` (`{}`) — NEVER use `cua` / `cua_run_code` or desktop screenshots to inspect CAD drawings.",
  '- Always run `cad_inspect` first before quantity takeoff or engineering review, and never guess counts, lengths, or areas from images. Calling `cad_viewer`, `cad_inspect`, or `skill({ name: "cad-drawing" })` exposes specialist `cad_*` tools when not yet listed. Do not use `cad_*` on non-CAD source code, Office documents, or ordinary images.',
].join("\n");

function formatBbox(bbox: [number, number, number, number]): string {
  return `[${bbox.map((n) => Number(n.toFixed(2))).join(", ")}]`;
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
  if (state.marksCount && state.marksCount > 0) {
    detailParts.push(`${state.marksCount} user markup(s)`);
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
