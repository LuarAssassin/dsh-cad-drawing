import type { CliInspectResult, CliSheetItem } from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  ToolPresentationMeta,
} from "../../shared/types.ts";
import type { CadToolDeps } from "./shared.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import {
  BOUNDS_OUTPUT_SCHEMA,
  buildSafeDeepLink,
  DIAGNOSTICS_OUTPUT_SCHEMA,
  enforceLosslessToolBoundary,
  FILE_PARAM_SCHEMA,
  fmtN,
  formatBoundsText,
  formatDiagnosticsLine,
  LAYOUT_PARAM_SCHEMA,
  nullableSchema,
  parseToolInput,
  resolveToolDrawing,
  toMetaRecord,
  toPresentationWarning,
} from "./shared.ts";

const InspectInputZod = z.strictObject({
  file: z.string().trim().min(1).optional(),
  layout: z.string().trim().min(1).optional(),
  includeSheets: z.boolean().optional(),
});

type InspectInput = z.infer<typeof InspectInputZod>;

interface WorkspaceLedgerStatus {
  has_original_backup: boolean;
  original_backup_path: string | null;
  annotation_count: number;
  measurement_count: number;
  takeoff_count: number;
  open_audit_issues: number;
  index_path: string | null;
}

interface CadInspectOutput extends CliInspectResult {
  font_dirs_received?: string[];
  sheets?: CliSheetItem[];
  workspace_state: WorkspaceLedgerStatus;
}

const SHEET_ITEM_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: [
    "index",
    "title",
    "bounds",
    "width",
    "height",
    "aspect_ratio",
    "entity_count",
  ],
  properties: {
    index: { type: "integer" },
    title: nullableSchema({ type: "string" }),
    bounds: BOUNDS_OUTPUT_SCHEMA,
    width: { type: "number" },
    height: { type: "number" },
    aspect_ratio: { type: "number" },
    entity_count: { type: "integer" },
  },
};

