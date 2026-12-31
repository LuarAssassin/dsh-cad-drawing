import type { Bounds } from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  NamedHighlightGroup,
  OpenDesktopResult,
  ViewerMarkup,
} from "../../shared/types.ts";
import type { CadToolDeps } from "./shared.ts";
import type { CadViewerOutput } from "./viewer-view.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import {
  ledgerAnnotationsToViewerMarkups,
  viewerMarkupToLedgerAnnotation,
} from "../../shared/types.ts";
import {
  normalizeMarksInput,
  ToolMarksArrayZod,
  ToolMarksJsonSchema,
} from "../bridge/markup-input.ts";
import {
  assertLocalExecutionHost,
  extractExecSessionId,
  resolveDesktopTargetPath,
} from "../bridge/session-cwd.ts";
import {
  arrSchema,
  BBOX_PARAM_SCHEMA,
  BOOL_S,
  enforceLosslessToolBoundary,
  FILE_PARAM_SCHEMA,
  HexHandleZod,
  LayerNamesZod,
  LAYOUT_PARAM_SCHEMA,
  objSchema,
  parseToolInput,
  resolveToolDrawing,
  STR_S,
  WorldBboxZod,
} from "./shared.ts";
import {
  buildViewerPresentationMeta,
  renderViewerBlocks,
  toViewerOutput,
  VIEWER_OUTPUT_SCHEMA,
} from "./viewer-view.ts";

const HighlightGroupZod = z.strictObject({
  name: z.string().trim().min(1).max(120),
  color: z.string().trim().min(1).max(32).optional(),
  handles: z.array(HexHandleZod).min(1).max(500),
});

const ViewerInputZod = z.strictObject({
  file: z.string().trim().min(1).optional(),
  layout: z.string().trim().min(1).optional(),
  sheet: z.number().int().min(0).optional(),
  bbox: WorldBboxZod.optional(),
  handle: HexHandleZod.optional(),
  highlights: z.array(HighlightGroupZod).max(64).optional(),
  hideLayers: LayerNamesZod.optional(),
  dimLayers: LayerNamesZod.optional(),
  theme: z.enum(["dark", "light"]).optional(),
  marks: ToolMarksArrayZod.optional(),
  markupJson: z.string().trim().min(1).optional(),
  appendMarks: z.boolean().optional(),
  clearMarks: z.boolean().optional(),
  persistMarks: z.boolean().optional(),
  openDesktop: z.boolean().optional(),
});

type ViewerInput = z.infer<typeof ViewerInputZod>;

function isPureStatusCall(input: ViewerInput): boolean {
  return (
    input.file === undefined &&
    input.layout === undefined &&
    input.sheet === undefined &&
    input.bbox === undefined &&
    input.handle === undefined &&
    input.highlights === undefined &&
    input.hideLayers === undefined &&
    input.dimLayers === undefined &&
    input.theme === undefined &&
    input.marks === undefined &&
    input.markupJson === undefined &&
    !input.appendMarks &&
    !input.clearMarks &&
    !input.openDesktop
  );
}

