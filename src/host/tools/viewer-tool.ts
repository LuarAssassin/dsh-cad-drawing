import type {
  ActiveViewerState,
  DshToolDefinition,
  PluginSettingsState,
  PreviewArtifact,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { RenderSessionPool } from "../render-session.ts";
import type { SessionCwdResolver } from "../session-cwd.ts";
import type { ViewerStateTracker } from "../viewer-state.ts";
import {
  drawingPath,
  hydratePreview,
  renderPreview,
} from "../preview-loader.ts";
import { extractExecSessionId } from "../viewer-state.ts";
import { ViewerOutputSchema } from "./output-schemas.ts";
import { buildPresentationMeta, shortFileName } from "./presentation.ts";
import { renderViewerOutput } from "./render-output.ts";
import {
  parseToolInput,
  ViewerInputZod,
  ViewerParamsSchema,
} from "./schemas-read.ts";

export interface ViewerToolDeps {
  cliRunner: CliRunner;
  dshHome: string;
  pool?: RenderSessionPool;
  viewerState: ViewerStateTracker;
  getSettings: () => PluginSettingsState;
  resolveSessionCwd?: SessionCwdResolver;
  onPreviewArtifact?: (artifact: PreviewArtifact, sessionId?: string) => void;
}

interface ViewerToolOutput {
  action: "status" | "open";
  open: boolean;
  file: string | null;
  preview_png?: string;
  title?: string | null;
  layout: string | null;
  active_sheet: number | null;
  sheet_title: string | null;
  units: string | null;
  theme: "dark" | "light" | null;
  entity_count: number | null;
  layer_count: number | null;
  sheet_count: number | null;
  hidden_layers: string[];
  dimmed_layers: string[];
  visible_bbox: [number, number, number, number] | null;
  marks_count: number;
  marks: ViewerMarkup[];
  measurements: ViewerSyncedMeasurement[];
  artifact_meta?: Omit<PreviewArtifact, "imageDataUrl">;
}

function toViewerOutput(
  action: "status" | "open",
  state: ActiveViewerState | null,
  artifact?: PreviewArtifact,
): ViewerToolOutput {
  const open = Boolean(state?.open && state.filePath);
  const strippedArtifact = artifact
    ? (() => {
        const { imageDataUrl: _omitted, ...rest } = artifact;
        return rest;
      })()
    : undefined;
  return {
    action,
    open,
    file: open ? (state?.filePath ?? null) : null,
    ...(artifact?.filePath ? { preview_png: artifact.filePath } : {}),
    ...(state?.title ? { title: state.title } : {}),
    layout: open ? (state?.layout ?? null) : null,
    active_sheet: open ? (state?.activeSheet ?? null) : null,
    sheet_title: open ? (state?.sheetTitle ?? null) : null,
    units: open ? (state?.units ?? null) : null,
    theme: open ? (state?.theme ?? null) : null,
    entity_count: open ? (state?.entityCount ?? null) : null,
    layer_count: open ? (state?.layerCount ?? null) : null,
    sheet_count: open ? (state?.sheetCount ?? null) : null,
    hidden_layers: open ? (state?.hiddenLayers ?? []) : [],
    dimmed_layers: open ? (state?.dimmedLayers ?? []) : [],
    visible_bbox: open ? (state?.visibleBbox ?? null) : null,
    marks_count: open ? (state?.marksCount ?? state?.marks?.length ?? 0) : 0,
    marks: open ? (state?.marks ?? []) : [],
    measurements: open ? (state?.measurements ?? []) : [],
    ...(strippedArtifact ? { artifact_meta: strippedArtifact } : {}),
  };
}

function stateFromOutput(out: ViewerToolOutput): ActiveViewerState | null {
  if (!out.open || !out.file) return null;
  return {
    open: true,
    filePath: out.file,
    ...(out.title ? { title: out.title } : {}),
    ...(out.layout ? { layout: out.layout } : {}),
    activeSheet: out.active_sheet,
    sheetTitle: out.sheet_title,
    ...(out.units ? { units: out.units } : {}),
    ...(out.theme ? { theme: out.theme } : {}),
    ...(out.entity_count !== null ? { entityCount: out.entity_count } : {}),
    ...(out.layer_count !== null ? { layerCount: out.layer_count } : {}),
    ...(out.sheet_count !== null ? { sheetCount: out.sheet_count } : {}),
    hiddenLayers: out.hidden_layers,
    dimmedLayers: out.dimmed_layers,
    visibleBbox: out.visible_bbox,
    marksCount: out.marks_count,
    ...(out.marks.length ? { marks: out.marks } : {}),
    ...(out.measurements.length ? { measurements: out.measurements } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function hasViewFocusOptions(input: {
  layout?: string;
  sheet?: number;
  bbox?: [number, number, number, number];
  handle?: string;
  theme?: "dark" | "light";
  hideLayers?: string[];
  dimLayers?: string[];
}): boolean {
  return (
    input.layout !== undefined ||
    input.sheet !== undefined ||
    input.bbox !== undefined ||
    input.handle !== undefined ||
    input.theme !== undefined ||
    input.hideLayers !== undefined ||
    input.dimLayers !== undefined
  );
}

export function createViewerTool(deps: ViewerToolDeps): DshToolDefinition {
  return {
    name: "cad_viewer",
    description:
      "Read or control the built-in DSH right-sidebar CAD viewer (图纸看图器). Call with {} to non-throwingly check which drawing, layout, sheet, hidden/dimmed layers, and viewport bbox are open. Pass 'file' (or omit 'file' when a drawing is already open) with optional layout, sheet, bbox, handle, hideLayers, dimLayers, or theme to open or focus a drawing in the sidebar.",
    parameters: ViewerParamsSchema,
    isConcurrencySafe: (args) => {
      if (typeof args !== "object" || args === null) return true;
      return Object.keys(args).length === 0;
    },
    output: {
      schema: ViewerOutputSchema,
      render(_args, value) {
        const out = value as ViewerToolOutput;
        return renderViewerOutput(
          stateFromOutput(out),
          out.action,
          out.preview_png,
        );
      },
      presentationMeta(_args, value) {
        const out = value as ViewerToolOutput;
        const previewArtifact = out.artifact_meta
          ? (hydratePreview(out.artifact_meta) ?? out.artifact_meta)
          : undefined;
        if (!out.open || !out.file) {
          return buildPresentationMeta({
            tool: "cad_viewer",
            title: "CAD Viewer",
            kpiLine: "No drawing open in sidebar",
            details: [],
          });
        }
        return buildPresentationMeta({
          tool: "cad_viewer",
          title: shortFileName(out.file),
          kpiLine:
            [
              out.layout ? `layout ${out.layout}` : null,
              out.active_sheet !== null ? `sheet #${out.active_sheet}` : null,
              out.layer_count !== null ? `${out.layer_count} layers` : null,
              out.units ?? null,
            ]
              .filter(Boolean)
              .join(" · ") || "Open in sidebar viewer",
          sourcePath: out.file,
          layout: out.layout ?? undefined,
          sheet: out.active_sheet ?? undefined,
          autoFocusSidebar: out.action === "open",
          ...(previewArtifact ? { previewArtifact } : {}),
          details: [
            { label: "File", value: out.file },
            ...(out.visible_bbox
              ? [
                  {
                    label: "Viewport",
                    value: out.visible_bbox.map((n) => n.toFixed(1)).join(", "),
                  },
                ]
              : []),
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(ViewerInputZod, rawInput);
      const sessionId = extractExecSessionId(exec);
      const current = deps.viewerState.get(sessionId);
      const targetFile =
        input.file ??
        (hasViewFocusOptions(input) && current?.open && current.filePath
          ? current.filePath
          : null);
      if (!targetFile) {
        return toViewerOutput("status", current);
      }
      const sessionCwd = await deps.resolveSessionCwd?.(exec);
      const resolvedFile = drawingPath(targetFile, sessionCwd);
      const artifact = await renderPreview(
        {
          path: resolvedFile,
          layout: input.layout ?? current?.layout,
          sheet: input.sheet,
          bbox: input.bbox,
          highlightHandle: input.handle,
          theme: input.theme ?? current?.theme,
          hideLayers: input.hideLayers ?? current?.hiddenLayers,
          dimLayers: input.dimLayers ?? current?.dimmedLayers,
        },
        deps.cliRunner,
        deps.dshHome,
        deps.getSettings().defaultRenderTheme,
        exec?.signal,
        deps.pool,
      );
      deps.onPreviewArtifact?.(artifact, sessionId);
      const updated = deps.onPreviewArtifact
        ? (deps.viewerState.get(sessionId) ??
          deps.viewerState.recordFromArtifact(artifact, sessionId))
        : deps.viewerState.recordFromArtifact(artifact, sessionId);
      return toViewerOutput("open", updated, artifact);
    },
  };
}
