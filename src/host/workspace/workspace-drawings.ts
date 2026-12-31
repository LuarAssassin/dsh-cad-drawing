import type { WorkspaceDrawingSummary } from "../../shared/types.ts";
import type { ResolvedStoreLocation } from "./dsh-cad-store.ts";
import type { WorkspaceManifest } from "./index-markdown.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { isCadDrawingPath } from "../../shared/file-resource.ts";
import {
  atomicWriteFileSync,
  isInsideDir,
  safeRemoveRenderCacheFile,
  sha256Hex,
} from "./atomic-fs.ts";
import { drawingSlugFor, toWorkspaceDisplayPath } from "./index-markdown.ts";

const SKIP_DIRS = new Set([
  ".git",
  ".dsh-cad",
  "node_modules",
  "dist",
  "target",
  "build",
  ".next",
  ".turbo",
  "coverage",
]);

const MAX_SCAN_DEPTH = 4;
const MAX_VISITED_ENTRIES = 600;

export function scanWorkspaceDrawings(options: {
  sessionCwd?: string;
  manifest: WorkspaceManifest | null;
  query?: string;
  limit?: number;
}): { workspaceRoot: string | null; drawings: WorkspaceDrawingSummary[] } {
  const cleanCwd = options.sessionCwd?.trim()
    ? path.resolve(options.sessionCwd.trim())
    : null;
  if (!cleanCwd || !fs.existsSync(cleanCwd)) {
    return { workspaceRoot: null, drawings: [] };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(cleanCwd);
  } catch {
    return { workspaceRoot: null, drawings: [] };
  }
  if (!stat.isDirectory()) {
    return { workspaceRoot: null, drawings: [] };
  }

  const foundPaths = new Map<string, fs.Stats>();
  let visited = 0;

  const walkDir = (dir: string, depth: number) => {
    if (depth > MAX_SCAN_DEPTH || visited >= MAX_VISITED_ENTRIES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (visited >= MAX_VISITED_ENTRIES) break;
      visited += 1;
      const name = entry.name;
      if (!name || name.startsWith(".")) continue;
      const fullPath = path.join(dir, name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(name)) {
          walkDir(fullPath, depth + 1);
        }
        continue;
      }
      if (!entry.isFile() || !isCadDrawingPath(name)) continue;
      try {
        const fileStat = fs.statSync(fullPath);
        if (fileStat.isFile()) {
          foundPaths.set(path.resolve(fullPath), fileStat);
        }
      } catch {}
    }
  };

  walkDir(cleanCwd, 0);

  const manifest = options.manifest;
  if (manifest) {
    const knownRelPaths = new Set<string>([
      ...Object.keys(manifest.ledgers),
      ...Object.keys(manifest.backups),
      ...Object.keys(manifest.derivedDrawings),
    ]);
    for (const rel of knownRelPaths) {
      const candidate = path.resolve(cleanCwd, rel);
      if (!isInsideDir(candidate, cleanCwd) || foundPaths.has(candidate)) {
        continue;
      }
      if (!isCadDrawingPath(candidate)) continue;
      try {
        const fileStat = fs.statSync(candidate);
        if (fileStat.isFile()) {
          foundPaths.set(candidate, fileStat);
        }
      } catch {}
    }
  }

  const needle = options.query?.trim().toLowerCase() ?? "";
  const items: Array<WorkspaceDrawingSummary & { activeBonusMs: number }> = [];

  for (const [absPath, fileStat] of foundPaths) {
    const displayPath = toWorkspaceDisplayPath(absPath, cleanCwd);
    const name = path.basename(absPath);
    if (
      needle &&
      !name.toLowerCase().includes(needle) &&
      !displayPath.toLowerCase().includes(needle)
    ) {
      continue;
    }
    const ledgerRec = manifest?.ledgers[displayPath];
    const backupRec = manifest?.backups[displayPath];
    const backupExists = backupRec
      ? fs.existsSync(path.join(cleanCwd, ".dsh-cad", backupRec.backupRelPath))
      : false;
    const ledgerMs = ledgerRec ? Date.parse(ledgerRec.updatedAt) : Number.NaN;
    const backupMs = backupRec
      ? Date.parse(backupRec.firstBackedUpAt)
      : Number.NaN;
    const activeBonusMs = Math.max(
      Number.isFinite(ledgerMs) ? ledgerMs : 0,
      Number.isFinite(backupMs) ? backupMs : 0,
    );
    items.push({
      name,
      path: absPath,
      displayPath,
      bytes: fileStat.size,
      updatedAtMs: Math.round(fileStat.mtimeMs),
      hasOriginalBackup: backupExists,
      takeoffCount: ledgerRec?.takeoffCount ?? 0,
      openAuditIssueCount: ledgerRec?.openAuditIssueCount ?? 0,
      annotationCount: ledgerRec?.annotationCount ?? 0,
      measurementCount: ledgerRec?.measurementCount ?? 0,
      activeBonusMs,
    });
  }

  items.sort((a, b) => {
    if (a.activeBonusMs !== b.activeBonusMs) {
      return b.activeBonusMs - a.activeBonusMs;
    }
    if (a.updatedAtMs !== b.updatedAtMs) {
      return b.updatedAtMs - a.updatedAtMs;
    }
    return a.displayPath.localeCompare(b.displayPath);
  });

  const cap = Math.max(1, Math.min(options.limit ?? 24, 100));
  return {
    workspaceRoot: cleanCwd,
    drawings: items.slice(0, cap).map(({ activeBonusMs: _, ...rest }) => rest),
  };
}

