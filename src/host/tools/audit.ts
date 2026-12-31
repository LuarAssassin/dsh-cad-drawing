import type { CliDiffResult } from "../../shared/cli-types.ts";
import type {
  AssetTokenDescriptor,
  ContentBlock,
  DshImageAttachmentRef,
  DshToolDefinition,
  LedgerAuditIssue,
  PreviewArtifact,
  ToolPresentationMeta,
} from "../../shared/types.ts";
import type { CadToolDeps } from "./shared.ts";
import * as path from "node:path";
import { z } from "zod";
import { MiaotuPluginError } from "../../shared/types.ts";
import { resolvePathWithCwd } from "../bridge/session-cwd.ts";
import { trySavePngAttachment } from "../exporters/host-integrations.ts";
import { resolveSafeDrawingPath } from "../kernel/document-kernel.ts";
import { assertSafeDeliverableOutPath } from "../workspace/dsh-cad-store.ts";
import {
  arrSchema,
  ASSET_TOKEN_SCHEMA,
  BBOX_PARAM_SCHEMA,
  BOOL_S,
  BOUNDS_OUTPUT_SCHEMA,
  buildSafeDeepLink,
  DIAGNOSTICS_OUTPUT_SCHEMA,
  enforceLosslessToolBoundary,
  FILE_PARAM_SCHEMA,
  fmtN,
  formatBoundsText,
  formatDiagnosticsLine,
  HexHandleZod,
  IMAGE_ATTACHMENT_SCHEMA,
  INT_S,
  LAYOUT_PARAM_SCHEMA,
  nullableSchema,
  NUM_S,
  objSchema,
  parseToolInput,
  resolveToolDrawing,
  STR_S,
  toMetaRecord,
  toPresentationWarning,
  WorldBboxZod,
} from "./shared.ts";

const AuditIssueInputZod = z.strictObject({
  id: z.string().trim().min(1).max(80).optional(),
  severity: z.enum(["error", "warning", "info"]),
  kind: z.string().trim().min(1).max(80),
  summary: z.string().trim().min(1).max(500),
  bbox: WorldBboxZod.optional(),
  handles: z.array(HexHandleZod).max(200).optional(),
  status: z.enum(["open", "confirmed", "dismissed"]).optional(),
});

const AuditInputZod = z.strictObject({
  file: z.string().trim().min(1).optional(),
  revisedFile: z.string().trim().min(1).optional(),
  baseFile: z.string().trim().min(1).optional(),
  layout: z.string().trim().min(1).optional(),
  tolerance: z.number().finite().min(0).optional(),
  alignSheets: z.boolean().optional(),
  focusDiff: z.boolean().optional(),
  renderOverlay: z.boolean().optional(),
  renderOut: z.string().trim().min(1).optional(),
  theme: z.enum(["dark", "light"]).optional(),
  width: z.number().int().min(256).max(4096).optional(),
  height: z.number().int().min(256).max(4096).optional(),
  issues: z.array(AuditIssueInputZod).max(500).optional(),
  clearIssues: z.boolean().optional(),
});

type AuditInput = z.infer<typeof AuditInputZod>;

interface CadAuditOutput {
  revised_file: string;
  base_file: string | null;
  used_original_backup: boolean;
  diff: CliDiffResult | null;
  overlay_asset: AssetTokenDescriptor | null;
  image_attachment: DshImageAttachmentRef | null;
  audit_issues: LedgerAuditIssue[];
  open_issue_count: number;
  index_path: string | null;
}

