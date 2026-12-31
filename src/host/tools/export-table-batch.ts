import type {
  CliBatchResult,
  CliExportTableResult,
  CliTableTotalValue,
} from "../../shared/cli-types.ts";
import type {
  AssetTokenDescriptor,
  DshToolExecuteContext,
} from "../../shared/types.ts";
import type { TableSheetSpec } from "../exporters/table-writer.ts";
import type { CadToolDeps } from "./shared.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { MiaotuPluginError, readCtxService } from "../../shared/types.ts";
import {
  extractExecSessionId,
  resolvePathWithCwd,
} from "../bridge/session-cwd.ts";
import { tryPresentDeliverable } from "../exporters/host-integrations.ts";
import {
  isCanonicalMeasurementRecords,
  writeMeasurementTable,
  writeRelationalTable,
} from "../exporters/table-writer.ts";
import { assertSafeDeliverableOutPath } from "../workspace/dsh-cad-store.ts";
import { resolveToolDrawing } from "./shared.ts";

export interface TableAndBatchArgs {
  file?: string;
  layout?: string;
  out?: string;
  mode?: "all" | "sheets" | "view";
  color?: "paper" | "mono" | "color";
  format?: "xlsx" | "csv";
  records?: Array<Record<string, unknown>>;
  sheets?: Array<{
    name?: string;
    columns?: string[];
    records: Array<Record<string, unknown>>;
  }>;
  columns?: string[];
  inputJson?: string;
  fromLedger?: "measurements" | "annotations" | "issues" | "all";
  targets?: string[];
  batchAction?: "inspect" | "search" | "sheets" | "export-pdf";
  query?: string;
  regex?: boolean;
  outDir?: string;
  maxFiles?: number;
  runInBackground?: boolean;
}

function loadTableSpecs(
  input: TableAndBatchArgs,
  sessionCwd: string | undefined,
  deps: CadToolDeps,
  drawingPath: string | null,
): { format: "xlsx" | "csv"; sheets: TableSheetSpec[] } {
  const inferredExt =
    input.out?.toLowerCase().endsWith(".csv") === true ? "csv" : "xlsx";
  const format = input.format ?? inferredExt;
  if (input.sheets?.length) return { format, sheets: input.sheets };

  if (input.inputJson) {
    const raw = input.inputJson.trim();
    const jsonText =
      raw.startsWith("[") || raw.startsWith("{")
        ? raw
        : (() => {
            const p = resolvePathWithCwd(raw, sessionCwd);
            if (!fs.existsSync(p)) {
              throw new MiaotuPluginError(
                "FILE_NOT_FOUND",
                `Table JSON file not found: ${p}`,
              );
            }
            return fs.readFileSync(p, "utf8");
          })();
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      throw new MiaotuPluginError(
        "INVALID_ARGS",
        `Invalid inputJson: malformed JSON (${err instanceof Error ? err.message : String(err)})`,
      );
    }
    if (Array.isArray(parsed)) {
      return {
        format,
        sheets: [
          {
            name: "Schedule",
            columns: input.columns,
            records: parsed as Array<Record<string, unknown>>,
          },
        ],
      };
    }
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "sheets" in parsed &&
      Array.isArray((parsed as { sheets: unknown }).sheets)
    ) {
      return {
        format,
        sheets: (parsed as { sheets: TableSheetSpec[] }).sheets,
      };
    }
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "records" in parsed &&
      Array.isArray((parsed as { records: unknown }).records)
    ) {
      const obj = parsed as {
        name?: string;
        columns?: string[];
        records: Array<Record<string, unknown>>;
      };
      return {
        format,
        sheets: [
          {
            name: obj.name ?? "Schedule",
            columns: input.columns ?? obj.columns,
            records: obj.records,
          },
        ],
      };
    }
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "Invalid inputJson: expected an array of records, { records: [...] }, or { sheets: [...] }.",
    );
  }

  if (input.records?.length) {
    return {
      format,
      sheets: [
        { name: "Schedule", columns: input.columns, records: input.records },
      ],
    };
  }

  if (input.fromLedger && drawingPath) {
    const ledger = deps.workspaceStore.peekLedger(drawingPath, sessionCwd);
    const sheets: TableSheetSpec[] = [];
    if (
      (input.fromLedger === "measurements" || input.fromLedger === "all") &&
      ledger.measurements.length > 0
    ) {
      sheets.push({
        name: "Measurements",
        records: ledger.measurements.map((m) => ({
          id: m.id,
          category: m.category,
          kind: m.kind,
          value: m.value,
          segments: m.segments.join(", "),
        })),
      });
    }
    if (
      (input.fromLedger === "annotations" || input.fromLedger === "all") &&
      ledger.annotations.length > 0
    ) {
      sheets.push({
        name: "Annotations",
        records: ledger.annotations.map((a) => ({
          id: a.id,
          layer: a.layer,
          kind: a.kind,
          author: a.author,
          label: a.label ?? "",
          created_at: a.createdAt,
        })),
      });
    }
    if (
      (input.fromLedger === "issues" || input.fromLedger === "all") &&
      ledger.auditIssues.length > 0
    ) {
      sheets.push({
        name: "AuditIssues",
        records: ledger.auditIssues.map((i) => ({
          id: i.id,
          severity: i.severity,
          status: i.status,
          kind: i.kind,
          summary: i.summary,
          handles: i.handles.join(", "),
        })),
      });
    }
    return { format, sheets };
  }

  return { format, sheets: [] };
}

export async function executeTableExport(
  input: TableAndBatchArgs,
  sessionCwd: string | undefined,
  exec: DshToolExecuteContext | undefined,
  deps: CadToolDeps,
): Promise<
  {
    kind: "table";
    source_file: string | null;
    asset: AssetTokenDescriptor;
    presented: boolean;
  } & CliExportTableResult<CliTableTotalValue>
