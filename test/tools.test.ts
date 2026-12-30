import type {
  DshJobSpec,
  DshPluginContext,
  DshToolDefinition,
  PreviewArtifact,
} from "../src/shared/types.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CliRunner } from "../src/host/cli-runner.ts";
import { DesktopAppManager } from "../src/host/desktop-app.ts";
import { CAD_TOOL_NAMES, createMiaotuTools } from "../src/host/tools/index.ts";
import { ViewerStateTracker } from "../src/host/viewer-state.ts";
import { validateWhitelistSchema } from "../src/shared/schema-whitelist.ts";
import {
  DEFAULT_PLUGIN_SETTINGS,
  MIAOTU_INSTALL_URL,
  MiaotuPluginError,
} from "../src/shared/types.ts";
import { MOCK_CLI_SCRIPT } from "./helpers/mock-cli.ts";

let tempDir = "";
let mockCliPath = "";

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-miaotu-tools-"));
  mockCliPath = path.join(tempDir, "mock-miaotu-cli.mjs");
  fs.writeFileSync(mockCliPath, MOCK_CLI_SCRIPT, "utf8");
  fs.chmodSync(mockCliPath, 0o755);
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function buildFixture(options?: {
  installedDesktop?: boolean;
  withJobs?: boolean;
  fontDirs?: string[];
  maxOutputBytes?: number;
}) {
  const launchedUris: string[] = [];
  const recordedPreviews: PreviewArtifact[] = [];
  const startedJobs: Array<{
    label: string;
    spec: DshJobSpec;
    chunks: string[];
  }> = [];

  const cliRunner = new CliRunner({
    resolveBinary: async () => mockCliPath,
    getFontDirs: () => options?.fontDirs ?? [],
    killGraceMs: 80,
    maxOutputBytes: options?.maxOutputBytes,
  });

  const desktopAppManager = new DesktopAppManager({
    platform: "darwin",
    existsSyncFn: () => Boolean(options?.installedDesktop),
    launchUriFn: async (uri) => {
      launchedUris.push(uri);
    },
  });

  const ctx: DshPluginContext = options?.withJobs
    ? {
        jobs: {
          start(jobOptions) {
            const chunks: string[] = [];
            const spec = jobOptions.run({
              append(chunk) {
                chunks.push(chunk);
              },
            });
            startedJobs.push({ label: jobOptions.label, spec, chunks });
            return { id: `cad-job-${startedJobs.length}` };
          },
        },
      }
    : {};

  const viewerState = new ViewerStateTracker();
  const tools = createMiaotuTools({
    ctx,
    dshHome: tempDir,
    viewerState,
    cliRunner,
    desktopAppManager,
    getSettings: () => ({
      ...DEFAULT_PLUGIN_SETTINGS,
      fontDirs: options?.fontDirs ?? [],
    }),
    onPreviewArtifact: (artifact, sessionId) => {
      recordedPreviews.push(artifact);
      viewerState.recordFromArtifact(artifact, sessionId);
    },
  });

  const byName = new Map<string, DshToolDefinition>(
    tools.map((tool) => [tool.name, tool]),
  );

  return {
    tools,
    byName,
    viewerState,
    launchedUris,
    recordedPreviews,
    startedJobs,
  };
}