const AUDIT_OUTPUT_SCHEMA = objSchema(
  [
    "revised_file",
    "base_file",
    "used_original_backup",
    "diff",
    "overlay_asset",
    "image_attachment",
    "audit_issues",
    "open_issue_count",
    "index_path",
  ],
  {
    revised_file: STR_S,
    base_file: nullableSchema(STR_S),
    used_original_backup: BOOL_S,
    diff: nullableSchema(
      objSchema(
        [
          "ok",
          "schema_version",
          "elapsed_ms",
          "base_file",
          "revised_file",
          "tolerance",
          "common_segments",
          "removed_segments",
          "added_segments",
          "diff_bounds",
          "aligned_sheets",
          "hotspots",
          "render_path",
          "diagnostics",
        ],
        {
          ok: BOOL_S,
          schema_version: INT_S,
          elapsed_ms: NUM_S,
          id: { oneOf: [INT_S, STR_S] },
          doc_rev: INT_S,
          binary_length: INT_S,
          adapter_kind: STR_S,
          base_file: STR_S,
          revised_file: STR_S,
          tolerance: NUM_S,
          common_segments: INT_S,
          removed_segments: INT_S,
          added_segments: INT_S,
          diff_bounds: nullableSchema(BOUNDS_OUTPUT_SCHEMA),
          aligned_sheets: arrSchema(
            objSchema(["title", "dx", "dy"], {
              title: STR_S,
              dx: NUM_S,
              dy: NUM_S,
            }),
          ),
          hotspots: arrSchema(
            objSchema(["index", "bounds", "changed_segments"], {
              index: INT_S,
              bounds: BOUNDS_OUTPUT_SCHEMA,
              changed_segments: INT_S,
            }),
          ),
          render_path: nullableSchema(STR_S),
          diagnostics: DIAGNOSTICS_OUTPUT_SCHEMA,
        },
      ),
    ),
    overlay_asset: nullableSchema(ASSET_TOKEN_SCHEMA),
    image_attachment: nullableSchema(IMAGE_ATTACHMENT_SCHEMA),
    audit_issues: arrSchema(
      objSchema(["id", "severity", "kind", "summary", "handles", "status"], {
        id: STR_S,
        severity: { type: "string", enum: ["error", "warning", "info"] },
        kind: STR_S,
        summary: STR_S,
        bbox: nullableSchema(arrSchema(NUM_S)),
        handles: arrSchema(STR_S),
        status: { type: "string", enum: ["open", "confirmed", "dismissed"] },
      }),
    ),
    open_issue_count: INT_S,
    index_path: nullableSchema(STR_S),
  },
);