export function createCadViewerTool(deps: CadToolDeps): DshToolDefinition {
  return enforceLosslessToolBoundary<ViewerInput, CadViewerOutput>({
    name: "cad_viewer",
    description:
      "Read or drive the interactive right-sidebar WebGL2 CAD canvas (bidirectional human-agent bridge). Call with `{}` to inspect the user's open drawing, visible viewport bbox, selected entity handles, redline markups, and measurements; pass `file`, `sheet`, `bbox`, `handle`, `highlights`, layer overrides, `marks`, or `openDesktop` to open/focus the drawing live.",
    parameters: objSchema([], {
      file: FILE_PARAM_SCHEMA,
      layout: LAYOUT_PARAM_SCHEMA,
      sheet: { type: "integer", description: "Zero-based sheet index." },
      bbox: BBOX_PARAM_SCHEMA,
      handle: {
        type: "string",
        description: "Hexadecimal CAD entity handle to highlight and focus.",
      },
      highlights: arrSchema(
        objSchema(["name", "handles"], {
          name: STR_S,
          color: STR_S,
          handles: arrSchema(STR_S),
        }),
        "Named entity highlight groups [{ name, color?, handles }].",
      ),
      hideLayers: arrSchema(STR_S, "Layer names to hide."),
      dimLayers: arrSchema(STR_S, "Layer names to dim."),
      theme: { type: "string", enum: ["dark", "light"] },
      marks: ToolMarksJsonSchema,
      markupJson: {
        type: "string",
        description: "Inline JSON or path of world markups.",
      },
      appendMarks: BOOL_S,
      clearMarks: BOOL_S,
      persistMarks: BOOL_S,
      openDesktop: {
        type: "boolean",
        description:
          "Also launch optional Miaotu CAD desktop companion (`miaotu://open`).",
      },
    }),
    output: {
      schema: VIEWER_OUTPUT_SCHEMA,
      render: (_args, out) => renderViewerBlocks(out),
      presentationMeta: (_args, out) => buildViewerPresentationMeta(out),
    },
    isConcurrencySafe: (raw) => {
      const parsed = ViewerInputZod.safeParse(raw ?? {});
      return parsed.success && isPureStatusCall(parsed.data);
    },
    execute: async (rawInput, exec) => {
      assertLocalExecutionHost(exec, deps.ctx);
      const input = parseToolInput(ViewerInputZod, rawInput);
      const sessionId = extractExecSessionId(exec);
      if (isPureStatusCall(input)) {
        return toViewerOutput("status", deps.coordinator.get(sessionId));
      }

      const sessionCwd = await deps.resolveSessionCwd(exec);
      let desktopResult: OpenDesktopResult | null = null;
      if (input.openDesktop) {
        const rawTarget =
          input.file ?? deps.coordinator.resolveOpenFile(sessionId) ?? "";
        desktopResult = await deps.desktopAppManager.open({
          path: resolveDesktopTargetPath(rawTarget, sessionCwd),
          layout: input.layout,
          sheet: input.sheet,
          handle: input.handle,
        });
      }

      const { filePath } = await resolveToolDrawing(input.file, exec, deps);
      const prev = deps.coordinator.get(sessionId);
      const sameFile = prev?.open && prev.filePath === filePath;
      let units = sameFile ? prev?.units : undefined;
      let activeLayout =
        input.layout ?? (sameFile ? prev?.layout : undefined) ?? "Model";
      let entityCount = sameFile ? prev?.entityCount : undefined;
      let layerCount = sameFile ? prev?.layerCount : undefined;
      let sheetCount = sameFile ? prev?.sheetCount : undefined;
      let sheetTitle =
        input.sheet === undefined && sameFile ? prev?.sheetTitle : null;
      let docBounds: Bounds | null = null;

      if (
        !sameFile ||
        input.layout !== undefined ||
        input.sheet !== undefined
      ) {
        try {
          const opened = await deps.kernel.openDocument(filePath, {
            layout: input.layout,
            cwd: sessionCwd,
            signal: exec?.signal,
          });
          units = opened.inspect.units;
          activeLayout = opened.inspect.active_layout;
          entityCount = opened.inspect.entity_count;
          layerCount = opened.inspect.layer_count;
          sheetCount = opened.sheets.sheets.length;
          docBounds = opened.inspect.bounds;
          if (input.sheet !== undefined) {
            sheetTitle =
              opened.sheets.sheets.find((s) => s.index === input.sheet)
                ?.title ?? null;
          }
        } catch (err) {
          if (!input.openDesktop || fs.existsSync(filePath)) throw err;
        }
      }

      let highlightBounds: Bounds | null | undefined;
      let resolvedHighlights: NamedHighlightGroup[] | undefined;
      const requestedHandles = [
        ...new Set([
          ...(input.handle ? [input.handle.toUpperCase()] : []),
          ...(input.highlights?.flatMap((g) =>
            g.handles.map((h) => h.toUpperCase()),
          ) ?? []),
        ]),
      ];
      if (requestedHandles.length > 0) {
        const boundsByHandle = new Map<string, Bounds>();
        try {
          const q = await deps.kernel.query(filePath, {
            layout: activeLayout,
            handles: requestedHandles.slice(0, 1000),
            limit: Math.min(1000, requestedHandles.length),
            cwd: sessionCwd,
            signal: exec?.signal,
          });
          for (const ent of q.entities) {
            boundsByHandle.set(ent.handle.toUpperCase(), ent.bounds);
          }
        } catch {}
        if (input.handle) {
          highlightBounds =
            boundsByHandle.get(input.handle.toUpperCase()) ?? null;
        }
        if (input.highlights) {
          resolvedHighlights = input.highlights.map((g) => {
            let union: Bounds | null = null;
            for (const h of g.handles) {
              const b = boundsByHandle.get(h.toUpperCase());
              if (!b) continue;
              union = union
                ? {
                    min_x: Math.min(union.min_x, b.min_x),
                    min_y: Math.min(union.min_y, b.min_y),
                    max_x: Math.max(union.max_x, b.max_x),
                    max_y: Math.max(union.max_y, b.max_y),
                  }
                : { ...b };
            }
            return {
              ...g,
              bounds: union,
            };
          });
        }
      }

      let nextMarks: ViewerMarkup[] | undefined;
      if (input.clearMarks) {
        nextMarks = [];
      } else if (input.marks || input.markupJson) {
        const parsedMarks = normalizeMarksInput({
          marks: input.marks,
          markupJson: input.markupJson,
          sessionCwd,
          bbox: input.bbox,
          fallbackBounds: docBounds,
        });
        nextMarks =
          input.appendMarks && sameFile && prev?.marks
            ? [...prev.marks, ...parsedMarks]
            : parsedMarks;
      } else if (!sameFile) {
        const ledger = deps.workspaceStore.peekLedger(filePath, sessionCwd);
        if (ledger.annotations.length > 0) {
          nextMarks = ledgerAnnotationsToViewerMarkups(ledger.annotations);
        }
      }

      if (input.persistMarks && nextMarks !== undefined) {
        const marksToSave = nextMarks;
        const nowIso = new Date().toISOString();
        await deps.workspaceStore.updateLedger(
          filePath,
          sessionCwd,
          "Agent (cad_viewer)",
          (cur) => ({
            ...cur,
            annotations: marksToSave.map((m, idx) =>
              viewerMarkupToLedgerAnnotation(m, {
                id: `ann-${idx + 1}`,
                author: "agent",
                createdAt: nowIso,
              }),
            ),
          }),
        );
      }

      const nextState = deps.coordinator.dispatchCommand(sessionId, {
        filePath,
        title: path.basename(filePath),
        layout: activeLayout,
        ...(input.sheet !== undefined ? { sheet: input.sheet } : {}),
        ...(sheetTitle !== undefined ? { sheetTitle } : {}),
        ...(units ? { units } : {}),
        ...(entityCount !== undefined ? { entityCount } : {}),
        ...(layerCount !== undefined ? { layerCount } : {}),
        ...(sheetCount !== undefined ? { sheetCount } : {}),
        ...(input.bbox !== undefined ? { bbox: input.bbox } : {}),
        ...(input.handle !== undefined
          ? { highlightHandle: input.handle, highlightBounds }
          : {}),
        ...(resolvedHighlights !== undefined
          ? { highlights: resolvedHighlights }
          : {}),
        ...(input.hideLayers !== undefined
          ? { hideLayers: input.hideLayers }
          : {}),
        ...(input.dimLayers !== undefined
          ? { dimLayers: input.dimLayers }
          : {}),
        theme:
          input.theme ??
          (sameFile ? prev?.theme : undefined) ??
          deps.getSettings().defaultRenderTheme,
        ...(nextMarks !== undefined ? { marks: nextMarks } : {}),
      });

      return toViewerOutput("control", nextState, desktopResult);
    },
  });
}
