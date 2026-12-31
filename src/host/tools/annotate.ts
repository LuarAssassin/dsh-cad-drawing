import type {
  DshToolDefinition,
  LedgerAnnotation,
  ToolPresentationMeta,
} from "../../shared/types.ts";
import type { CadToolDeps } from "./shared.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import {
  ledgerAnnotationsToViewerMarkups,
  MiaotuPluginError,
  viewerMarkupToLedgerAnnotation,
} from "../../shared/types.ts";
import {
  normalizeMarksInput,
  ToolMarksArrayZod,
  ToolMarksJsonSchema,
} from "../bridge/markup-input.ts";
import {
  buildSafeDeepLink,
  enforceLosslessToolBoundary,
  FILE_PARAM_SCHEMA,
  fmtN,
  HexHandleZod,
  nullableSchema,
  parseToolInput,
  resolveToolDrawing,
  toMetaRecord,
} from "./shared.ts";

const AnnotateInputZod = z.strictObject({
  file: z.string().trim().min(1).optional(),
  action: z.enum(["add", "replace", "remove", "clear", "list"]).optional(),
  layer: z.string().trim().min(1).max(120).optional(),
  marks: ToolMarksArrayZod.optional(),
  markupJson: z.string().trim().min(1).optional(),
  linkedHandles: z.array(HexHandleZod).max(200).optional(),
  removeIds: z.array(z.string().trim().min(1)).max(500).optional(),
  focusViewer: z.boolean().optional(),
});

type AnnotateInput = z.infer<typeof AnnotateInputZod>;

interface CadAnnotateOutput {
  action: "add" | "replace" | "remove" | "clear" | "list";
  file: string;
  layer: string;
  total_annotations: number;
  annotations: LedgerAnnotation[];
  bridge_revision: number;
  index_path: string | null;
}

const ANNOTATION_ITEM_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["id", "layer", "author", "kind", "points", "createdAt"],
  properties: {
    id: { type: "string" },
    layer: { type: "string" },
    author: { type: "string", enum: ["human", "agent"] },
    kind: { type: "string", enum: ["cloud", "arrow", "text"] },
    points: {
      type: "array",
      items: { type: "array", items: { type: "number" } },
    },
    label: { type: "string" },
    height: { type: "number" },
    linkedHandles: { type: "array", items: { type: "string" } },
    createdAt: { type: "string" },
  },
};