export function restoreOriginalFromStore(options: {
  absDrawing: string;
  loc: ResolvedStoreLocation;
  manifest: WorkspaceManifest;
  commit: (manifest: WorkspaceManifest) => void;
}): boolean {
  const { absDrawing, loc, manifest, commit } = options;
  const { displayPath } = drawingSlugFor(absDrawing, loc.workspaceRoot);
  const rec = manifest.backups[displayPath];
  if (!rec) return false;
  const backupAbs = path.join(loc.storeDir, rec.backupRelPath);
  if (!isInsideDir(backupAbs, path.join(loc.storeDir, "backups"))) {
    return false;
  }
  if (!fs.existsSync(backupAbs)) return false;
  const originalBytes = fs.readFileSync(backupAbs);
  try {
    if (fs.existsSync(absDrawing)) {
      fs.chmodSync(absDrawing, 0o644);
    }
  } catch {}
  atomicWriteFileSync(absDrawing, originalBytes, 0o644);
  delete manifest.backups[displayPath];
  try {
    fs.chmodSync(backupAbs, 0o644);
    fs.unlinkSync(backupAbs);
  } catch {}
  commit(manifest);
  return true;
}

export function writeRenderPngToStore(options: {
  loc: ResolvedStoreLocation;
  manifest: WorkspaceManifest;
  prefix: string;
  pngBytes: Buffer;
  maxFiles: number;
  maxBytes: number;
  commit: (manifest: WorkspaceManifest) => void;
}): string {
  const { loc, manifest, prefix, pngBytes, maxFiles, maxBytes, commit } =
    options;
  const hash = sha256Hex(pngBytes).slice(0, 10);
  const safePrefix = prefix
    .replace(/[^\w\u3400-\u9FFF-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const relPath = `renders/${safePrefix || "crop"}-${hash}.png`;
  const outPath = path.join(loc.storeDir, relPath);
  atomicWriteFileSync(outPath, pngBytes);

  const now = Date.now();
  const filtered = manifest.renders.filter((r) => r.relPath !== relPath);
  filtered.push({
    relPath,
    bytes: pngBytes.byteLength,
    usedAtMs: now,
  });
  filtered.sort((a, b) => a.usedAtMs - b.usedAtMs);

  let totalBytes = filtered.reduce((sum, item) => sum + item.bytes, 0);
  while (filtered.length > maxFiles || totalBytes > maxBytes) {
    if (filtered.length === 1 && filtered[0]?.relPath === relPath) break;
    const evicted = filtered.shift();
    if (!evicted) break;
    totalBytes -= evicted.bytes;
    safeRemoveRenderCacheFile(loc.storeDir, evicted.relPath);
  }
  manifest.renders = filtered;
  commit(manifest);
  return outPath;
}

export function allocateStoreExportPath(
  sourceDrawingOrCwd: string,
  loc: ResolvedStoreLocation,
  suggestedFileName: string,
): { outPath: string; location: ResolvedStoreLocation } {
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

export function appendExportDeliverable(options: {
  loc: ResolvedStoreLocation;
  manifest: WorkspaceManifest;
  sourceDrawingPath: string;
  outPath: string;
  kindLabel: string;
  metrics: string;
  commit: (manifest: WorkspaceManifest) => void;
}): ResolvedStoreLocation {
  const { loc, manifest, sourceDrawingPath, outPath, kindLabel, metrics } =
    options;
  const outDisplayPath = toWorkspaceDisplayPath(
    path.resolve(outPath),
    loc.workspaceRoot,
  );
  const sourceDisplay = sourceDrawingPath
    ? toWorkspaceDisplayPath(path.resolve(sourceDrawingPath), loc.workspaceRoot)
    : "—";
  manifest.exports = manifest.exports
    .filter((item) => item.outDisplayPath !== outDisplayPath)
    .concat({
      outDisplayPath,
      kindLabel,
      sourceDrawingPath: sourceDisplay,
      metrics,
      createdAt: new Date().toISOString(),
    })
    .slice(-50);
  options.commit(manifest);
  return loc;
}
