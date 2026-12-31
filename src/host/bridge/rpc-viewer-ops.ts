import type { z } from "zod";
import type { Bounds } from "../../shared/cli-types.ts";
import type {
  ViewerQueryInput,
  ViewerQueryResult,
} from "../../shared/types.ts";
import type { PluginSettingsStore } from "../bootstrap/settings.ts";
import type { CadDocumentKernel } from "../kernel/document-kernel.ts";
import type { DshCadWorkspaceStore } from "../workspace/dsh-cad-store.ts";
import type { BinaryAssetService } from "./binary-routes.ts";
import type { CadSessionCoordinator } from "./session-coordinator.ts";
import * as path from "node:path";
import { MiaotuPluginError } from "../../shared/types.ts";
import { ViewerQueryInputSchema } from "../../typert/schemas.ts";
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

export interface ViewerOpsContext {
  kernel: CadDocumentKernel;
  assets: BinaryAssetService;
  settingsStore: PluginSettingsStore;
  workspaceStore: DshCadWorkspaceStore;
  coordinator: CadSessionCoordinator;
  rasterJobs: Map<string, AbortController>;
  resolveCwdForSession: (sessionId?: string) => Promise<string | undefined>;
}

function mergeEntityBounds(
  items: ReadonlyArray<{ bounds: Bounds }>,
): Bounds | null {
  if (items.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of items) {
    if (item.bounds.min_x < minX) minX = item.bounds.min_x;
    if (item.bounds.min_y < minY) minY = item.bounds.min_y;
    if (item.bounds.max_x > maxX) maxX = item.bounds.max_x;
    if (item.bounds.max_y > maxY) maxY = item.bounds.max_y;
  }
  return { min_x: minX, min_y: minY, max_x: maxX, max_y: maxY };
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
        handles: input.handles,
        limit: input.limit ?? (input.handles?.length ? 200 : 50),
        priority: "realtime",
      });
      const box = input.bbox;
      const isWindow = input.mode === "window" && box !== undefined;
      const visibleEntities = res.entities
        .filter((e) => {
          if (hiddenSet.has(e.layer.toLowerCase())) return false;
          if (!isWindow || !box) return true;
          return (
            e.bounds.min_x >= box[0] &&
            e.bounds.min_y >= box[1] &&
            e.bounds.max_x <= box[2] &&
            e.bounds.max_y <= box[3]
          );
        })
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
        aggregateBounds: isWindow
          ? mergeEntityBounds(visibleEntities)
          : (res.aggregate_bounds ?? mergeEntityBounds(visibleEntities)),
        elapsedMs: res.elapsed_ms,
      };
    }
    case "listWorkspaceDrawings": {
      const sessionCwd = await ctx.resolveCwdForSession(input.sessionId);
      const scanned = ctx.workspaceStore.listWorkspaceDrawings({
        sessionCwd,
        query: input.query,
        limit: input.limit,
      });
      return {
        kind: "listWorkspaceDrawings",
        workspaceRoot: scanned.workspaceRoot,
        drawings: scanned.drawings,
      };
    }
    case "diffBackup": {
      const sessionCwd = await ctx.resolveCwdForSession(input.sessionId);
      const revisedPath = resolveSafeDrawingPath(
        resolveDesktopTargetPath(input.path, sessionCwd),
      );
      let basePath: string | null = null;
      if (input.basePath) {
        basePath = resolveSafeDrawingPath(
          resolveDesktopTargetPath(input.basePath, sessionCwd),
        );
      } else {
        const backup = ctx.workspaceStore.findOriginalBackup(
          revisedPath,
          sessionCwd,
        );
        basePath = backup?.backupAbsPath ?? null;
      }
      if (!basePath) {
        throw new MiaotuPluginError(
          "FILE_NOT_FOUND",
          "No original backup found for this drawing.",
        );
      }
      const theme = input.theme ?? ctx.settingsStore.get().defaultRenderTheme;
      const diffCall = await ctx.kernel.diff(basePath, revisedPath, {
        layout: input.layout,
        alignSheets: true,
        theme,
        width: 1920,
        height: 1200,
        binaryPng: true,
        cwd: sessionCwd,
      });
      const diffAsset = diffCall.png
        ? ctx.assets.registerMemoryAsset({
            bytes: diffCall.png,
            mediaType: "image/png",
            fileName: `${path.basename(revisedPath)}-diff.png`,
            width: 1920,
            height: 1200,
          })
        : null;
      return {
        kind: "diffBackup",
        basePath,
        revisedPath,
        addedSegments: diffCall.data.added_segments,
        removedSegments: diffCall.data.removed_segments,
        hotspots: diffCall.data.hotspots.map((h) => h.bounds),
        diffAsset,
        viewportBounds: diffCall.data.diff_bounds,
      };
    }
    case "restoreBackup": {
      const sessionCwd = await ctx.resolveCwdForSession(input.sessionId);
      const drawingPath = resolveSafeDrawingPath(
        resolveDesktopTargetPath(input.path, sessionCwd),
      );
      const restored = await ctx.workspaceStore.restoreOriginalBackup(
        drawingPath,
        sessionCwd,
      );
      return {
        kind: "restoreBackup",
        restored,
        drawingPath,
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
