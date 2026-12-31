import type { DrawingLedger } from "../../shared/types.ts";
import type {
  WorkspaceBackupRecord,
  WorkspaceManifest,
} from "./index-markdown.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { isCadDrawingPath } from "../../shared/file-resource.ts";
import {
  createEmptyDrawingLedger,
  PLUGIN_VERSION,
} from "../../shared/types.ts";
import {
  assertSafeDeliverableOutPath,
  atomicWriteFileSync,
  isInsideDir,
  isSafeRenderRelPath,
  isWritableBaseDir,
  safeRemoveRenderCacheFile,
  sha256Hex,
  withEphemeralFilePath,
  withEphemeralJsonFile,
} from "./atomic-fs.ts";
import {
  createEmptyWorkspaceManifest,
  drawingSlugFor,
  renderWorkspaceIndexMarkdown,
  toWorkspaceDisplayPath,
} from "./index-markdown.ts";

export const RENDER_CACHE_MAX_FILES = 32;
export const RENDER_CACHE_MAX_BYTES = 64 * 1024 * 1024;

export interface ResolvedStoreLocation {
  storeDir: string;
  workspaceRoot: string;
  isExternalFallback: boolean;
  indexPath: string;
  manifestPath: string;
}

export {
  assertSafeDeliverableOutPath,
  atomicWriteFileSync,
  withEphemeralFilePath,
  withEphemeralJsonFile,
};

export class DshCadWorkspaceStore {
  readonly dshHome: string;
  private readonly pluginVersion: string;
  private readonly locks = new Map<string, Promise<void>>();

  constructor(options: { dshHome: string; pluginVersion?: string }) {
    this.dshHome = path.resolve(options.dshHome);
    this.pluginVersion = options.pluginVersion ?? PLUGIN_VERSION;
  }

  resolveLocation(
    targetFileOrDir: string,
    sessionCwd?: string,
  ): ResolvedStoreLocation {
    const absTarget = path.resolve(targetFileOrDir);
    const cleanCwd = sessionCwd?.trim()
      ? path.resolve(sessionCwd.trim())
      : null;
    if (
      cleanCwd &&
      isInsideDir(absTarget, cleanCwd) &&
      isWritableBaseDir(cleanCwd)
    ) {
      const storeDir = path.join(cleanCwd, ".dsh-cad");
      return {
        storeDir,
        workspaceRoot: cleanCwd,
        isExternalFallback: false,
        indexPath: path.join(storeDir, "INDEX.md"),
        manifestPath: path.join(storeDir, "manifest.json"),
      };
    }
    let anchorDir = absTarget;
    try {
      if (fs.existsSync(absTarget) && fs.statSync(absTarget).isDirectory()) {
        anchorDir = absTarget;
      } else {
        anchorDir = path.dirname(absTarget);
      }
    } catch {
      anchorDir = path.dirname(absTarget);
    }
    if (!cleanCwd) {
      const tmpRoot = path.resolve(os.tmpdir());
      const homeRoot = path.resolve(os.homedir());
      let cursor = anchorDir;
      for (let depth = 0; depth < 6; depth += 1) {
        if (cursor === tmpRoot || cursor === homeRoot) break;
        const candidateStore = path.join(cursor, ".dsh-cad");
        const candidateManifest = path.join(candidateStore, "manifest.json");
        if (fs.existsSync(candidateManifest) && isWritableBaseDir(cursor)) {
          return {
            storeDir: candidateStore,
            workspaceRoot: cursor,
            isExternalFallback: false,
            indexPath: path.join(candidateStore, "INDEX.md"),
            manifestPath: candidateManifest,
          };
        }
        const parent = path.dirname(cursor);
        if (parent === cursor) break;
        cursor = parent;
      }
    }
    const bucket = sha256Hex(anchorDir).slice(0, 12);
    const storeDir = path.join(this.dshHome, "workspaces", bucket, ".dsh-cad");
    return {
      storeDir,
      workspaceRoot: anchorDir,
      isExternalFallback: true,
      indexPath: path.join(storeDir, "INDEX.md"),
      manifestPath: path.join(storeDir, "manifest.json"),
    };
  }

