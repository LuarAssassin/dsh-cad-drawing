import type {
  Bounds,
  CliInspectResult,
  CliQueryResult,
} from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  PluginSettingsState,
  PreviewArtifact,
  ViewerMarkup,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { RenderSessionPool } from "../render-session.ts";
import type { SessionCwdResolver } from "../session-cwd.ts";
import type { ViewerStateTracker } from "../viewer-state.ts";
import type { ViewerToolInput, ViewerToolOutput } from "./schemas-viewer.ts";
import { normalizeMarksInput } from "../markup-input.ts";
import {
  drawingPath,
  hydratePreview,
  renderPreview,
} from "../preview-loader.ts";
import { extractExecSessionId } from "../viewer-state.ts";
import { buildPresentationMeta, shortFileName } from "./presentation.ts";
import { renderViewerOutput } from "./render-output.ts";
import { parseToolInput } from "./schemas-read.ts";
import {
  hasViewFocusOptions,
  stateFromViewerOutput,
  toViewerOutput,
  ViewerInputZod,
  ViewerOutputSchema,
  ViewerParamsSchema,
} from "./schemas-viewer.ts";

export interface ViewerToolDeps {
  cliRunner: CliRunner;
  dshHome: string;
  pool?: RenderSessionPool;
  viewerState: ViewerStateTracker;
  getSettings: () => PluginSettingsState;
  resolveSessionCwd?: SessionCwdResolver;
  onPreviewArtifact?: (artifact: PreviewArtifact, sessionId?: string) => void;
}

function bboxToBounds(
  bbox: readonly [number, number, number, number] | null | undefined,
): Bounds | undefined {
  if (!bbox) return undefined;
  return {
    min_x: bbox[0],
    min_y: bbox[1],
    max_x: bbox[2],
    max_y: bbox[3],
  };
}

async function resolveTextScaleBounds(
  input: ViewerToolInput,
  currentBounds: Bounds | undefined,
  cliRunner: CliRunner,
  file: string,
  layout: string | undefined,
  sessionCwd: string | undefined,
  signal: AbortSignal | undefined,
): Promise<Bounds | undefined> {
  const needsFallback =
    !input.bbox &&
    !currentBounds &&
    Boolean(
      input.markupJson ||
        input.marks?.some((m) => m.kind === "text" && m.height === undefined),
    );
  if (!needsFallback) return currentBounds;
  const args = ["inspect", file];
  if (layout) args.push("--layout", layout);
  const inspected = await cliRunner
    .runJson<CliInspectResult>(args, { signal, cwd: sessionCwd })
    .catch(() => undefined);
  return inspected?.bounds;
}

