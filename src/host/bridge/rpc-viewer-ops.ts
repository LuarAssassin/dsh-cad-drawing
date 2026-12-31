import type { z } from "zod";
import type {
  ExportFromViewerInput,
  LedgerMeasurement,
  MutateLedgerInput,
  MutateLedgerResult,
  ViewerExportResult,
  ViewerQueryInput,
  ViewerQueryResult,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import type { PluginSettingsStore } from "../bootstrap/settings.ts";
import type { CadDocumentKernel } from "../kernel/document-kernel.ts";
import type { DshCadWorkspaceStore } from "../workspace/dsh-cad-store.ts";
import type { BinaryAssetService } from "./binary-routes.ts";
import type { CadSessionCoordinator } from "./session-coordinator.ts";
import * as path from "node:path";
import {
  ledgerAnnotationsToViewerMarkups,
  MiaotuPluginError,
  viewerMarkupToLedgerAnnotation,
} from "../../shared/types.ts";
import {
  ExportFromViewerInputSchema,
  MutateLedgerInputSchema,
  ViewerQueryInputSchema,
} from "../../typert/schemas.ts";
import { writeMeasurementTable } from "../exporters/table-writer.ts";
import { resolveSafeDrawingPath } from "../kernel/document-kernel.ts";
import { resolveDesktopTargetPath } from "./session-cwd.ts";

export function parseRpc<T>(schema: z.ZodType<T>, raw: unknown): T {
  const res = schema.safeParse(raw);
  if (res.success) return res.data;
  const issue = res.error.issues[0];
  const loc = issue?.path.length ? `${issue.path.join(".")}: ` : "";
  throw new MiaotuPluginError(
    "INVALID_ARGS",
    `Invalid RPC payload: ${loc}${issue?.message ?? "validation failed"}`,
  );
}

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

export interface ViewerOpsContext {
  kernel: CadDocumentKernel;
  assets: BinaryAssetService;
  settingsStore: PluginSettingsStore;
  workspaceStore: DshCadWorkspaceStore;
  coordinator: CadSessionCoordinator;
  rasterJobs: Map<string, AbortController>;
  resolveCwdForSession: (sessionId?: string) => Promise<string | undefined>;
}

export async function executeViewerQuery(
  ctx: ViewerOpsContext,
  rawInput: ViewerQueryInput,
): Promise<ViewerQueryResult> {
  const input = parseRpc(ViewerQueryInputSchema, rawInput);
  switch (input.kind) {
    case "search": {
      const res = await ctx.kernel.search(input.path, {
        layout: input.layout,
        query: input.query,
        regex: input.regex,
        sheet: input.sheet,
        offset: input.offset,
        limit: input.limit,
        priority: "foreground",
      });
      return {
        kind: "search",
        query: res.query,
        totalMatches: res.total_matches,
        elapsedMs: res.elapsed_ms,
        matches: res.matches.map((m) => ({
          handle: m.handle,
          text: m.text,
          layer: m.layer,
          bounds: m.bounds,
          sheetIndex: m.sheet_index,
        })),
      };
    }
    case "snap": {
      const res = await ctx.kernel.snap(input.path, {
        layout: input.layout,
        x: input.x,
        y: input.y,
        tolerance: input.tolerance,
        modeMask: input.modeMask,
        hideLayers: input.hideLayers,
      });
      return { kind: "snap", hit: res.hit, elapsedMs: res.elapsedMs };
    }
    case "pick": {
      const hiddenSet = new Set(
        (input.hideLayers ?? []).map((l) => l.toLowerCase()),
      );
      const res = await ctx.kernel.query(input.path, {
        layout: input.layout,
        bbox: input.bbox,
        limit: input.limit ?? 50,
        priority: "realtime",
      });
      const visibleEntities = res.entities
        .filter((e) => !hiddenSet.has(e.layer.toLowerCase()))
        .map((e) => ({
          handle: e.handle,
          kind: e.kind,
          layer: e.layer,
          bounds: e.bounds,
          width: e.width,
          height: e.height,
          length: e.length,
          closedArea: e.closed_area,
          nearbyTexts: e.nearby_texts,
        }));
      return {
        kind: "pick",
        entities: visibleEntities,
        totalMatched: visibleEntities.length,
        aggregateBounds: res.aggregate_bounds,
        elapsedMs: res.elapsed_ms,
      };
    }
    case "vectorTiles": {
      const bytes = await ctx.assets.readVectorTilesBinary(
        input.token,
        input.ids,
      );
      return { kind: "vectorTiles", data: bytes.toString("base64") };
    }
    case "closeVector": {
      return {
        kind: "closeVector",
        closed: ctx.assets.closeVector(input.token),
      };
    }
    case "rasterViewport": {
      const key = input.requestKey ?? input.path;
      ctx.rasterJobs.get(key)?.abort();
      const controller = new AbortController();
      ctx.rasterJobs.set(key, controller);
      try {
        const rendered = await ctx.kernel.render(input.path, {
          layout: input.layout,
          theme: input.theme ?? ctx.settingsStore.get().defaultRenderTheme,
          sheet: input.sheet,
          bbox: input.bbox,
          width: input.width ?? 1920,
          height: input.height ?? 1200,
          hideLayers: input.hideLayers,
          dimLayers: input.dimLayers,
          handle: input.highlightHandle,
          binaryPng: true,
          priority: "foreground",
          signal: controller.signal,
        });
        if (!rendered.png) {
          throw new MiaotuPluginError(
            "CLI_ERROR",
            "Raster viewport render returned no PNG bytes.",
          );
        }
        const asset = ctx.assets.registerMemoryAsset({
          bytes: rendered.png,
          mediaType: "image/png",
          fileName: `${path.basename(input.path)}-view.png`,
          width: rendered.data.width,
          height: rendered.data.height,
        });
        return {
          kind: "rasterViewport",
          asset,
          width: rendered.data.width,
          height: rendered.data.height,
          viewportBounds: rendered.data.viewport_bounds,
          elapsedMs: rendered.data.elapsed_ms,
        };
      } finally {
        if (ctx.rasterJobs.get(key) === controller) ctx.rasterJobs.delete(key);
      }
    }
    case "readAsset": {
      const { bytes, mediaType, fileName } = ctx.assets.readAssetBytes(
        input.token,
      );
      return {
        kind: "readAsset",
        mediaType,
        fileName,
        dataBase64: bytes.toString("base64"),
      };
    }
  }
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
            const matched = existingPool.splice(matchIdx, 1)[0]!;
            return matched;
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

  const bridgeRevision = ctx.coordinator.notifyLedgerUpdated({
    drawingPath: filePath,
    sessionId: input.sessionId,
    marks: ledgerAnnotationsToViewerMarkups(ledger.annotations),
    measurements: ledgerMeasurementsToSynced(ledger.measurements),
  });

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
  const { outPath } = ctx.workspaceStore.allocateDefaultExportPath(
    anchor,
    sessionCwd,
    `${stem}-measurements.${input.format}`,
  );
  const res = writeMeasurementTable({
    outPath,
    format: input.format,
    records: input.records,
  });
  await ctx.workspaceStore.recordExportDeliverable({
    sourceDrawingPath: input.path ? anchor : "",
    outPath: res.out_path,
    kindLabel: input.format === "xlsx" ? "Excel 测量表" : "CSV 测量表",
    metrics: `${res.record_count} 条测量记录`,
    sessionCwd,
  });
  const mediaType =
    input.format === "csv"
      ? "text/csv; charset=utf-8"
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const asset = ctx.assets.registerFileAsset({
    filePath: res.out_path,
    mediaType,
    bytes: res.bytes,
  });
  return {
    kind: "table",
    outPath: res.out_path,
    bytes: res.bytes,
    elapsedMs: res.elapsed_ms,
    format: input.format,
    recordCount: res.record_count,
    totals: res.totals,
    asset,
  };
}
