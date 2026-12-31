import type {
  ExportFromViewerInput,
  LedgerMeasurement,
  MeasurementTotals,
  MutateLedgerInput,
  MutateLedgerResult,
  ViewerExportResult,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import type { TableSheetSpec } from "../exporters/table-writer.ts";
import type { ViewerOpsContext } from "./rpc-viewer-ops.ts";
import * as path from "node:path";
import {
  ledgerAnnotationsToViewerMarkups,
  viewerMarkupToLedgerAnnotation,
} from "../../shared/types.ts";
import { measurementTotals } from "../../shared/viewer-tools.ts";
import {
  ExportFromViewerInputSchema,
  MutateLedgerInputSchema,
} from "../../typert/schemas.ts";
import {
  writeMeasurementTable,
  writeRelationalTable,
} from "../exporters/table-writer.ts";
import { resolveSafeDrawingPath } from "../kernel/document-kernel.ts";
import { parseRpc } from "./rpc-viewer-ops.ts";
import { resolveDesktopTargetPath } from "./session-cwd.ts";

function ledgerMeasurementsToSynced(
  items: readonly LedgerMeasurement[],
): ViewerSyncedMeasurement[] {
  return items.map((m) => ({
    category: m.category,
    kind: m.kind,
    value: m.value,
    segments: m.segments,
    ...(m.points.length > 0 ? { points: m.points } : {}),
  }));
}

export async function executeMutateLedger(
  ctx: ViewerOpsContext,
  rawInput: MutateLedgerInput,
): Promise<MutateLedgerResult> {
  const input = parseRpc(MutateLedgerInputSchema, rawInput);
  const sessionCwd = await ctx.resolveCwdForSession(input.sessionId);
  const filePath = resolveSafeDrawingPath(
    resolveDesktopTargetPath(input.path, sessionCwd),
  );
  const author = input.author ?? "human";
  const updatedBy = author === "human" ? "Human (右侧栏画布)" : "Agent (cad_*)";

  const { ledger, location } = await ctx.workspaceStore.updateLedger(
    filePath,
    sessionCwd,
    updatedBy,
    (current) => {
      const next = { ...current };
      if (input.annotations !== undefined) {
        const nowIso = new Date().toISOString();
        const existingPool = [...current.annotations];
        const sigOf = (a: {
          kind: string;
          points: unknown;
          label?: string;
          height?: number;
        }) => JSON.stringify([a.kind, a.points, a.label ?? "", a.height ?? 0]);
        next.annotations = input.annotations.map((m, idx) => {
          const draft = viewerMarkupToLedgerAnnotation(m, {
            id: `ann-${Date.now().toString(36)}-${idx + 1}`,
            layer: input.layer ?? "审图红线",
            author,
            createdAt: nowIso,
          });
          const draftSig = sigOf(draft);
          const matchIdx = existingPool.findIndex(
            (ex) => sigOf(ex) === draftSig,
          );
          if (matchIdx >= 0) {
            return existingPool.splice(matchIdx, 1)[0]!;
          }
          return draft;
        });
      }
      if (input.measurements !== undefined) {
        const committed = input.measurements.filter((m) => !m.active);
        const hasArcOrAngle = committed.some(
          (m) => m.kind === "arc" || m.kind === "angle",
        );
        const preservedSpecial =
          !hasArcOrAngle && committed.length > 0
            ? current.measurements.filter(
                (m) => m.kind === "arc" || m.kind === "angle",
              )
            : [];
        const existingMeasPool = [...current.measurements];
        const measSig = (m: {
          category: string;
          kind: string;
          value: number;
          points: unknown;
        }) => JSON.stringify([m.category, m.kind, m.value, m.points]);
        const mapped = committed.map((m, idx) => {
          const pts = m.points ?? [];
          const sig = measSig({
            category: m.category,
            kind: m.kind,
            value: m.value,
            points: pts,
          });
          const matchIdx = existingMeasPool.findIndex(
            (ex) => measSig(ex) === sig,
          );
          const matched =
            matchIdx >= 0 ? existingMeasPool.splice(matchIdx, 1)[0] : undefined;
          return {
            id: matched?.id ?? `meas-${Date.now().toString(36)}-${idx + 1}`,
            category: m.category,
            author: matched?.author ?? author,
            kind: m.kind,
            points: pts,
            value: m.value,
            segments: m.segments,
          };
        });
        next.measurements = [...preservedSpecial, ...mapped];
      }
      if (input.layerOverrides !== undefined) {
        next.layerOverrides = input.layerOverrides;
      }
      if (input.verifyTakeoffItem) {
        const target = input.verifyTakeoffItem;
        next.takeoffItems = next.takeoffItems.map((item) =>
          item.id === target.id
            ? { ...item, verifiedByHuman: target.verified }
            : item,
        );
      }
      if (input.updateAuditIssue) {
        const target = input.updateAuditIssue;
        next.auditIssues = next.auditIssues.map((iss) =>
          iss.id === target.id ? { ...iss, status: target.status } : iss,
        );
      }
      return next;
    },
  );

  const bridgeRevision =
    author === "agent"
      ? ctx.coordinator.notifyLedgerUpdated({
          drawingPath: filePath,
          sessionId: input.sessionId,
          marks: ledgerAnnotationsToViewerMarkups(ledger.annotations),
          measurements: ledgerMeasurementsToSynced(ledger.measurements),
        })
      : (ctx.coordinator.get(input.sessionId)?.bridgeRevision ?? 0);

  return {
    ledger,
    workspaceStoreDir: location.storeDir,
    indexPath: location.indexPath,
    bridgeRevision,
  };
}

export async function executeExportFromViewer(
  ctx: ViewerOpsContext,
  rawInput: ExportFromViewerInput,
): Promise<ViewerExportResult> {
  const input = parseRpc(ExportFromViewerInputSchema, rawInput);
  const sessionCwd = await ctx.resolveCwdForSession(input.sessionId);

  if (input.kind === "pdf") {
    const filePath = resolveSafeDrawingPath(
      resolveDesktopTargetPath(input.path, sessionCwd),
    );
    const stem = path.parse(filePath).name;
    const { outPath } = ctx.workspaceStore.allocateDefaultExportPath(
      filePath,
      sessionCwd,
      `${stem}-${input.mode}.pdf`,
    );
    const color = input.color ?? ctx.settingsStore.get().defaultPdfColor;
    const res = await ctx.kernel.exportPdf(filePath, {
      layout: input.layout,
      outPath,
      mode: input.mode,
      color,
      bbox: input.bbox,
      hideLayers: input.hideLayers,
      dimLayers: input.dimLayers,
      marks: input.marks,
    });
    await ctx.workspaceStore.recordExportDeliverable({
      sourceDrawingPath: filePath,
      outPath: res.out_path,
      kindLabel: "矢量 PDF",
      metrics: `${res.pages} 页 · 0 位图${input.marks?.length ? ` · 含 ${input.marks.length} 处红线` : ""}`,
      sessionCwd,
    });
    const asset = ctx.assets.registerFileAsset({
      filePath: res.out_path,
      mediaType: "application/pdf",
      bytes: res.bytes,
    });
    return {
      kind: "pdf",
      outPath: res.out_path,
      bytes: res.bytes,
      elapsedMs: res.elapsed_ms,
      pages: res.pages,
      mode: input.mode,
      color,
      rasterImages: 0,
      asset,
    };
  }

  const anchor = input.path
    ? resolveSafeDrawingPath(resolveDesktopTargetPath(input.path, sessionCwd))
    : (sessionCwd ?? ctx.workspaceStore.dshHome);
  const stem = input.path ? path.parse(anchor).name : "measurements";
  const records = input.records ?? [];
  const takeoffItems =
    input.includeTakeoff && input.path
      ? ctx.workspaceStore.peekLedger(anchor, sessionCwd).takeoffItems
      : [];
  const { outPath } = ctx.workspaceStore.allocateDefaultExportPath(
    anchor,
    sessionCwd,
    `${stem}-${takeoffItems.length > 0 ? "takeoff" : "measurements"}.${input.format}`,
  );

  let writtenBytes = 0;
  let elapsedMs = 0;
  let recordCount = 0;
  let totals: MeasurementTotals = {};

  if (takeoffItems.length > 0) {
    const sheets: TableSheetSpec[] = [
      {
        name: "TakeoffLedger",
        records: takeoffItems.map((item, idx) => ({
          index: idx + 1,
          module: item.module,
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
          verified: item.verifiedByHuman ? "Yes" : "Pending",
          formula: item.formula,
          source_handles: item.sourceHandles.join(", "),
        })),
      },
    ];
    if (records.length > 0) {
      sheets.push({
        name: "Measurements",
        records: records.map((r, idx) => ({
          index: idx + 1,
          category: r.category,
          kind: r.kind,
          value: Number(r.value.toFixed(4)),
          segments: r.segments.map((s) => Number(s.toFixed(4))).join(", "),
        })),
      });
      totals = measurementTotals(records);
    }
    const rel = writeRelationalTable({
      outPath,
      format: input.format,
      sheets,
    });
    writtenBytes = rel.bytes;
    elapsedMs = rel.elapsed_ms;
    recordCount = rel.record_count;
  } else {
    const res = writeMeasurementTable({
      outPath,
      format: input.format,
      records,
    });
    writtenBytes = res.bytes;
    elapsedMs = res.elapsed_ms;
    recordCount = res.record_count;
    totals = res.totals;
  }

  await ctx.workspaceStore.recordExportDeliverable({
    sourceDrawingPath: input.path ? anchor : "",
    outPath,
    kindLabel: input.format === "xlsx" ? "Excel 算量测量表" : "CSV 算量测量表",
    metrics: `${recordCount} 条记录`,
    sessionCwd,
  });
  const mediaType =
    input.format === "csv"
      ? "text/csv; charset=utf-8"
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const asset = ctx.assets.registerFileAsset({
    filePath: outPath,
    mediaType,
    bytes: writtenBytes,
  });
  return {
    kind: "table",
    outPath,
    bytes: writtenBytes,
    elapsedMs,
    format: input.format,
    recordCount,
    totals,
    asset,
  };
}