> {
  let drawingPath: string | null = null;
  if (input.file || input.fromLedger) {
    drawingPath = (await resolveToolDrawing(input.file, exec, deps)).filePath;
  }
  const { format, sheets } = loadTableSpecs(
    input,
    sessionCwd,
    deps,
    drawingPath,
  );
  const anchor = drawingPath ?? sessionCwd ?? deps.workspaceStore.dshHome;
  const outPath = input.out
    ? assertSafeDeliverableOutPath(
        resolvePathWithCwd(input.out, sessionCwd),
        drawingPath,
      )
    : deps.workspaceStore.allocateDefaultExportPath(
        anchor,
        sessionCwd,
        `${drawingPath ? path.parse(drawingPath).name : "schedule"}-table.${format}`,
      ).outPath;
  const singleRows = sheets.length === 1 ? sheets[0]!.records : null;
  const res: CliExportTableResult<CliTableTotalValue> =
    singleRows && isCanonicalMeasurementRecords(singleRows)
      ? writeMeasurementTable({
          outPath,
          format,
          records: singleRows,
        })
      : writeRelationalTable({ outPath, format, sheets });
  await deps.workspaceStore.recordExportDeliverable({
    sourceDrawingPath: drawingPath ?? "",
    outPath: res.out_path,
    kindLabel: format === "xlsx" ? "Excel 工程表" : "CSV 工程表",
    metrics: `${res.record_count} 行`,
    sessionCwd,
  });
  const asset = deps.assets.registerFileAsset({
    filePath: res.out_path,
    mediaType:
      format === "csv"
        ? "text/csv; charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    bytes: res.bytes,
  });
  const presented = tryPresentDeliverable({
    ctx: deps.ctx,
    exec,
    filePath: res.out_path,
    description: `CAD ${format.toUpperCase()} schedule (${res.record_count} rows)`,
  });
  return {
    kind: "table",
    source_file: drawingPath,
    asset,
    presented,
    ...res,
  };
}

export async function executeBatchExport(
  input: TableAndBatchArgs,
  sessionCwd: string | undefined,
  exec: DshToolExecuteContext | undefined,
  deps: CadToolDeps,
): Promise<{ kind: "batch"; job_id: string | null } & CliBatchResult> {
  if (!input.targets?.length) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "Invalid tool arguments: targets: `targets` array is required when kind='batch'.",
    );
  }
  const action = input.batchAction ?? "inspect";
  if (action === "search" && !input.query) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "Invalid tool arguments: query: `query` is required when batchAction='search'.",
    );
  }
  const resolvedTargets = input.targets.map((t) =>
    resolvePathWithCwd(t, sessionCwd),
  );
  const outDir = input.outDir
    ? resolvePathWithCwd(input.outDir, sessionCwd)
    : undefined;
  if (input.runInBackground) {
    const jobs = readCtxService(deps.ctx, "jobs");
    if (typeof jobs?.start === "function") {
      const startMs = performance.now();
      const owner = extractExecSessionId(exec);
      const started = jobs.start({
        kind: "cad-batch",
        label: `CAD batch ${action} (${resolvedTargets.length} target(s))`,
        ...(owner ? { owner } : {}),
        run: (handle) => {
          const ctrl = new AbortController();
          let cancelReason: string | undefined;
          const done = deps.kernel
            .batch(resolvedTargets, {
              action,
              query: input.query,
              regex: input.regex,
              outDir,
              mode: input.mode === "sheets" ? "sheets" : undefined,
              color:
                action === "export-pdf"
                  ? (input.color ?? deps.getSettings().defaultPdfColor)
                  : input.color,
              maxFiles: input.maxFiles,
              layout: input.layout,
              cwd: sessionCwd,
              signal: handle.signal ?? ctrl.signal,
            })
            .then(
              (res) => {
                const summary = `Completed ${res.succeeded}/${res.total_files} files (${res.failed} failed).`;
                handle.append?.(`${summary}\n`);
                return {
                  status: "completed" as const,
                  detail: summary,
                  result: JSON.stringify(res),
                };
              },
              (err: unknown) => {
                if (ctrl.signal.aborted || handle.signal?.aborted) {
                  return {
                    status: "killed" as const,
                    ...(cancelReason ? { detail: cancelReason } : {}),
                  };
                }
                const detail = err instanceof Error ? err.message : String(err);
                handle.append?.(`Batch failed: ${detail}\n`);
                return { status: "failed" as const, detail };
              },
            );
          return {
            cancel: (reason?: string) => {
              cancelReason = reason;
              ctrl.abort(reason);
            },
            done,
          };
        },
      });
      const jobId =
        typeof started === "string"
          ? started
          : typeof started?.id === "string"
            ? started.id
            : null;
      return {
        kind: "batch",
        job_id: jobId,
        ok: true,
        schema_version: 1,
        elapsed_ms: Number((performance.now() - startMs).toFixed(2)),
        action,
        total_files: resolvedTargets.length,
        succeeded: 0,
        failed: 0,
        items: [],
        errors: [],
      };
    }
  }
  const res = await deps.kernel.batch(resolvedTargets, {
    action,
    query: input.query,
    regex: input.regex,
    outDir,
    mode: input.mode === "sheets" ? "sheets" : undefined,
    color:
      action === "export-pdf"
        ? (input.color ?? deps.getSettings().defaultPdfColor)
        : input.color,
    maxFiles: input.maxFiles,
    layout: input.layout,
    cwd: sessionCwd,
    signal: exec?.signal,
  });
  return { kind: "batch", job_id: null, ...res };
}