export function createCadAnnotateTool(deps: CadToolDeps): DshToolDefinition {
  return enforceLosslessToolBoundary<AnnotateInput, CadAnnotateOutput>({
    name: "cad_annotate",
    description:
      "Manage persistent CAD redline annotations (clouds, arrows, texts) in `.dsh-cad/ledgers/*.ledger.json` (indexed in `.dsh-cad/INDEX.md`) and hot-sync them onto the right-sidebar WebGL2 canvas without modifying the original DWG/DXF bytes.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        file: FILE_PARAM_SCHEMA,
        action: {
          type: "string",
          enum: ["add", "replace", "remove", "clear", "list"],
          description:
            "Ledger action ('add', 'replace', 'remove', 'clear', or 'list'). Defaults to 'add' when `marks`/`markupJson` are given, 'remove' when `removeIds` are given, otherwise 'list'.",
        },
        layer: {
          type: "string",
          description:
            "Logical annotation layer name (defaults to '审图红线').",
        },
        marks: ToolMarksJsonSchema,
        markupJson: {
          type: "string",
          description: "Inline JSON string or file path of world markups.",
        },
        linkedHandles: {
          type: "array",
          items: { type: "string" },
          description: "Optional CAD entity handles linked to added markups.",
        },
        removeIds: {
          type: "array",
          items: { type: "string" },
          description: "Annotation IDs to remove when `action='remove'`.",
        },
        focusViewer: {
          type: "boolean",
          description:
            "Also open/focus the annotated drawing in the right-sidebar CAD viewer.",
        },
      },
    },
    output: {
      schema: {
        type: "object",
        additionalProperties: false,
        required: [
          "action",
          "file",
          "layer",
          "total_annotations",
          "annotations",
          "bridge_revision",
          "index_path",
        ],
        properties: {
          action: {
            type: "string",
            enum: ["add", "replace", "remove", "clear", "list"],
          },
          file: { type: "string" },
          layer: { type: "string" },
          total_annotations: { type: "integer" },
          annotations: { type: "array", items: ANNOTATION_ITEM_SCHEMA },
          bridge_revision: { type: "integer" },
          index_path: nullableSchema({ type: "string" }),
        },
      },
      render: (_args, out) => {
        const lines = [
          `CAD Annotations (${out.action}) on ${out.file}: ${out.total_annotations} persistent markup(s)`,
        ];
        if (out.index_path) {
          lines.push(`Workspace index: ${out.index_path}`);
        }
        for (const ann of out.annotations.slice(0, 20)) {
          const p0 = ann.points[0];
          const p1 = ann.points[1];
          const coord =
            ann.kind === "text" && p0
              ? `[${fmtN(p0[0])}, ${fmtN(p0[1])}] "${ann.label ?? ""}"`
              : p0 && p1
                ? `[${fmtN(p0[0])}, ${fmtN(p0[1])}] -> [${fmtN(p1[0])}, ${fmtN(p1[1])}]`
                : "n/a";
          lines.push(
            `  ${ann.id} | [${ann.layer}] ${ann.kind} (${ann.author}): ${coord}`,
          );
        }
        return [{ type: "text", text: lines.join("\n") }];
      },
      presentationMeta: (_args, out): Record<string, unknown> => {
        const meta: ToolPresentationMeta = {
          tool: "cad_annotate",
          title: `Annotate (${out.action}) · ${path.basename(out.file)}`,
          kpiLine: `${out.total_annotations} persistent redline(s) · layer "${out.layer}"`,
          details: [
            { label: "File", value: out.file },
            { label: "Action", value: out.action },
            ...(out.index_path
              ? [{ label: "Index", value: out.index_path }]
              : []),
          ],
          sourcePath: out.file,
          deepLinkUri: buildSafeDeepLink({ path: out.file }),
        };
        return toMetaRecord(meta);
      },
    },
    isConcurrencySafe: (raw) => {
      const parsed = AnnotateInputZod.safeParse(raw ?? {});
      if (!parsed.success) return false;
      const d = parsed.data;
      const action =
        d.action ??
        (d.marks || d.markupJson
          ? "add"
          : d.removeIds?.length
            ? "remove"
            : "list");
      return action === "list" && !d.focusViewer;
    },
    execute: async (rawInput, exec) => {
      const input = parseToolInput(AnnotateInputZod, rawInput);
      const { filePath, sessionCwd, sessionId } = await resolveToolDrawing(
        input.file,
        exec,
        deps,
      );
      const layer = input.layer ?? "审图红线";
      const action =
        input.action ??
        (input.marks || input.markupJson
          ? "add"
          : input.removeIds?.length
            ? "remove"
            : "list");

      if (action === "list") {
        const ledger = deps.workspaceStore.peekLedger(filePath, sessionCwd);
        const loc = deps.workspaceStore.resolveLocation(filePath, sessionCwd);
        const viewer = deps.coordinator.get(sessionId);
        return {
          action: "list",
          file: filePath,
          layer,
          total_annotations: ledger.annotations.length,
          annotations: ledger.annotations,
          bridge_revision: viewer?.bridgeRevision ?? 0,
          index_path: fs.existsSync(loc.indexPath) ? loc.indexPath : null,
        };
      }

      if (
        (action === "add" || action === "replace") &&
        !input.marks?.length &&
        !input.markupJson
      ) {
        throw new MiaotuPluginError(
          "INVALID_ARGS",
          `Invalid tool arguments: marks: \`marks\` or \`markupJson\` is required when action="${action}".`,
        );
      }
      if (action === "remove" && !input.removeIds?.length) {
        throw new MiaotuPluginError(
          "INVALID_ARGS",
          "Invalid tool arguments: removeIds: `removeIds` is required when action='remove'.",
        );
      }

      const incomingMarks =
        action === "add" || action === "replace"
          ? normalizeMarksInput({
              marks: input.marks,
              markupJson: input.markupJson,
              sessionCwd,
            })
          : [];

      const nowIso = new Date().toISOString();
      const updated = await deps.workspaceStore.updateLedger(
        filePath,
        sessionCwd,
        "Agent (cad_annotate)",
        (cur) => {
          if (action === "clear") {
            return {
              ...cur,
              annotations: input.layer
                ? cur.annotations.filter((a) => a.layer !== input.layer)
                : [],
            };
          }
          if (action === "remove") {
            const drop = new Set(input.removeIds ?? []);
            return {
              ...cur,
              annotations: cur.annotations.filter((a) => !drop.has(a.id)),
            };
          }
          const base =
            action === "replace"
              ? input.layer
                ? cur.annotations.filter((a) => a.layer !== input.layer)
                : []
              : [...cur.annotations];
          let seq = base.length;
          const usedIds = new Set(base.map((a) => a.id));
          const created = incomingMarks.map((m) => {
            seq += 1;
            let id = `ann-${seq}`;
            while (usedIds.has(id)) {
              seq += 1;
              id = `ann-${seq}`;
            }
            usedIds.add(id);
            return viewerMarkupToLedgerAnnotation(m, {
              id,
              layer,
              author: "agent",
              linkedHandles: input.linkedHandles,
              createdAt: nowIso,
            });
          });
          return { ...cur, annotations: [...base, ...created] };
        },
      );

      const syncedMarks = ledgerAnnotationsToViewerMarkups(
        updated.ledger.annotations,
      );
      let bridgeRev = deps.coordinator.notifyLedgerUpdated({
        drawingPath: filePath,
        sessionId,
        marks: syncedMarks,
      });
      if (input.focusViewer) {
        bridgeRev = deps.coordinator.dispatchCommand(sessionId, {
          filePath,
          marks: syncedMarks,
        }).bridgeRevision;
      }

      return {
        action,
        file: filePath,
        layer,
        total_annotations: updated.ledger.annotations.length,
        annotations: updated.ledger.annotations,
        bridge_revision: bridgeRev,
        index_path: updated.location.indexPath,
      };
    },
  });
}
