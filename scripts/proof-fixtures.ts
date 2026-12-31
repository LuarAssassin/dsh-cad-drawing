import type {
  DrawingLedger,
  PreviewArtifact,
  ToolPresentationMeta,
  WorkspaceDrawingSummary,
} from "../src/shared/types.ts";
import { createEmptyDrawingLedger } from "../src/shared/types.ts";

export function buildBlueprintSvg(paper: boolean): string {
  const bg = paper ? "#F8FAFC" : "#0B0E13";
  const wall = paper ? "#334155" : "#94A3B8";
  const grid = paper ? "#CBD5E1" : "#1E293B";
  const accent = paper ? "#2563EB" : "#38BDF8";
  const redline = paper ? "#DB3045" : "#FF5C6B";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="280" viewBox="0 0 520 280" fill="none">
    <rect width="520" height="280" fill="${bg}"/>
    <path d="M36 36H484V244H36Z" stroke="${wall}" stroke-width="2"/>
    <path d="M36 140H260M168 36V244M260 36V244" stroke="${grid}" stroke-width="1.3"/>
    <rect x="74" y="76" width="64" height="52" stroke="${accent}" stroke-width="1.8"/>
    <rect x="74" y="154" width="64" height="52" stroke="${wall}" stroke-width="1.6"/>
    <line x1="340" y1="36" x2="340" y2="244" stroke="${redline}" stroke-width="2" stroke-dasharray="6 4"/>
    <line x1="378" y1="36" x2="378" y2="244" stroke="${accent}" stroke-width="2.3"/>
    <path d="M378 190A30 30 0 0 1 408 160" stroke="${accent}" stroke-width="1.8"/>
  </svg>`;
}

export function buildSampleLedger(): DrawingLedger {
  return {
    ...createEmptyDrawingLedger("/Users/engineer/project/A-102-v2.dwg"),
    annotations: [
      {
        id: "ann-1",
        layer: "审图红线",
        author: "agent",
        kind: "cloud",
        points: [
          [2100, 2200],
          [4100, 3600],
        ],
        createdAt: "2026-12-28T06:00:00Z",
      },
      {
        id: "ann-2",
        layer: "审图红线",
        author: "human",
        kind: "text",
        points: [[2150, 1950]],
        label: "核对走廊净距",
        height: 180,
        createdAt: "2026-12-28T06:02:00Z",
      },
    ],
    takeoffItems: [
      {
        id: "tk-gz1",
        module: "04-混凝土",
        name: "GZ1 构造柱",
        unit: "根",
        quantity: 24,
        formula: "count(handles=24)",
        sourceHandles: ["3F9A"],
        verifiedByHuman: false,
      },
      {
        id: "tk-wall",
        module: "03-砌体",
        name: "200 厚加气块内墙",
        unit: "m",
        quantity: 142.6,
        formula: "sum(length)/1000",
        sourceHandles: ["3F9B"],
        verifiedByHuman: true,
      },
    ],
    auditIssues: [
      {
        id: "au-dim",
        severity: "error",
        kind: "假尺寸预警",
        summary: "标注文字 3600 ≠ 几何实测 3420",
        handles: ["3F9A"],
        bbox: [1900, 2100, 3600, 3500],
        status: "open",
      },
    ],
  };
}

export function buildRenderArtifact(
  stageTheme: "dark" | "light",
  ledger: DrawingLedger,
): PreviewArtifact {
  const svg = buildBlueprintSvg(stageTheme === "light");
  return {
    kind: "render",
    title: "建施-02-施工图.dwg",
    filePath: "/Users/engineer/project/A-102-v2.dwg",
    sourceDrawing: "/Users/engineer/project/A-102-v2.dwg",
    assetUrl: `data:image/svg+xml;base64,${btoa(svg)}`,
    theme: stageTheme,
    layout: "Model",
    layouts: ["Model", "A1-首层平面"],
    sheets: [
      {
        index: 0,
        title: "首层平面图",
        width: 841,
        height: 594,
        entityCount: 8400,
      },
      {
        index: 1,
        title: "二层平面图",
        width: 841,
        height: 594,
        entityCount: 7900,
      },
    ],
    layers: [
      { name: "A-WALL", visible: true, entityCount: 420 },
      { name: "S-COL", visible: true, entityCount: 96 },
      { name: "DEFPOINTS", visible: false, entityCount: 18 },
    ],
    marks: [
      { kind: "cloud", a: [2100, 2200], b: [4100, 3600] },
      { kind: "text", a: [2150, 1950], height: 180, text: "核对走廊净距" },
    ],
    entityCount: 128420,
    layerCount: 34,
    units: "mm",
    width: 1920,
    height: 1080,
    bytes: 184320,
    viewportBounds: { min_x: 1200, min_y: 800, max_x: 9600, max_y: 5000 },
    hasOriginalBackup: true,
    originalBackupPath: "/Users/engineer/project/.dsh-cad/backups/orig.dwg",
    hotspotsCount: 2,
    ledger,
    updatedAt: "2026-12-28T06:00:00Z",
  };
}

export const PDF_ARTIFACT: PreviewArtifact = {
  kind: "pdf",
  title: "建施-02-审图批注.pdf",
  filePath: "/Users/engineer/project/out/A-102-review.pdf",
  sourceDrawing: "/Users/engineer/project/A-102-v2.dwg",
  bytes: 214016,
  pages: 3,
  rasterImages: 0,
  updatedAt: "2026-12-28T06:00:00Z",
};

export const INSPECT_META: ToolPresentationMeta = {
  tool: "cad_inspect",
  title: "建施-02-施工图.dwg",
  kpiLine: "128,420 entities · 34 layers · 2 sheets · mm",
  elapsedMs: 4.8,
  warning: {
    missingXrefs: ["GRID_BASE.dwg"],
    missingFontCount: 2,
    truncated: false,
  },
  details: [
    { label: "Format", value: "DWG (AC1032)" },
    { label: "Segments", value: "240,100" },
    { label: "Block Refs", value: "420" },
  ],
  sourcePath: "/Users/engineer/project/A-102-v2.dwg",
  layout: "Model",
};

export const PDF_META: ToolPresentationMeta = {
  tool: "cad_export_pdf",
  title: "PDF · 建施-02-审图批注.pdf",
  kpiLine: "3 pages · 209.0 KB · paper",
  elapsedMs: 18.5,
  details: [
    { label: "Output", value: PDF_ARTIFACT.filePath },
    { label: "Raster Images", value: "0" },
  ],
  previewArtifact: PDF_ARTIFACT,
  sourcePath: "/Users/engineer/project/A-102-v2.dwg",
};

export const PROOF_WORKSPACE_DRAWINGS: WorkspaceDrawingSummary[] = [
  {
    name: "建施-02-首层平面施工图.dwg",
    path: "/Users/engineer/project/建施-02-首层平面施工图.dwg",
    displayPath: "drawings/建施-02-首层平面施工图.dwg",
    bytes: 428440,
    updatedAtMs: 1735600000000,
    hasOriginalBackup: true,
    takeoffCount: 18,
    openAuditIssueCount: 0,
    annotationCount: 2,
    measurementCount: 0,
  },
  {
    name: "结施-05-基础梁配筋图.dwg",
    path: "/Users/engineer/project/结施-05-基础梁配筋图.dwg",
    displayPath: "drawings/结施-05-基础梁配筋图.dwg",
    bytes: 303104,
    updatedAtMs: 1735590000000,
    hasOriginalBackup: false,
    takeoffCount: 0,
    openAuditIssueCount: 2,
    annotationCount: 1,
    measurementCount: 0,
  },
  {
    name: "暖施-03-地下室风管综合.dxf",
    path: "/Users/engineer/project/暖施-03-地下室风管综合.dxf",
    displayPath: "mep/暖施-03-地下室风管综合.dxf",
    bytes: 157900,
    updatedAtMs: 1735580000000,
    hasOriginalBackup: true,
    takeoffCount: 0,
    openAuditIssueCount: 0,
    annotationCount: 0,
    measurementCount: 3,
  },
];
