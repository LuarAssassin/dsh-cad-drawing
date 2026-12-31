import type { ContentBlock } from "../src/shared/types.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DesktopAppManager } from "../src/host/bootstrap/desktop-app.ts";
import { CadSessionCoordinator } from "../src/host/bridge/session-coordinator.ts";
import { CliRunner } from "../src/host/kernel/cli-runner.ts";
import {
  CAD_TOOL_NAMES,
  createMiaotuTools,
  enforceLosslessToolBoundary,
} from "../src/host/tools/index.ts";
import { DshCadWorkspaceStore } from "../src/host/workspace/dsh-cad-store.ts";
import {
  findNonLosslessPath,
  isLosslessJsonValue,
  toLosslessJson,
} from "../src/shared/lossless-json.ts";
import { DEFAULT_PLUGIN_SETTINGS } from "../src/shared/types.ts";
import {
  runToolThroughDshPipeline,
  unzipArchiveEntries,
} from "./helpers/dsh-contract.ts";
import { MOCK_CLI_SCRIPT } from "./helpers/mock-cli.ts";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

let tempDir = "";
let mockCliPath = "";

function firstText(blocks: readonly ContentBlock[]): string {
  const found = blocks.find((b) => b.type === "text" && "text" in b);
  return found && "text" in found && typeof found.text === "string"
    ? found.text
    : "";
}

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-cad-contract-"));
  mockCliPath = path.join(tempDir, "mock-cli.mjs");
  fs.writeFileSync(mockCliPath, MOCK_CLI_SCRIPT, "utf8");
  fs.chmodSync(mockCliPath, 0o755);
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function createSuite(options?: { fontDirs?: string[]; withJobs?: boolean }) {
  const coordinator = new CadSessionCoordinator();
  const workspaceStore = new DshCadWorkspaceStore({ dshHome: tempDir });
  const cliRunner = new CliRunner({
    resolveBinary: async () => mockCliPath,
    getFontDirs: () => options?.fontDirs ?? [],
    env: { ...process.env, MOCK_PREVIEW_DATA: TINY_PNG_BASE64 },
  });
  const desktopAppManager = new DesktopAppManager({
    platform: "darwin",
    existsSyncFn: () => false,
  });
  let lastJobDone: Promise<unknown> | undefined;
  const tools = createMiaotuTools({
    ctx: options?.withJobs
      ? {
          jobs: {
            start(job) {
              const hooks = job.run({ append() {} });
              lastJobDone = hooks.done;
              return "cad-batch-contract-1";
            },
          },
        }
      : {},
    dshHome: tempDir,
    coordinator,
    workspaceStore,
    cliRunner,
    desktopAppManager,
    getSettings: () => ({
      ...DEFAULT_PLUGIN_SETTINGS,
      fontDirs: options?.fontDirs ?? [],
    }),
  });
  return {
    coordinator,
    workspaceStore,
    getLastJobDone: () => lastJobDone,
    byName: new Map(tools.map((t) => [t.name, t])),
  };
}