export function createCadAuditTool(deps: CadToolDeps): DshToolDefinition {
  return enforceLosslessToolBoundary<AuditInput, CadAuditOutput>({
    name: "cad_audit",
    description:
      "Run precision geometric & sheet-aligned CAD revision diff (`baseFile` vs `revisedFile`; omit `baseFile` to auto-diff against `.dsh-cad/backups/` first-touch original backup when present) and/or record persistent drawing audit issues into `.dsh-cad/ledgers/` and `.dsh-cad/INDEX.md`.",
    parameters: objSchema([], {
      file: FILE_PARAM_SCHEMA,
      revisedFile: {
        type: "string",
        description: "Revised/target drawing path (alias of `file`).",
      },
      baseFile: {
        type: "string",
        description:
          "Baseline drawing path for diff. Omit to auto-use `.dsh-cad/backups/` original backup.",
      },
      layout: LAYOUT_PARAM_SCHEMA,
      tolerance: NUM_S,
      alignSheets: BOOL_S,
      focusDiff: BOOL_S,
      renderOverlay: BOOL_S,
      renderOut: STR_S,
      theme: { type: "string", enum: ["dark", "light"] },
      width: INT_S,
      height: INT_S,
      issues: arrSchema(
        objSchema(["severity", "kind", "summary"], {
          id: STR_S,
          severity: { type: "string", enum: ["error", "warning", "info"] },
          kind: STR_S,
          summary: STR_S,
          bbox: BBOX_PARAM_SCHEMA,
          handles: arrSchema(STR_S),
          status: { type: "string", enum: ["open", "confirmed", "dismissed"] },
        }),
      ),
      clearIssues: BOOL_S,
    }),
    output: {
      schema: AUDIT_OUTPUT_SCHEMA,
      render: (_args, out) => {
        const lines = [`CAD Audit: ${out.revised_file}`];
        if (out.diff) {
          const d = out.diff;
          lines.push(
            `Geometric diff vs ${out.base_file}${out.used_original_backup ? " (first-touch backup)" : ""}: +${d.added_segments} added | -${d.removed_segments} removed | ${d.common_segments} common segments | ${d.hotspots.length} hotspot(s)`,
          );
          if (d.diff_bounds)
            lines.push(`Diff bounds: ${formatBoundsText(d.diff_bounds)}`);
          if (d.aligned_sheets.length > 0) {
            const shifts = d.aligned_sheets
              .slice(0, 8)
              .map((s) => `${s.title} (dx=${fmtN(s.dx)}, dy=${fmtN(s.dy)})`);
            lines.push(`Sheet shifts: ${shifts.join("; ")}`);
          }
          for (const h of d.hotspots.slice(0, 10)) {
            lines.push(
              `  hotspot #${h.index}: ${h.changed_segments} changed segments @ ${formatBoundsText(h.bounds)}`,
            );
          }
          if (d.render_path) lines.push(`Diff overlay PNG: ${d.render_path}`);
          const warn = formatDiagnosticsLine(d.diagnostics);
          if (warn) lines.push(warn);
        }
        if (out.audit_issues.length > 0) {
          lines.push(
            `Audit ledger issues (${out.open_issue_count} open / ${out.audit_issues.length} total):`,
          );
          for (const iss of out.audit_issues.slice(0, 15)) {
            lines.push(
              `  [${iss.severity.toUpperCase()}][${iss.status}] ${iss.id} (${iss.kind}): ${iss.summary}`,
            );
          }
        }
        const blocks: ContentBlock[] = [
          { type: "text", text: lines.join("\n") },
        ];
        if (out.image_attachment)
          blocks.push({ type: "image", attachment: out.image_attachment });
        return blocks;
      },
      presentationMeta: (_args, out): Record<string, unknown> => {
        const d = out.diff;
        const warning = d ? toPresentationWarning(d.diagnostics) : undefined;
        const previewArtifact: PreviewArtifact | undefined =
          d && d.render_path
            ? {
                kind: "diff",
                title: `Diff · ${path.basename(out.revised_file)}`,
                filePath: d.render_path,
                sourceDrawing: out.revised_file,
                ...(out.overlay_asset
                  ? {
                      assetToken: out.overlay_asset.token,
                      assetRoute: out.overlay_asset.route,
                    }
                  : {}),
                viewportBounds: d.diff_bounds,
                hotspotsCount: d.hotspots.length,
                addedSegments: d.added_segments,
                removedSegments: d.removed_segments,
                elapsedMs: d.elapsed_ms,
                ...(warning ? { warning } : {}),
                deepLinkUri: buildSafeDeepLink({ path: out.revised_file }),
                updatedAt: new Date().toISOString(),
              }
            : undefined;
        const meta: ToolPresentationMeta = {
          tool: "cad_audit",
          title: `Audit · ${path.basename(out.revised_file)}`,
          kpiLine: d
            ? `+${d.added_segments} / -${d.removed_segments} segs · ${d.hotspots.length} hotspots · ${out.open_issue_count} open issues`
            : `${out.open_issue_count} open audit issue(s) (${out.audit_issues.length} total)`,
          ...(d ? { elapsedMs: d.elapsed_ms } : {}),
          ...(warning ? { warning } : {}),
          details: [
            { label: "Revised", value: out.revised_file },
            ...(out.base_file ? [{ label: "Base", value: out.base_file }] : []),
            { label: "Open issues", value: String(out.open_issue_count) },
          ],
          ...(previewArtifact ? { previewArtifact } : {}),
          sourcePath: out.revised_file,
          deepLinkUri: buildSafeDeepLink({ path: out.revised_file }),
        };
        return toMetaRecord(meta);
      },
    },
    isConcurrencySafe: (raw) => {
      const parsed = AuditInputZod.safeParse(raw ?? {});
      if (!parsed.success) return false;
      const d = parsed.data;
      return (
        !d.renderOverlay && !d.renderOut && !d.issues?.length && !d.clearIssues
      );
    },
    execute: async (rawInput, exec) => {
      const input = parseToolInput(AuditInputZod, rawInput);
      const {
        filePath: revisedPath,
        sessionCwd,
        sessionId,
      } = await resolveToolDrawing(input.revisedFile ?? input.file, exec, deps);

      let basePath: string | null = null;
      let usedBackup = false;
      if (input.baseFile) {
        basePath = resolveSafeDrawingPath(
          resolvePathWithCwd(input.baseFile, sessionCwd),
        );
      } else {
        const backup = deps.workspaceStore.findOriginalBackup(
          revisedPath,
          sessionCwd,
        );
        if (backup) {
          basePath = backup.backupAbsPath;
          usedBackup = true;
        }
      }

      if (!basePath && !input.issues?.length && !input.clearIssues) {
        throw new MiaotuPluginError(
          "INVALID_ARGS",
          "Provide `baseFile` to run a geometric drawing diff, or `issues` / `clearIssues` to update the drawing audit ledger (no `.dsh-cad/backups/` baseline exists yet for this drawing).",
        );
      }

      let diffResult: CliDiffResult | null = null;
      let overlayAsset: AssetTokenDescriptor | null = null;
      let imageAttachment: DshImageAttachmentRef | null = null;

      if (basePath) {
        const wantOverlay = Boolean(input.renderOverlay || input.renderOut);
        const explicitOut = input.renderOut
          ? assertSafeDeliverableOutPath(
              resolvePathWithCwd(input.renderOut, sessionCwd),
              revisedPath,
            )
          : undefined;
        const diffCall = await deps.kernel.diff(basePath, revisedPath, {
          layout: input.layout,
          tolerance: input.tolerance,
          alignSheets: input.alignSheets,
          focusDiff: input.focusDiff,
          renderOut: explicitOut,
          theme: input.theme ?? deps.getSettings().defaultRenderTheme,
          width: input.width,
          height: input.height,
          binaryPng: wantOverlay && !explicitOut,
          cwd: sessionCwd,
          signal: exec?.signal,
        });
        let renderPath = diffCall.data.render_path;
        if (wantOverlay && diffCall.png && !explicitOut) {
          const stored = await deps.workspaceStore.storeRenderPng({
            sourceDrawingPath: revisedPath,
            sessionCwd,
            prefix: `diff-${path.parse(revisedPath).name}`,
            pngBytes: diffCall.png,
          });
          renderPath = stored.outPath;
        }
        diffResult = {
          ...diffCall.data,
          base_file: basePath,
          revised_file: revisedPath,
          render_path: renderPath,
        };
        if (renderPath) {
          overlayAsset = deps.assets.registerFileAsset({
            filePath: renderPath,
            mediaType: "image/png",
            width: input.width,
            height: input.height,
          });
          imageAttachment = await trySavePngAttachment({
            ctx: deps.ctx,
            exec,
            pngBytes: diffCall.png,
            filePath: renderPath,
          });
        }
      }

      let auditIssues: LedgerAuditIssue[];
      let indexPath: string | null = null;
      if (input.issues?.length || input.clearIssues) {
        const updated = await deps.workspaceStore.updateLedger(
          revisedPath,
          sessionCwd,
          "Agent (cad_audit)",
          (cur) => {
            const baseList = input.clearIssues ? [] : [...cur.auditIssues];
            const byId = new Map<string, LedgerAuditIssue>(
              baseList.map((i) => [i.id, i]),
            );
            for (const [idx, iss] of (input.issues ?? []).entries()) {
              const id = iss.id ?? `AUD-${baseList.length + idx + 1}`;
              byId.set(id, {
                id,
                severity: iss.severity,
                kind: iss.kind,
                summary: iss.summary,
                ...(iss.bbox ? { bbox: iss.bbox } : {}),
                handles: iss.handles ?? [],
                status: iss.status ?? "open",
              });
            }
            return { ...cur, auditIssues: [...byId.values()] };
          },
        );
        auditIssues = updated.ledger.auditIssues;
        indexPath = updated.location.indexPath;
        deps.coordinator.notifyLedgerUpdated({
          drawingPath: revisedPath,
          sessionId,
        });
      } else {
        auditIssues = deps.workspaceStore.peekLedger(
          revisedPath,
          sessionCwd,
        ).auditIssues;
      }

      return {
        revised_file: revisedPath,
        base_file: basePath,
        used_original_backup: usedBackup,
        diff: diffResult,
        overlay_asset: overlayAsset,
        image_attachment: imageAttachment,
        audit_issues: auditIssues,
        open_issue_count: auditIssues.filter((i) => i.status === "open").length,
        index_path: indexPath,
      };
    },
  });
}