export function createCadInspectTool(deps: CadToolDeps): DshToolDefinition {
  return enforceLosslessToolBoundary<InspectInput, CadInspectOutput>({
    name: "cad_inspect",
    description:
      "Inspect a DWG/DXF/NCAD drawing's format, DWG version, SHA-256, units, layouts, world bounds, entity/layer/text/sheet/block counts, diagnostics, and `.dsh-cad/` backup/ledger status (zero disk write on pure read).",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        file: FILE_PARAM_SCHEMA,
        layout: LAYOUT_PARAM_SCHEMA,
        includeSheets: {
          type: "boolean",
          description:
            "Also detect and include sheet title-block sub-frames (`sheets[]`) in one call.",
        },
      },
    },
    output: {
      schema: {
        type: "object",
        additionalProperties: false,
        required: [
          "ok",
          "schema_version",
          "elapsed_ms",
          "file",
          "sha256",
          "format",
          "dwg_version",
          "units",
          "active_layout",
          "layouts",
          "bounds",
          "entity_count",
          "segment_count",
          "triangle_count",
          "layer_count",
          "text_count",
          "sheet_count",
          "block_ref_count",
          "diagnostics",
          "workspace_state",
        ],
        properties: {
          ok: { type: "boolean" },
          schema_version: { type: "integer" },
          elapsed_ms: { type: "number" },
          id: { oneOf: [{ type: "integer" }, { type: "string" }] },
          doc_rev: { type: "integer" },
          file: { type: "string" },
          sha256: { type: "string" },
          format: { type: "string", enum: ["dwg", "dxf", "ncad"] },
          dwg_version: nullableSchema({ type: "string" }),
          units: { type: "string" },
          active_layout: { type: "string" },
          layouts: { type: "array", items: { type: "string" } },
          bounds: BOUNDS_OUTPUT_SCHEMA,
          entity_count: { type: "integer" },
          segment_count: { type: "integer" },
          triangle_count: { type: "integer" },
          layer_count: { type: "integer" },
          text_count: { type: "integer" },
          sheet_count: { type: "integer" },
          block_ref_count: { type: "integer" },
          font_dirs_received: { type: "array", items: { type: "string" } },
          sheets: { type: "array", items: SHEET_ITEM_SCHEMA },
          diagnostics: DIAGNOSTICS_OUTPUT_SCHEMA,
          workspace_state: {
            type: "object",
            additionalProperties: false,
            required: [
              "has_original_backup",
              "original_backup_path",
              "annotation_count",
              "measurement_count",
              "takeoff_count",
              "open_audit_issues",
              "index_path",
            ],
            properties: {
              has_original_backup: { type: "boolean" },
              original_backup_path: nullableSchema({ type: "string" }),
              annotation_count: { type: "integer" },
              measurement_count: { type: "integer" },
              takeoff_count: { type: "integer" },
              open_audit_issues: { type: "integer" },
              index_path: nullableSchema({ type: "string" }),
            },
          },
        },
      },
      render: (_args, out) => {
        const fmtLabel = out.dwg_version
          ? `${out.format.toUpperCase()} (${out.dwg_version})`
          : out.format.toUpperCase();
        const lines = [
          `CAD Inspect: ${out.file}`,
          `Format: ${fmtLabel} | Units: ${out.units} | Active layout: ${out.active_layout} (all: ${out.layouts.join(", ")})`,
          `Counts: ${out.entity_count} entities | ${out.layer_count} layers | ${out.sheet_count} sheets | ${out.text_count} texts | ${out.block_ref_count} block refs`,
          `World bounds: ${formatBoundsText(out.bounds)} (span ${fmtN(out.bounds.max_x - out.bounds.min_x)} × ${fmtN(out.bounds.max_y - out.bounds.min_y)})`,
        ];
        if (out.sheets?.length) {
          const shown = out.sheets
            .slice(0, 12)
            .map(
              (s) =>
                `#${s.index} ${s.title ? `"${s.title}" ` : ""}${formatBoundsText(s.bounds)} (${s.entity_count} entities)`,
            );
          lines.push(`Sheets (${out.sheets.length}): ${shown.join("; ")}`);
        }
        const ws = out.workspace_state;
        if (
          ws.has_original_backup ||
          ws.annotation_count > 0 ||
          ws.measurement_count > 0 ||
          ws.open_audit_issues > 0
        ) {
          lines.push(
            `Workspace ledger: backup=${ws.has_original_backup ? ws.original_backup_path : "none"} | annotations=${ws.annotation_count} | measurements=${ws.measurement_count} | open_issues=${ws.open_audit_issues}${ws.index_path ? ` | index=${ws.index_path}` : ""}`,
          );
        }
        const warnLine = formatDiagnosticsLine(out.diagnostics);
        if (warnLine) lines.push(warnLine);
        return [{ type: "text", text: lines.join("\n") }];
      },
      presentationMeta: (_args, out): Record<string, unknown> => {
        const warning = toPresentationWarning(out.diagnostics);
        const meta: ToolPresentationMeta = {
          tool: "cad_inspect",
          title: `Inspect · ${path.basename(out.file)}`,
          kpiLine: `${out.format.toUpperCase()}${out.dwg_version ? ` ${out.dwg_version}` : ""} · ${out.entity_count.toLocaleString()} entities · ${out.layer_count} layers · ${out.sheet_count} sheets`,
          elapsedMs: out.elapsed_ms,
          ...(warning ? { warning } : {}),
          details: [
            { label: "File", value: out.file },
            { label: "Units", value: out.units },
            { label: "Active layout", value: out.active_layout },
            { label: "Bounds", value: formatBoundsText(out.bounds) },
            { label: "SHA-256", value: out.sha256.slice(0, 16) },
          ],
          sourcePath: out.file,
          layout: out.active_layout,
          deepLinkUri: buildSafeDeepLink({
            path: out.file,
            layout: out.active_layout,
          }),
        };
        return toMetaRecord(meta);
      },
    },
    isConcurrencySafe: () => true,
    execute: async (rawInput, exec) => {
      const input = parseToolInput(InspectInputZod, rawInput);
      const { filePath, sessionCwd } = await resolveToolDrawing(
        input.file,
        exec,
        deps,
      );
      const inspectRes = await deps.kernel.inspect(filePath, {
        layout: input.layout,
        cwd: sessionCwd,
        signal: exec?.signal,
      });
      let sheets: CliSheetItem[] | undefined;
      if (input.includeSheets) {
        const sheetsRes = await deps.kernel.sheets(filePath, {
          layout: input.layout,
          cwd: sessionCwd,
          signal: exec?.signal,
        });
        sheets = sheetsRes.sheets;
      }
      const backup = deps.workspaceStore.findOriginalBackup(
        filePath,
        sessionCwd,
      );
      const ledger = deps.workspaceStore.peekLedger(filePath, sessionCwd);
      const loc = deps.workspaceStore.resolveLocation(filePath, sessionCwd);
      return {
        ...inspectRes,
        file: filePath,
        ...(sheets ? { sheets } : {}),
        workspace_state: {
          has_original_backup: Boolean(backup),
          original_backup_path: backup?.backupAbsPath ?? null,
          annotation_count: ledger.annotations.length,
          measurement_count: ledger.measurements.length,
          takeoff_count: ledger.takeoffItems.length,
          open_audit_issues: ledger.auditIssues.filter(
            (i) => i.status === "open",
          ).length,
          index_path: fs.existsSync(loc.indexPath) ? loc.indexPath : null,
        },
      };
    },
  });
}