describe("dsh lossless JSON & output schema contract across all 6 vertical cad_* tools", () => {
  it("detects non-lossless JS values and normalizes them at the universal tool boundary", async () => {
    expect(findNonLosslessPath({ layout: undefined })).toContain("$.layout");
    expect(findNonLosslessPath({ zero: -0 })).toContain("-0");
    expect(findNonLosslessPath({ bad: Number.NaN })).toContain("non-finite");
    expect(findNonLosslessPath(new Date())).toContain("non-plain prototype");
    expect(
      isLosslessJsonValue(
        toLosslessJson({
          a: 1,
          omitMe: undefined,
          negZero: -0,
          arr: [1, undefined],
        }),
      ),
    ).toBe(true);

    const wrapped = enforceLosslessToolBoundary({
      name: "cad_test_dummy",
      description: "dummy",
      parameters: { type: "object", properties: {} },
      output: {
        schema: { type: "object", additionalProperties: true },
        render: () => [{ type: "text", text: "ok" }],
        presentationMeta: () => ({
          tool: "cad_test_dummy",
          warning: undefined,
          delta: -0,
        }),
      },
      execute: async () => ({
        ok: true,
        optionalField: undefined,
        offset: -0,
      }),
    });

    const { value, meta } = await runToolThroughDshPipeline(wrapped, {});
    expect(value).toEqual({ ok: true, offset: 0 });
    expect(meta).toEqual({ tool: "cad_test_dummy", delta: 0 });
  });

  it("validates all 6 cad_* tools through DSH pipeline (viewer, inspect, query, annotate, audit, export)", async () => {
    const { byName, coordinator, workspaceStore, getLastJobDone } = createSuite(
      {
        fontDirs: ["/fonts/clean"],
        withJobs: true,
      },
    );
    const verifiedTools = new Set<string>();

    const viewerTool = byName.get("cad_viewer")!;
    await runToolThroughDshPipeline(viewerTool, {});
    const dwgFile = path.join(tempDir, "industrial (1).dwg");
    const dxfFile = path.join(tempDir, "detail.dxf");
    fs.writeFileSync(dwgFile, "AC1027", "utf8");
    fs.writeFileSync(dxfFile, "0\nSECTION\n", "utf8");

    const opened = await runToolThroughDshPipeline(viewerTool, {
      file: dwgFile,
      sheet: 0,
      theme: "light",
    });
    expect((opened.value as { open: boolean }).open).toBe(true);

    coordinator.sync({
      open: true,
      filePath: dwgFile,
      units: "mm",
      selectedHandles: ["A80", "27E7"],
      measurements: [
        { category: "孔距", kind: "arc", value: 34.5, segments: [] },
        { category: "斜角", kind: "angle", value: 45, segments: [] },
      ],
    });
    const statusWithArcAngle = await runToolThroughDshPipeline(viewerTool, {});
    expect(firstText(statusWithArcAngle.rendered)).toContain("angle=45°");
    expect(firstText(statusWithArcAngle.rendered)).toContain(
      "Selected handles (2): A80, 27E7",
    );

    const viewerFocus = await runToolThroughDshPipeline(viewerTool, {
      bbox: [5000, 3300, 6650, 4800],
      handle: "a80",
      highlights: [{ name: "碰撞构件", color: "#ef4444", handles: ["a80"] }],
      dimLayers: ["0"],
      marks: [
        { kind: "cloud", a: [5100, 3400], b: [6200, 4400] },
        { kind: "text", a: [5120, 4450], text: "核对技术要求" },
      ],
    });
    const viewerFocusVal = viewerFocus.value as {
      highlighted_handle: string | null;
      marks_count: number;
    };
    expect(viewerFocusVal.highlighted_handle).toBe("A80");
    expect(viewerFocusVal.marks_count).toBe(2);

    const readback = await runToolThroughDshPipeline(viewerTool, {});
    expect(firstText(readback.rendered)).toContain("Highlighted handle: A80");
    expect(firstText(readback.rendered)).toContain("核对技术要求");

    const appended = await runToolThroughDshPipeline(viewerTool, {
      appendMarks: true,
      marks: [{ kind: "arrow", a: [6400, 4600], b: [6200, 4400] }],
    });
    expect((appended.value as { marks_count: number }).marks_count).toBe(3);

    const cleared = await runToolThroughDshPipeline(viewerTool, {
      clearMarks: true,
    });
    expect((cleared.value as { marks_count: number }).marks_count).toBe(0);
    await runToolThroughDshPipeline(viewerTool, {
      handle: "27E7",
      openDesktop: true,
    });
    verifiedTools.add("cad_viewer");

    const inspectTool = byName.get("cad_inspect")!;
    await runToolThroughDshPipeline(inspectTool, { includeSheets: true });
    const dxfInspect = await runToolThroughDshPipeline(inspectTool, {
      file: dxfFile,
    });
    expect(
      (dxfInspect.value as { dwg_version: string | null }).dwg_version,
    ).toBeNull();
    expect(firstText(dxfInspect.rendered)).toContain("Format: DXF |");
    expect(firstText(dxfInspect.rendered)).not.toContain("null");
    verifiedTools.add("cad_inspect");

    const queryTool = byName.get("cad_query")!;
    await runToolThroughDshPipeline(queryTool, { select: "sheets" });
    await runToolThroughDshPipeline(queryTool, {
      select: "layers",
      onlyVisible: true,
    });
    const searchRes = await runToolThroughDshPipeline(queryTool, {
      select: "texts",
      query: ".{2,}",
      regex: true,
      limit: 1,
    });
    expect(firstText(searchRes.rendered)).toContain("next_offset=1");
    await runToolThroughDshPipeline(queryTool, {
      select: "blocks",
      includeInstances: true,
    });
    await runToolThroughDshPipeline(queryTool, {
      select: "entities",
      kinds: ["CIRCLE"],
      nearTextRadius: 250,
    });
    verifiedTools.add("cad_query");

    const annotateTool = byName.get("cad_annotate")!;
    await runToolThroughDshPipeline(annotateTool, {
      marks: [{ kind: "cloud", a: [100, 100], b: [300, 260] }],
    });
    await runToolThroughDshPipeline(annotateTool, { action: "list" });
    verifiedTools.add("cad_annotate");

    await workspaceStore.ensureFirstTouchBackup(dwgFile, tempDir);
    const diffPng = path.join(tempDir, "diff_overlay.png");
    const autoBackupDiff = await runToolThroughDshPipeline(
      byName.get("cad_audit")!,
      {
        revisedFile: dwgFile,
        alignSheets: true,
        renderOut: diffPng,
        focusDiff: true,
        issues: [
          {
            severity: "error",
            kind: "COLLISION",
            summary: "风管与框架梁碰撞",
            handles: ["3F9A"],
          },
        ],
      },
    );
    expect(
      (autoBackupDiff.value as { used_original_backup: boolean })
        .used_original_backup,
    ).toBe(true);
    expect(firstText(autoBackupDiff.rendered)).toContain("Sheet shifts:");
    verifiedTools.add("cad_audit");

    const exportTool = byName.get("cad_export")!;
    const renderRes = await runToolThroughDshPipeline(exportTool, {
      kind: "render",
      handle: "27E7",
      theme: "dark",
      marks: [
        { kind: "arrow", a: [400, 350], b: [300, 260] },
        { kind: "text", a: [410, 360], text: "QA Check" },
      ],
    });
    expect(
      fs.existsSync((renderRes.value as { out_path: string }).out_path),
    ).toBe(true);

    const legacyMarkupFile = path.join(tempDir, "marks-wrapped.json");
    fs.writeFileSync(
      legacyMarkupFile,
      JSON.stringify({
        marks: [{ kind: "text", a: [20, 30], text: "Wrapped Marks" }],
      }),
      "utf8",
    );
    const pdfPath = path.join(tempDir, "export_markup.pdf");
    await runToolThroughDshPipeline(exportTool, {
      kind: "pdf",
      out: pdfPath,
      mode: "sheets",
      color: "paper",
      marks: [{ kind: "cloud", a: [1600, 1620], b: [2050, 1900] }],
      markupJson: legacyMarkupFile,
    });

    const xlsxPath = path.join(tempDir, "qa_bom.xlsx");
    const xlsxRes = await runToolThroughDshPipeline(exportTool, {
      kind: "table",
      out: xlsxPath,
      records: [
        {
          category: "导线夹",
          label: "Φ22 固定孔",
          count: 15,
          perimeter_mm: 1036.05,
          note: "=CMD()",
        },
        {
          category: "导线夹",
          label: "Φ9 安装孔",
          count: 42,
          perimeter_mm: 1187.52,
          note: "Q235B & <合格>",
        },
      ],
    });
    const xlsxVal = xlsxRes.value as {
      record_count: number;
      columns: string[];
      totals: Record<string, number>;
    };
    expect(xlsxVal.record_count).toBe(2);
    expect(xlsxVal.totals.count).toBe(57);
    expect(xlsxVal.totals.perimeter_mm).toBeCloseTo(2223.57, 2);

    const zipFiles = unzipArchiveEntries(fs.readFileSync(xlsxPath));
    expect(zipFiles.has("[Content_Types].xml")).toBe(true);
    const sheetXml = zipFiles.get("xl/worksheets/sheet1.xml") ?? "";
    expect(sheetXml).toContain("Φ22 固定孔");
    expect(sheetXml).toContain("&apos;=CMD()");
    expect(sheetXml).toContain("Q235B &amp; &lt;合格&gt;");

    const multiJsonFile = path.join(tempDir, "sheets-spec.json");
    fs.writeFileSync(
      multiJsonFile,
      JSON.stringify({
        sheets: [
          { name: "图纸目录", records: [{ 图号: "8TBT.110", 版本: "A" }] },
          { name: "孔位统计", records: [{ 孔径: "Φ22", 数量: 15 }] },
        ],
      }),
      "utf8",
    );
    const multiXlsxPath = path.join(tempDir, "multi_sheet.xlsx");
    await runToolThroughDshPipeline(exportTool, {
      kind: "table",
      out: multiXlsxPath,
      inputJson: multiJsonFile,
    });
    const multiZip = unzipArchiveEntries(fs.readFileSync(multiXlsxPath));
    expect(multiZip.get("xl/workbook.xml")).toContain('name="图纸目录"');
    expect(multiZip.get("xl/workbook.xml")).toContain('name="孔位统计"');

    const measTablePath = path.join(tempDir, "meas_angle.xlsx");
    const measTableRes = await runToolThroughDshPipeline(exportTool, {
      kind: "table",
      out: measTablePath,
      records: [
        { category: "管道", kind: "distance", value: 120, segments: [120] },
        { category: "管道", kind: "angle", value: 90, segments: [] },
        { category: "管道", kind: "area", value: 50, segments: [10, 5, 10, 5] },
      ],
    });
    const measTotals = (
      measTableRes.value as {
        totals: Record<string, { count: number; length: number; area: number }>;
      }
    ).totals;
    expect(measTotals["管道"]).toEqual({ count: 3, length: 120, area: 50 });

    const csvPath = path.join(tempDir, "qa_bom.csv");
    await runToolThroughDshPipeline(exportTool, {
      kind: "table",
      out: csvPath,
      records: [{ item: "Pipe", count: 12, expr: "+100" }],
    });
    const csvContent = fs.readFileSync(csvPath, "utf8");
    expect(csvContent.startsWith("\uFEFF")).toBe(true);

    const bgBatch = await runToolThroughDshPipeline(exportTool, {
      kind: "batch",
      targets: [tempDir],
      batchAction: "inspect",
      runInBackground: true,
    });
    expect((bgBatch.value as { job_id: string }).job_id).toBe(
      "cad-batch-contract-1",
    );
    expect(await getLastJobDone()).toMatchObject({ status: "completed" });
    verifiedTools.add("cad_export");

    expect([...verifiedTools].sort()).toEqual([...CAD_TOOL_NAMES].sort());
  });
});
