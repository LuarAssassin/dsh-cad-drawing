import { createHash } from "node:crypto";
import * as path from "node:path";

export interface WorkspaceBackupRecord {
  drawingPath: string;
  backupRelPath: string;
  originalSha256: string;
  currentSha256: string;
  firstBackedUpAt: string;
  editCount: number;
}

export interface WorkspaceLedgerRecord {
  drawingPath: string;
  ledgerRelPath: string;
  annotationCount: number;
  measurementCount: number;
  takeoffCount: number;
  takeoffHandleCount: number;
  auditIssueCount: number;
  openAuditIssueCount: number;
  updatedBy: string;
  updatedAt: string;
}

export interface WorkspaceDerivedDrawingRecord {
  drawingPath: string;
  sourceKind: string;
  baseDrawingPath: string | null;
  summary: string;
  updatedAt: string;
}

export interface WorkspaceExportRecord {
  outDisplayPath: string;
  kindLabel: string;
  sourceDrawingPath: string;
  metrics: string;
  createdAt: string;
}

export interface WorkspaceRenderCacheEntry {
  relPath: string;
  bytes: number;
  usedAtMs: number;
}

export interface WorkspaceManifest {
  schemaVersion: 1;
  workspaceRoot: string;
  isExternalFallback: boolean;
  updatedAt: string;
  backups: Record<string, WorkspaceBackupRecord>;
  ledgers: Record<string, WorkspaceLedgerRecord>;
  derivedDrawings: Record<string, WorkspaceDerivedDrawingRecord>;
  exports: WorkspaceExportRecord[];
  renders: WorkspaceRenderCacheEntry[];
}

export function createEmptyWorkspaceManifest(
  workspaceRoot: string,
  isExternalFallback: boolean,
  nowIso = new Date().toISOString(),
): WorkspaceManifest {
  return {
    schemaVersion: 1,
    workspaceRoot,
    isExternalFallback,
    updatedAt: nowIso,
    backups: {},
    ledgers: {},
    derivedDrawings: {},
    exports: [],
    renders: [],
  };
}

export function toWorkspaceDisplayPath(
  absTargetPath: string,
  workspaceRoot: string,
): string {
  const rel = path.relative(workspaceRoot, absTargetPath);
  if (
    rel.length > 0 &&
    !rel.startsWith("..") &&
    !path.isAbsolute(rel) &&
    !path.win32.isAbsolute(rel)
  ) {
    return rel.replaceAll("\\", "/");
  }
  return absTargetPath.replaceAll("\\", "/");
}