export function createViewerTool(deps: ViewerToolDeps): DshToolDefinition {
  return {
    name: "cad_viewer",
    description:
      "Read or control the built-in DSH right-sidebar CAD viewer (图纸看图器). Call with {} to non-throwingly check which drawing, layout, sheet, hidden/dimmed layers, highlighted handle, redline markups, measurements, and viewport bbox are open. Pass 'file' (or omit 'file' when a drawing is already open) with optional layout, sheet, bbox, handle, hideLayers, dimLayers, theme, marks, or clearMarks to open, focus, or project live redline annotations onto the sidebar canvas.",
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
          stateFromViewerOutput(out),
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
              out.highlighted_handle
                ? `handle ${out.highlighted_handle}`
                : null,
              out.marks_count > 0 ? `${out.marks_count} markups` : null,
              out.layer_count !== null ? `${out.layer_count} layers` : null,
              out.units ?? null,
            ]
              .filter(Boolean)
              .join(" · ") || "Open in sidebar viewer",
          sourcePath: out.file,
          layout: out.layout ?? undefined,
          sheet: out.active_sheet ?? undefined,
          handle: out.highlighted_handle ?? undefined,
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
            ...(out.highlighted_handle
              ? [{ label: "Highlighted Handle", value: out.highlighted_handle }]
              : []),
            ...(out.marks_count > 0
              ? [{ label: "Markups", value: String(out.marks_count) }]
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
      const effectiveLayout = input.layout ?? current?.layout;
      const sameDrawing = Boolean(
        current?.open &&
          current.filePath === resolvedFile &&
          (current.layout ?? "") === (effectiveLayout ?? ""),
      );
      const hasMarkEdit =
        input.marks !== undefined ||
        input.markupJson !== undefined ||
        input.clearMarks === true;
      let effectiveMarks: ViewerMarkup[] | undefined;
      if (hasMarkEdit) {
        const scaleBounds = await resolveTextScaleBounds(
          input,
          sameDrawing ? bboxToBounds(current?.visibleBbox) : undefined,
          deps.cliRunner,
          resolvedFile,
          effectiveLayout,
          sessionCwd,
          exec?.signal,
        );
        const incoming = normalizeMarksInput({
          marks: input.marks,
          markupJson: input.markupJson,
          sessionCwd,
          bbox: input.bbox,
          fallbackBounds: scaleBounds,
        });
        const baseMarks =
          !input.clearMarks && sameDrawing ? (current?.marks ?? []) : [];
        effectiveMarks =
          input.appendMarks && !input.clearMarks
            ? [...baseMarks, ...incoming].slice(-2000)
            : incoming;
      } else if (sameDrawing && current?.marks) {
        effectiveMarks = current.marks;
      }

      const explicitHandle = input.handle?.trim().toUpperCase();
      const preservedHandle =
        !explicitHandle &&
        sameDrawing &&
        input.sheet === undefined &&
        input.bbox === undefined
          ? (current?.highlightHandle ?? undefined)
          : undefined;
      const effectiveHandle = explicitHandle ?? preservedHandle;

      const handleQueryPromise = explicitHandle
        ? deps.cliRunner
            .runJson<CliQueryResult>(
              [
                "query",
                resolvedFile,
                "--handle",
                explicitHandle,
                ...(effectiveLayout ? ["--layout", effectiveLayout] : []),
              ],
              { signal: exec?.signal, cwd: sessionCwd },
            )
            .catch(() => undefined)
        : Promise.resolve(undefined);

      const [rawArtifact, handleQuery] = await Promise.all([
        renderPreview(
          {
            path: resolvedFile,
            layout: effectiveLayout,
            sheet:
              input.sheet ??
              (sameDrawing && !input.bbox && !explicitHandle
                ? (current?.activeSheet ?? undefined)
                : undefined),
            bbox: input.bbox,
            highlightHandle: effectiveHandle,
            theme: input.theme ?? (sameDrawing ? current?.theme : undefined),
            hideLayers:
              input.hideLayers ??
              (sameDrawing ? current?.hiddenLayers : undefined),
            dimLayers:
              input.dimLayers ??
              (sameDrawing ? current?.dimmedLayers : undefined),
            ...(effectiveMarks !== undefined ? { marks: effectiveMarks } : {}),
          },
          deps.cliRunner,
          deps.dshHome,
          deps.getSettings().defaultRenderTheme,
          exec?.signal,
          deps.pool,
        ),
        handleQueryPromise,
      ]);

      const resolvedHighlightBounds = explicitHandle
        ? (handleQuery?.aggregate_bounds ??
          (!input.bbox ? (rawArtifact.viewportBounds ?? null) : null))
        : preservedHandle
          ? (current?.highlightBounds ?? null)
          : null;

      const artifact: PreviewArtifact = {
        ...rawArtifact,
        ...(effectiveHandle ? { highlightHandle: effectiveHandle } : {}),
        ...(resolvedHighlightBounds
          ? { highlightBounds: resolvedHighlightBounds }
          : {}),
      };

      deps.onPreviewArtifact?.(artifact, sessionId);
      const updated = deps.onPreviewArtifact
        ? (deps.viewerState.get(sessionId) ??
          deps.viewerState.recordFromArtifact(artifact, sessionId))
        : deps.viewerState.recordFromArtifact(artifact, sessionId);
      return toViewerOutput("open", updated, artifact);
    },
  };
}