  private async withLock<T>(
    storeDir: string,
    fn: () => Promise<T> | T,
  ): Promise<T> {
    const key = path.resolve(storeDir);
    const previous = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current);
    this.locks.set(key, chained);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === chained) {
        this.locks.delete(key);
      }
    }
  }

  private readManifestOrCreate(loc: ResolvedStoreLocation): WorkspaceManifest {
    try {
      if (fs.existsSync(loc.manifestPath)) {
        const parsed = JSON.parse(
          fs.readFileSync(loc.manifestPath, "utf8"),
        ) as Partial<WorkspaceManifest>;
        if (parsed && parsed.schemaVersion === 1) {
          return {
            schemaVersion: 1,
            workspaceRoot: loc.workspaceRoot,
            isExternalFallback: loc.isExternalFallback,
            updatedAt: parsed.updatedAt ?? new Date().toISOString(),
            backups: parsed.backups ?? {},
            ledgers: parsed.ledgers ?? {},
            derivedDrawings: parsed.derivedDrawings ?? {},
            exports: Array.isArray(parsed.exports) ? parsed.exports : [],
            renders: Array.isArray(parsed.renders)
              ? parsed.renders.filter(
                  (r) =>
                    r &&
                    typeof r === "object" &&
                    isSafeRenderRelPath(r.relPath) &&
                    typeof r.bytes === "number" &&
                    typeof r.usedAtMs === "number",
                )
              : [],
          };
        }
      }
    } catch {}
    return createEmptyWorkspaceManifest(
      loc.workspaceRoot,
      loc.isExternalFallback,
    );
  }

  private commitManifestAndIndex(
    loc: ResolvedStoreLocation,
    manifest: WorkspaceManifest,
    includeIndex = true,
  ): void {
    manifest.updatedAt = new Date().toISOString();
    atomicWriteFileSync(
      loc.manifestPath,
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    if (includeIndex || !fs.existsSync(loc.indexPath)) {
      const md = renderWorkspaceIndexMarkdown(
        manifest,
        loc.storeDir,
        this.pluginVersion,
      );
      atomicWriteFileSync(loc.indexPath, md);
    }
  }

  peekLedger(drawingPath: string, sessionCwd?: string): DrawingLedger {
    const absDrawing = path.resolve(drawingPath);
    const loc = this.resolveLocation(absDrawing, sessionCwd);
    const { slug, displayPath } = drawingSlugFor(absDrawing, loc.workspaceRoot);
    const ledgerPath = path.join(
      loc.storeDir,
      "ledgers",
      `${slug}.ledger.json`,
    );
    try {
      if (fs.existsSync(ledgerPath)) {
        const parsed = JSON.parse(
          fs.readFileSync(ledgerPath, "utf8"),
        ) as DrawingLedger;
        if (
          parsed &&
          parsed.schemaVersion === 1 &&
          (!parsed.drawingPath || parsed.drawingPath === displayPath)
        ) {
          return parsed;
        }
      }
    } catch {}
    return createEmptyDrawingLedger(displayPath);
  }

  findOriginalBackup(
    drawingPath: string,
    sessionCwd?: string,
  ): { record: WorkspaceBackupRecord; backupAbsPath: string } | null {
    const absDrawing = path.resolve(drawingPath);
    const loc = this.resolveLocation(absDrawing, sessionCwd);
    if (!fs.existsSync(loc.manifestPath)) return null;
    const manifest = this.readManifestOrCreate(loc);
    const { displayPath } = drawingSlugFor(absDrawing, loc.workspaceRoot);
    const rec = manifest.backups[displayPath];
    if (!rec) return null;
    const backupAbsPath = path.join(loc.storeDir, rec.backupRelPath);
    return fs.existsSync(backupAbsPath) ? { record: rec, backupAbsPath } : null;
  }

  async ensureFirstTouchBackup(
    drawingPath: string,
    sessionCwd?: string,
  ): Promise<{
    backupAbsPath: string;
    record: WorkspaceBackupRecord;
    createdNow: boolean;
    location: ResolvedStoreLocation;
  }> {
    const absDrawing = path.resolve(drawingPath);
    const loc = this.resolveLocation(absDrawing, sessionCwd);
    return this.withLock(loc.storeDir, () => {
      const rawBytes = fs.readFileSync(absDrawing);
      const sha = sha256Hex(rawBytes);
      const manifest = this.readManifestOrCreate(loc);
      const { slug, displayPath, ext } = drawingSlugFor(
        absDrawing,
        loc.workspaceRoot,
      );
      const existing = manifest.backups[displayPath];
      if (existing) {
        const existingAbs = path.join(loc.storeDir, existing.backupRelPath);
        if (fs.existsSync(existingAbs)) {
          return {
            backupAbsPath: existingAbs,
            record: existing,
            createdNow: false,
            location: loc,
          };
        }
      }
      const backupRelPath = `backups/${slug}.${sha.slice(0, 8)}.orig.${ext}`;
      const backupAbsPath = path.join(loc.storeDir, backupRelPath);
      atomicWriteFileSync(backupAbsPath, rawBytes, 0o444);
      const record: WorkspaceBackupRecord = {
        drawingPath: displayPath,
        backupRelPath,
        originalSha256: sha,
        currentSha256: sha,
        firstBackedUpAt: new Date().toISOString(),
        editCount: existing?.editCount ?? 0,
      };
      manifest.backups[displayPath] = record;
      this.commitManifestAndIndex(loc, manifest, true);
      return {
        backupAbsPath,
        record,
        createdNow: true,
        location: loc,
      };
    });
  }

  async recordInPlaceEdit(
    drawingPath: string,
    sessionCwd?: string,
  ): Promise<WorkspaceBackupRecord | null> {
    const absDrawing = path.resolve(drawingPath);
    const loc = this.resolveLocation(absDrawing, sessionCwd);
    return this.withLock(loc.storeDir, () => {
      if (!fs.existsSync(absDrawing)) return null;
      const currentSha = sha256Hex(fs.readFileSync(absDrawing));
      const manifest = this.readManifestOrCreate(loc);
      const { displayPath } = drawingSlugFor(absDrawing, loc.workspaceRoot);
      const existing = manifest.backups[displayPath];
      if (!existing) return null;
      const updated: WorkspaceBackupRecord = {
        ...existing,
        currentSha256: currentSha,
        editCount: existing.editCount + 1,
      };
      manifest.backups[displayPath] = updated;
      this.commitManifestAndIndex(loc, manifest, true);
      return updated;
    });
  }

  async updateLedger(
    drawingPath: string,
    sessionCwd: string | undefined,
    updatedBy: string,
    mutator: (current: DrawingLedger) => DrawingLedger,
  ): Promise<{
    ledger: DrawingLedger;
    ledgerAbsPath: string;
    location: ResolvedStoreLocation;
  }> {
    const absDrawing = path.resolve(drawingPath);
    const loc = this.resolveLocation(absDrawing, sessionCwd);
    return this.withLock(loc.storeDir, () => {
      const { slug, displayPath } = drawingSlugFor(
        absDrawing,
        loc.workspaceRoot,
      );
      const ledgerRelPath = `ledgers/${slug}.ledger.json`;
      const ledgerAbsPath = path.join(loc.storeDir, ledgerRelPath);
      let current = createEmptyDrawingLedger(displayPath);
      try {
        if (fs.existsSync(ledgerAbsPath)) {
          const parsed = JSON.parse(
            fs.readFileSync(ledgerAbsPath, "utf8"),
          ) as DrawingLedger;
          if (parsed && parsed.schemaVersion === 1) current = parsed;
        }
      } catch {}

      const next: DrawingLedger = {
        ...mutator(current),
        schemaVersion: 1,
        drawingPath: displayPath,
        updatedAt: new Date().toISOString(),
        updatedBy,
      };
      atomicWriteFileSync(ledgerAbsPath, `${JSON.stringify(next, null, 2)}\n`);

      const manifest = this.readManifestOrCreate(loc);
      const handleSet = new Set<string>();
      for (const item of next.takeoffItems) {
        for (const h of item.sourceHandles) handleSet.add(h);
      }
      manifest.ledgers[displayPath] = {
        drawingPath: displayPath,
        ledgerRelPath,
        annotationCount: next.annotations.length,
        measurementCount: next.measurements.length,
        takeoffCount: next.takeoffItems.length,
        takeoffHandleCount: handleSet.size,
        auditIssueCount: next.auditIssues.length,
        openAuditIssueCount: next.auditIssues.filter((i) => i.status === "open")
          .length,
        updatedBy,
        updatedAt: next.updatedAt,
      };
      this.commitManifestAndIndex(loc, manifest, true);
      return { ledger: next, ledgerAbsPath, location: loc };
    });
  }

  allocateDefaultExportPath(
    sourceDrawingOrCwd: string,
    sessionCwd: string | undefined,
    suggestedFileName: string,
  ): { outPath: string; location: ResolvedStoreLocation } {
    const loc = this.resolveLocation(sourceDrawingOrCwd, sessionCwd);
    let cleanName =
      suggestedFileName
        .replace(/[/\\:*?"<>|]+/g, "_")
        .replace(/^\.+/, "")
        .trim() || `export-${Date.now()}`;
    if (isCadDrawingPath(sourceDrawingOrCwd)) {
      const { displayPath } = drawingSlugFor(
        path.resolve(sourceDrawingOrCwd),
        loc.workspaceRoot,
      );
      if (path.posix.dirname(displayPath) !== ".") {
        const tag = sha256Hex(displayPath).slice(0, 6);
        const parsed = path.parse(cleanName);
        cleanName = `${parsed.name}-${tag}${parsed.ext}`;
      }
    }
    const exportsDir = path.join(loc.storeDir, "exports");
    fs.mkdirSync(exportsDir, { recursive: true });
    return {
      outPath: path.join(exportsDir, cleanName),
      location: loc,
    };
  }

  async recordExportDeliverable(options: {
    sourceDrawingPath: string;
    outPath: string;
    kindLabel: string;
    metrics: string;
    sessionCwd?: string;
  }): Promise<ResolvedStoreLocation> {
    const anchor = options.sourceDrawingPath || options.outPath;
    const loc = this.resolveLocation(anchor, options.sessionCwd);
    return this.withLock(loc.storeDir, () => {
      const manifest = this.readManifestOrCreate(loc);
      const outDisplayPath = toWorkspaceDisplayPath(
        path.resolve(options.outPath),
        loc.workspaceRoot,
      );
      const sourceDisplay = options.sourceDrawingPath
        ? toWorkspaceDisplayPath(
            path.resolve(options.sourceDrawingPath),
            loc.workspaceRoot,
          )
        : "—";
      manifest.exports = manifest.exports
        .filter((item) => item.outDisplayPath !== outDisplayPath)
        .concat({
          outDisplayPath,
          kindLabel: options.kindLabel,
          sourceDrawingPath: sourceDisplay,
          metrics: options.metrics,
          createdAt: new Date().toISOString(),
        })
        .slice(-50);
      this.commitManifestAndIndex(loc, manifest, true);
      return loc;
    });
  }

  async storeRenderPng(options: {
    sourceDrawingPath: string;
    sessionCwd?: string;
    prefix: string;
    pngBytes: Buffer;
  }): Promise<{ outPath: string; location: ResolvedStoreLocation }> {
    const loc = this.resolveLocation(
      options.sourceDrawingPath,
      options.sessionCwd,
    );
    return this.withLock(loc.storeDir, () => {
      const hash = sha256Hex(options.pngBytes).slice(0, 10);
      const safePrefix = options.prefix
        .replace(/[^\w\u3400-\u9FFF-]+/gu, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48);
      const relPath = `renders/${safePrefix || "crop"}-${hash}.png`;
      const outPath = path.join(loc.storeDir, relPath);
      atomicWriteFileSync(outPath, options.pngBytes);

      const manifest = this.readManifestOrCreate(loc);
      const now = Date.now();
      const filtered = manifest.renders.filter((r) => r.relPath !== relPath);
      filtered.push({
        relPath,
        bytes: options.pngBytes.byteLength,
        usedAtMs: now,
      });
      filtered.sort((a, b) => a.usedAtMs - b.usedAtMs);

      let totalBytes = filtered.reduce((sum, item) => sum + item.bytes, 0);
      while (
        filtered.length > RENDER_CACHE_MAX_FILES ||
        totalBytes > RENDER_CACHE_MAX_BYTES
      ) {
        if (filtered.length === 1 && filtered[0]?.relPath === relPath) break;
        const evicted = filtered.shift();
        if (!evicted) break;
        totalBytes -= evicted.bytes;
        safeRemoveRenderCacheFile(loc.storeDir, evicted.relPath);
      }
      manifest.renders = filtered;
      this.commitManifestAndIndex(loc, manifest, false);
      return { outPath, location: loc };
    });
  }
}