export function drawingSlugFor(
  absDrawingPath: string,
  workspaceRoot: string,
): { slug: string; displayPath: string; ext: string } {
  const displayPath = toWorkspaceDisplayPath(absDrawingPath, workspaceRoot);
  const strippedOctet = displayPath.endsWith("..octet-stream")
    ? displayPath.slice(0, -14)
    : displayPath;
  const parsed = path.posix.parse(strippedOctet);
  const ext = parsed.ext.replace(/^\./, "").toLowerCase() || "dwg";
  const withoutExt = parsed.dir ? `${parsed.dir}/${parsed.name}` : parsed.name;
  const safe = withoutExt
    .replace(/^\/+/, "")
    .replace(/^[a-z]:\//i, "")
    .replace(/\//g, "__")
    .replace(/[^\w\u3400-\u9FFF.-]+/gu, "_")
    .replace(/^_+|_+$/g, "");
  const pathDigest = createHash("sha256")
    .update(displayPath)
    .digest("hex")
    .slice(0, 8);
  return {
    slug: `${(safe || "drawing").slice(0, 96)}-${ext}-${pathDigest}`,
    displayPath,
    ext,
  };
}

function escapeMdCell(value: string): string {
  return value.replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

function fmtShortTime(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

export function renderWorkspaceIndexMarkdown(
  manifest: WorkspaceManifest,
  storeDir: string,
  pluginVersion: string,
): string {
  const backups = Object.values(manifest.backups);
  const ledgers = Object.values(manifest.ledgers);
  const derived = Object.values(manifest.derivedDrawings);
  const exportsList = manifest.exports.slice(-40);

  const backupRows =
    backups.length === 0
      ? ["| — | — | — | — | 尚无原地改图备份 |"]
      : backups.map((item) => {
          const status =
            item.currentSha256 === item.originalSha256
              ? "与初始原图一致"
              : `已原地修改（当前哈希 \`${item.currentSha256.slice(0, 12)}\`，累计 ${item.editCount} 次编辑）`;
          return `| \`${escapeMdCell(item.drawingPath)}\` | \`${escapeMdCell(item.backupRelPath)}\` | \`${item.originalSha256.slice(0, 12)}\` | \`${fmtShortTime(item.firstBackedUpAt)}\` | ${status} |`;
        });

  const ledgerRows =
    ledgers.length === 0
      ? ["| — | — | 0 | 0 | 0 | 0 | — |"]
      : ledgers.map((item) => {
          const takeoffCell =
            item.takeoffCount > 0
              ? `${item.takeoffCount} 项（关联 ${item.takeoffHandleCount} 个图元句柄）`
              : "0";
          const auditCell =
            item.auditIssueCount > 0
              ? `${item.auditIssueCount} 条（${item.openAuditIssueCount} 待确认）`
              : "0";
          return `| \`${escapeMdCell(item.drawingPath)}\` | \`${escapeMdCell(item.ledgerRelPath)}\` | ${item.annotationCount} | ${item.measurementCount} | ${takeoffCell} | ${auditCell} | ${escapeMdCell(item.updatedBy)} |`;
        });

  const derivedRows =
    derived.length === 0
      ? ["| — | — | — | — | 尚无新建或派生图纸 |"]
      : derived.map((item) => {
          const base = item.baseDrawingPath
            ? `\`${escapeMdCell(item.baseDrawingPath)}\``
            : "—";
          return `| \`${escapeMdCell(item.drawingPath)}\` | ${escapeMdCell(item.sourceKind)} | ${base} | \`${fmtShortTime(item.updatedAt)}\` | ${escapeMdCell(item.summary)} |`;
        });

  const exportRows =
    exportsList.length === 0
      ? ["| — | — | — | — | 尚无导出交付物 |"]
      : exportsList.map(
          (item) =>
            `| \`${escapeMdCell(item.outDisplayPath)}\` | ${escapeMdCell(item.kindLabel)} | \`${escapeMdCell(item.sourceDrawingPath)}\` | \`${fmtShortTime(item.createdAt)}\` | ${escapeMdCell(item.metrics)} |`,
        );

  return [
    "# `.dsh-cad/` — CAD 图纸插件工作区索引（Plugin-Generated）",
    "",
    "> **致 AI Agent 与开发者的自动声明（DO NOT EDIT MANUALLY）**",
    "> - 本目录（`.dsh-cad/`）由 DeepSeek Harness 插件 **`dsh-cad-drawing`（CAD 图纸）** 自动创建与维护，**并非**项目业务源码。",
    "> - **原图安全兜底**：当原地修改工作区内的既有 DWG/DXF 图纸时，插件会自动将修改前的**最初原始底图**只读备份在 `.dsh-cad/backups/` 下。如需对比原始底图或回滚，可直接引用下方 `backups/` 路径执行 `cad_audit`（Diff）或恢复。",
    "> - **人机共享账本**：`.dsh-cad/ledgers/*.ledger.json` 持久化保存了人类在右侧栏画布与 Agent 共同产生的**工程批注、测量读数、算量明细及审图问题单**。优先使用 `cad_*` 工具读写图纸与账本，以保持右侧栏 WebGL2 画布实时同步；请勿手动破坏 `backups/` 下的只读原图备份。",
    "> - **敏感图纸与商业数据备注（Git / 外发必读）**：`backups/`（原始底图）、`exports/`（矢量 PDF 与工程量清单 Excel）及 `ledgers/`（审图红线与算量明细）可能包含**涉密工程图纸、业主信息或商业敏感造价数据**。提交公开 Git 仓库或外发前请核查敏感范围（建议在 `.gitignore` 中忽略 `.dsh-cad/backups/`、`.dsh-cad/renders/` 及涉密导出物）。",
    "",
    `- **工作区根目录**：\`${manifest.workspaceRoot}\``,
    `- **存储位置**：\`${storeDir}\`${manifest.isExternalFallback ? "（工作区外/只读介质自动收纳目录）" : ""}`,
    `- **插件版本 / 协议版本**：\`dsh-cad-drawing@${pluginVersion}\`（\`schemaVersion: 1\`）`,
    `- **最近更新时间**：\`${manifest.updatedAt}\``,
    "",
    "---",
    "",
    "## 1. 原图首触备份索引（`backups/` — 只读原始底图）",
    "",
    "| 工作区图纸相对路径 | 原始备份文件（相对 `.dsh-cad/`） | 原始 SHA-256（前 12 位） | 首次备份时间 | 当前工作区状态 |",
    "| :--- | :--- | :--- | :--- | :--- |",
    ...backupRows,
    "",
    "## 2. 人机共享工程账本索引（`ledgers/` — 批注 · 测量 · 算量 · 审图）",
    "",
    "| 关联图纸 | 账本文件（相对 `.dsh-cad/`） | 批注数 | 测量记录 | 算量条目（可追溯句柄） | 审图问题单 | 最近更新来源 |",
    "| :--- | :--- | :---: | :---: | :---: | :---: | :--- |",
    ...ledgerRows,
    "",
    "## 3. 新建与派生图纸记录",
    "",
    "| 图纸路径 | 来源类型 | 基准底图 | 最近更新时间 | 摘要说明 |",
    "| :--- | :--- | :--- | :--- | :--- |",
    ...derivedRows,
    "",
    "## 4. 近期导出交付物（`exports/` 及工作区交付文件）",
    "",
    "| 交付文件路径 | 类型 | 源图纸 | 生成时间 | 关键指标 |",
    "| :--- | :--- | :--- | :--- | :--- |",
    ...exportRows,
    "",
  ].join("\n");
}
