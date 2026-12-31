import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CliRunner } from "../src/host/cli-runner.ts";
import { DesktopAppManager } from "../src/host/desktop-app.ts";
import {
  CAD_TOOL_NAMES,
  createMiaotuTools,
  enforceLosslessToolBoundary,
} from "../src/host/tools/index.ts";
import { ViewerStateTracker } from "../src/host/viewer-state.ts";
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
let prevMockPreview: string | undefined;

beforeAll(() => {
  prevMockPreview = process.env.MOCK_PREVIEW_DATA;
  process.env.MOCK_PREVIEW_DATA = TINY_PNG_BASE64;
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-cad-contract-"));
  mockCliPath = path.join(tempDir, "mock-cli.mjs");
  fs.writeFileSync(mockCliPath, MOCK_CLI_SCRIPT, "utf8");
  fs.chmodSync(mockCliPath, 0o755);
});

afterAll(() => {
  if (prevMockPreview === undefined) {
    delete process.env.MOCK_PREVIEW_DATA;
  } else {
    process.env.MOCK_PREVIEW_DATA = prevMockPreview;
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function createSuite(options?: { fontDirs?: string[]; withJobs?: boolean }) {
  const viewerState = new ViewerStateTracker();
  const cliRunner = new CliRunner({
    resolveBinary: async () => mockCliPath,
    getFontDirs: () => options?.fontDirs ?? [],
  });
  const desktopAppManager = new DesktopAppManager({
    platform: "darwin",
    existsSyncFn: () => false,
  });
  const tools = createMiaotuTools({
    ctx: options?.withJobs
      ? {
          jobs: {
            start(job) {
              job.run({ append() {} });
              return { id: "job-contract-1" };
            },
          },
        }
      : {},
    dshHome: tempDir,
    viewerState,
    cliRunner,
    desktopAppManager,
    getSettings: () => ({
      ...DEFAULT_PLUGIN_SETTINGS,
      fontDirs: options?.fontDirs ?? [],
    }),
    onPreviewArtifact: (artifact, sessionId) => {
      viewerState.recordFromArtifact(artifact, sessionId);
    },
  });
  return {
    viewerState,
    byName: new Map(tools.map((t) => [t.name, t])),
  };
}

describe("dsh lossless JSON & output schema contract across all 13 cad_* tools", () => {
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

  it("validates all 13 cad_* tools through DSH pipeline (clean + warning + DXF + viewer write + marks + tables)", async () => {
    const { byName, viewerState } = createSuite({
      fontDirs: ["/fonts/clean"],
      withJobs: true,
    });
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

    viewerState.sync({
      open: true,
      filePath: dwgFile,
      units: "mm",
      measurements: [
        { category: "孔距", kind: "arc", value: 34.5, segments: [] },
        { category: "斜角", kind: "angle", value: 45, segments: [] },
      ],
    });
    const statusWithArcAngle = await runToolThroughDshPipeline(viewerTool, {});
    expect(statusWithArcAngle.rendered[0]?.text).toContain("angle=45°");

    const viewerFocus = await runToolThroughDshPipeline(viewerTool, {
      bbox: [5000, 3300, 6650, 4800],
      handle: "a80",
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
    expect(readback.rendered[0]?.text).toContain("Highlighted handle: A80");
    expect(readback.rendered[0]?.text).toContain("核对技术要求");

    const appended = await runToolThroughDshPipeline(viewerTool, {
      appendMarks: true,
      marks: [{ kind: "arrow", a: [6400, 4600], b: [6200, 4400] }],
    });
    expect((appended.value as { marks_count: number }).marks_count).toBe(3);

    const cleared = await runToolThroughDshPipeline(viewerTool, {
      clearMarks: true,
    });
    expect((cleared.value as { marks_count: number }).marks_count).toBe(0);
    verifiedTools.add("cad_viewer");

    const inspectTool = byName.get("cad_inspect")!;
    await runToolThroughDshPipeline(inspectTool, {});
    const dxfInspect = await runToolThroughDshPipeline(inspectTool, {
      file: dxfFile,
    });
    expect(
      (dxfInspect.value as { dwg_version: string | null }).dwg_version,
    ).toBeNull();
    expect(dxfInspect.rendered[0]?.text).toContain("Format: DXF |");
    expect(dxfInspect.rendered[0]?.text).not.toContain("null");
    verifiedTools.add("cad_inspect");

    await runToolThroughDshPipeline(byName.get("cad_sheets")!, {});
    verifiedTools.add("cad_sheets");

    await runToolThroughDshPipeline(byName.get("cad_layers")!, {
      onlyVisible: true,
    });
    verifiedTools.add("cad_layers");

    const searchRes = await runToolThroughDshPipeline(
      byName.get("cad_search")!,
      {
        query: ".{2,}",
        regex: true,
        limit: 1,
      },
    );
    expect(searchRes.rendered[0]?.text).toContain("next_offset=1");
    verifiedTools.add("cad_search");

    await runToolThroughDshPipeline(byName.get("cad_blocks")!, {
      includeInstances: true,
    });
    verifiedTools.add("cad_blocks");

    await runToolThroughDshPipeline(byName.get("cad_query")!, {
      kinds: ["CIRCLE"],
      nearTextRadius: 250,
    });
    verifiedTools.add("cad_query");

    const diffPng = path.join(tempDir, "diff_overlay.png");
    await runToolThroughDshPipeline(byName.get("cad_diff")!, {
      baseFile: dwgFile,
      revisedFile: dxfFile,
      alignSheets: false,
    });
    const alignedDiff = await runToolThroughDshPipeline(
      byName.get("cad_diff")!,
      {
        baseFile: dwgFile,
        revisedFile: dxfFile,
        alignSheets: true,
        renderOut: diffPng,
        focusDiff: true,
      },
    );
    expect(alignedDiff.rendered[0]?.text).toContain("Sheet shifts:");
    verifiedTools.add("cad_diff");

    const renderRes = await runToolThroughDshPipeline(
      byName.get("cad_render")!,
      {
        handle: "27E7",
        theme: "dark",
        marks: [
          { kind: "cloud", a: [100, 100], b: [300, 260] },
          { kind: "arrow", a: [400, 350], b: [300, 260] },
          { kind: "text", a: [410, 360], text: "QA Check" },
        ],
      },
    );
    expect(
      fs.existsSync((renderRes.value as { out_path: string }).out_path),
    ).toBe(true);
    verifiedTools.add("cad_render");

    const legacyMarkupFile = path.join(tempDir, "marks-wrapped.json");
    fs.writeFileSync(
      legacyMarkupFile,
      JSON.stringify({
        marks: [{ kind: "text", a: [20, 30], text: "Wrapped Marks" }],
      }),
      "utf8",
    );
    const pdfPath = path.join(tempDir, "export_markup.pdf");
    await runToolThroughDshPipeline(byName.get("cad_export_pdf")!, {
      out: pdfPath,
      mode: "sheets",
      color: "paper",
      marks: [{ kind: "cloud", a: [1600, 1620], b: [2050, 1900] }],
      markupJson: legacyMarkupFile,
    });
    verifiedTools.add("cad_export_pdf");

    const xlsxPath = path.join(tempDir, "qa_bom.xlsx");
    const xlsxRes = await runToolThroughDshPipeline(
      byName.get("cad_export_table")!,
      {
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
      },
    );
    const xlsxVal = xlsxRes.value as {
      record_count: number;
      columns: string[];
      totals: Record<string, number>;
    };
    expect(xlsxVal.record_count).toBe(2);
    expect(xlsxVal.columns).toEqual([
      "category",
      "label",
      "count",
      "perimeter_mm",
      "note",
    ]);
    expect(xlsxVal.totals.count).toBe(57);
    expect(xlsxVal.totals.perimeter_mm).toBeCloseTo(2223.57, 2);

    const zipFiles = unzipArchiveEntries(fs.readFileSync(xlsxPath));
    expect(zipFiles.has("[Content_Types].xml")).toBe(true);
    expect(zipFiles.get("xl/workbook.xml")).toContain('name="工程量清单"');
    const sheetXml = zipFiles.get("xl/worksheets/sheet1.xml") ?? "";
    expect(sheetXml).toContain("Φ22 固定孔");
    expect(sheetXml).toContain("<v>15</v>");
    expect(sheetXml).toContain("<v>1036.05</v>");
    expect(sheetXml).toContain("&apos;=CMD()");
    expect(sheetXml).toContain("Q235B &amp; &lt;合格&gt;");

    const multiXlsxPath = path.join(tempDir, "multi_sheet.xlsx");
    await runToolThroughDshPipeline(byName.get("cad_export_table")!, {
      out: multiXlsxPath,
      sheets: [
        { name: "图纸目录", records: [{ 图号: "8TBT.110", 版本: "A" }] },
        { name: "孔位统计", records: [{ 孔径: "Φ22", 数量: 15 }] },
      ],
    });
    const multiZip = unzipArchiveEntries(fs.readFileSync(multiXlsxPath));
    expect(multiZip.get("xl/workbook.xml")).toContain('name="图纸目录"');
    expect(multiZip.get("xl/workbook.xml")).toContain('name="孔位统计"');

    const csvPath = path.join(tempDir, "qa_bom.csv");
    await runToolThroughDshPipeline(byName.get("cad_export_table")!, {
      out: csvPath,
      records: [{ item: "Pipe", count: 12, expr: "+100" }],
    });
    const csvContent = fs.readFileSync(csvPath, "utf8");
    expect(csvContent.startsWith("\uFEFF")).toBe(true);
    expect(csvContent).toContain("\"'");

    const rulerXlsxPath = path.join(tempDir, "ruler.xlsx");
    await runToolThroughDshPipeline(byName.get("cad_export_table")!, {
      out: rulerXlsxPath,
      records: [
        {
          category: "MEP",
          kind: "distance",
          value: 142.5,
          segments: [142.5],
        },
      ],
    });
    verifiedTools.add("cad_export_table");

    await runToolThroughDshPipeline(byName.get("cad_batch")!, {
      targets: [tempDir],
      action: "inspect",
    });
    await runToolThroughDshPipeline(byName.get("cad_batch")!, {
      targets: [tempDir],
      action: "inspect",
      runInBackground: true,
    });
    verifiedTools.add("cad_batch");

    await runToolThroughDshPipeline(byName.get("cad_open_desktop")!, {
      handle: "27E7",
    });
    verifiedTools.add("cad_open_desktop");

    expect([...verifiedTools].sort()).toEqual([...CAD_TOOL_NAMES].sort());
  });
});