describe("dsh-miaotu 13 cad_* tools & whitelist JSON Schema", () => {
  it("registers all 13 cad_* tools with whitelisted JSON Schemas and zero 'offline' claims", () => {
    const { tools } = buildFixture();
    expect(tools.map((t) => t.name)).toEqual([...CAD_TOOL_NAMES]);
    for (const tool of tools) {
      expect(tool.name.startsWith("cad_")).toBe(true);
      expect(tool.description.toLowerCase()).not.toContain("offline");
      expect(
        validateWhitelistSchema(tool.parameters, `${tool.name}.parameters`),
      ).toEqual([]);
      expect(
        validateWhitelistSchema(tool.output.schema, `${tool.name}.output`),
      ).toEqual([]);
    }
    const badViolations = validateWhitelistSchema({
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      properties: {
        count: { type: "integer", minimum: 1, maximum: 10 },
        name: { type: "string", minLength: 1 },
      },
    });
    expect(badViolations.length).toBe(4);
  });

  it("executes read tools with rich model-readable output.render() and presentationMeta", async () => {
    const { byName, recordedPreviews } = buildFixture({
      fontDirs: ["/fonts/shx", "/fonts/ttf"],
    });

    const inspectTool = byName.get("cad_inspect")!;
    const inspectOut = (await inspectTool.execute({
      file: "/tmp/missing-xref.dwg",
    })) as Record<string, unknown>;
    expect(inspectOut.entity_count).toBe(128420);
    expect(inspectOut.font_dirs_received).toEqual(["/fonts/shx", "/fonts/ttf"]);
    const inspectMeta = inspectTool.output.presentationMeta!(
      { file: "/tmp/missing-xref.dwg" },
      inspectOut,
    );
    expect(inspectMeta.warning).toEqual({
      missingXrefs: ["GRID_BASE.dwg"],
      missingFontCount: 0,
      truncated: false,
    });
    const inspectText =
      inspectTool.output.render(
        { file: "/tmp/missing-xref.dwg" },
        inspectOut,
      )[0]?.text ?? "";
    expect(inspectText).toContain("GRID_BASE.dwg");
    expect(inspectText).toContain("World bounds:");

    const sheetsTool = byName.get("cad_sheets")!;
    const sheetsOut = (await sheetsTool.execute({
      file: "/tmp/plan.dwg",
    })) as { sheets: unknown[] };
    expect(sheetsOut.sheets).toHaveLength(1);
    expect(
      sheetsTool.output.render({ file: "/tmp/plan.dwg" }, sheetsOut)[0]?.text,
    ).toContain("#0 | title=");

    const layersTool = byName.get("cad_layers")!;
    const layersOut = (await layersTool.execute({
      file: "/tmp/plan.dwg",
      onlyVisible: true,
    })) as { layers: Array<{ name: string; total_length: number }> };
    expect(layersOut.layers[0]?.total_length).toBe(1425.5);
    const layersText =
      layersTool.output.render({ file: "/tmp/plan.dwg" }, layersOut)[0]?.text ??
      "";
    expect(layersText).toContain(layersOut.layers[0]!.name);
    expect(layersText).toContain("1425.50");

    const searchTool = byName.get("cad_search")!;
    const searchOut = (await searchTool.execute({
      file: "/tmp/plan.dwg",
      query: "FM1021",
      regex: false,
      layers: ["A-DOOR"],
      sheet: 0,
      offset: 0,
      limit: 20,
    })) as { total_matches: number };
    expect(searchOut.total_matches).toBe(2);
    const searchText =
      searchTool.output.render({ file: "/tmp/plan.dwg" }, searchOut)[0]?.text ??
      "";
    expect(searchText).toContain("handle=");
    expect(searchText).toContain("FM1021");

    const blocksTool = byName.get("cad_blocks")!;
    const blocksOut = (await blocksTool.execute({
      file: "/tmp/plan.dwg",
      includeInstances: true,
    })) as { instances?: unknown[] };
    expect(blocksOut.instances).toHaveLength(1);
    expect(
      blocksTool.output.render({ file: "/tmp/plan.dwg" }, blocksOut)[0]?.text,
    ).toContain("Instances (1 returned):");

    const queryTool = byName.get("cad_query")!;
    const queryOut = (await queryTool.execute({
      file: "/tmp/plan.dwg",
      handles: ["3F9A"],
      bbox: [0, 0, 8400, 4200],
      nearTextRadius: 500,
    })) as { total_length: number };
    expect(queryOut.total_length).toBe(620.5);
    expect(
      queryTool.output.render({ file: "/tmp/plan.dwg" }, queryOut)[0]?.text,
    ).toContain("handle=3F9A");

    const diffTool = byName.get("cad_diff")!;
    const diffOut = (await diffTool.execute({
      baseFile: "/tmp/v1.dwg",
      revisedFile: "/tmp/v2.dwg",
      alignSheets: true,
      renderOut: "/tmp/diff.png",
      focusDiff: true,
    })) as { added_segments: number; render_path: string };
    expect(diffOut.added_segments).toBe(18);
    expect(diffOut.render_path).toBe("/tmp/diff.png");
    expect(recordedPreviews.at(-1)?.kind).toBe("diff");
    expect(diffTool.output.render({}, diffOut)[0]?.text).toContain(
      "/tmp/diff.png",
    );
  });

  it("executes render (including auto out path), export_pdf, export_table, batch, and open_desktop", async () => {
    const { byName, recordedPreviews, launchedUris, startedJobs } =
      buildFixture({
        installedDesktop: true,
        withJobs: true,
      });

    const renderTool = byName.get("cad_render")!;
    const renderOut = (await renderTool.execute({
      file: "/tmp/plan.dwg",
      handle: "3F9A",
      padRatio: 0.35,
    })) as { width: number; out_path: string };
    expect(renderOut.width).toBe(1600);
    expect(renderOut.out_path).toContain(path.join("cache", "renders"));
    expect(renderTool.output.render({}, renderOut)[0]?.text).toContain(
      renderOut.out_path,
    );
    expect(recordedPreviews.some((p) => p.kind === "render")).toBe(true);

    const pdfOut = (await byName.get("cad_export_pdf")!.execute({
      file: "/tmp/plan.dwg",
      out: "/tmp/review.pdf",
      mode: "sheets",
    })) as { raster_images: number; pages: number };
    expect(pdfOut.raster_images).toBe(0);
    expect(pdfOut.pages).toBe(3);
    expect(recordedPreviews.some((p) => p.kind === "pdf")).toBe(true);

    const tablePath = path.join(tempDir, "takeoff.xlsx");
    const tableOut = (await byName.get("cad_export_table")!.execute({
      records: [{ group: "MEP", length: 142.5 }],
      out: tablePath,
      format: "xlsx",
    })) as { record_count: number; totals: Record<string, number> };
    expect(tableOut.record_count).toBe(1);
    expect(tableOut.totals.length).toBe(142.5);
    expect(fs.existsSync(tablePath)).toBe(true);

    const bgBatch = (await byName.get("cad_batch")!.execute({
      targets: ["/tmp/project"],
      action: "inspect",
      runInBackground: true,
    })) as { mode: string; jobId: string };
    expect(bgBatch.mode).toBe("background");
    expect(bgBatch.jobId).toBe("cad-job-1");
    await startedJobs[0]!.spec.done;
    expect(startedJobs[0]!.chunks.join("")).toContain('"succeeded":3');

    const fgFixture = buildFixture({ withJobs: false });
    const fgBatch = (await fgFixture.byName.get("cad_batch")!.execute({
      targets: ["/tmp/project"],
      action: "inspect",
      runInBackground: true,
    })) as { mode: string; succeeded: number };
    expect(fgBatch.mode).toBe("foreground");
    expect(fgBatch.succeeded).toBe(3);

    const openOk = (await byName.get("cad_open_desktop")!.execute({
      file: "/tmp/plan.dwg",
      layout: "Model",
      sheet: 0,
      handle: "3f9a",
    })) as { installed: boolean; launched: boolean; uri: string };
    expect(openOk.installed).toBe(true);
    expect(openOk.launched).toBe(true);
    expect(openOk.uri).toContain("miaotu://open?");
    expect(openOk.uri).toContain("handle=3F9A");
    expect(launchedUris).toEqual([openOk.uri]);

    const uninstalled = buildFixture({ installedDesktop: false });
    const openMissing = (await uninstalled.byName
      .get("cad_open_desktop")!
      .execute({
        file: "/tmp/plan.dwg",
      })) as { installed: boolean; installUrl: string };
    expect(openMissing.installed).toBe(false);
    expect(openMissing.installUrl).toBe(MIAOTU_INSTALL_URL);
  });

  it("rejects malformed Zod args, missing file when no drawing is open, and unsafe deep links", async () => {
    const { byName } = buildFixture({ installedDesktop: true });

    await expect(byName.get("cad_inspect")!.execute({})).rejects.toMatchObject({
      code: "INVALID_ARGS",
    });

    await expect(
      byName
        .get("cad_search")!
        .execute({ file: "/tmp/a.dwg", query: "x", limit: 999 }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName
        .get("cad_query")!
        .execute({ file: "/tmp/a.dwg", bbox: [10, 0, 5, 10] }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName
        .get("cad_batch")!
        .execute({ targets: ["/tmp/a"], action: "search" }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName
        .get("cad_open_desktop")!
        .execute({ path: "https://evil.example/a.dwg" }),
    ).rejects.toMatchObject({ code: "UNSAFE_DEEP_LINK" });

    await expect(
      byName.get("cad_open_desktop")!.execute({ path: "/tmp/../etc/passwd" }),
    ).rejects.toMatchObject({ code: "UNSAFE_DEEP_LINK" });

    await expect(
      byName
        .get("cad_open_desktop")!
        .execute({ path: "/tmp/a.dwg", handle: "not-hex!" }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });
  });

  it("terminates hanging CLI process on AbortSignal and enforces output/error bounds", async () => {
    const { byName } = buildFixture({ maxOutputBytes: 4096 });

    const ac = new AbortController();
    setTimeout(() => ac.abort("user-cancel"), 60);
    const start = Date.now();
    await expect(
      byName
        .get("cad_inspect")!
        .execute({ file: "/tmp/hang.dwg" }, { signal: ac.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(Date.now() - start).toBeLessThan(3000);

    await expect(
      byName.get("cad_inspect")!.execute({ file: "/tmp/huge.dwg" }),
    ).rejects.toMatchObject({ code: "CLI_OUTPUT_TOO_LARGE" });

    await expect(
      byName.get("cad_inspect")!.execute({ file: "/tmp/not-found.dwg" }),
    ).rejects.toBeInstanceOf(MiaotuPluginError);

    await expect(
      byName
        .get("cad_render")!
        .execute({ file: "/tmp/gpu-fail.dwg", out: "/tmp/o.png" }),
    ).rejects.toMatchObject({ code: "GPU_UNAVAILABLE" });
  });
});
