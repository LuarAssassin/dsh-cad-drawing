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
import {
  createMiaotuTools,
  MIAOTU_TOOL_NAMES,
} from "../src/host/tools/index.ts";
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
            return { id: `miaotu-job-${startedJobs.length}` };
          },
        },
      }
    : {};

  const tools = createMiaotuTools({
    ctx,
    cliRunner,
    desktopAppManager,
    getSettings: () => ({
      ...DEFAULT_PLUGIN_SETTINGS,
      fontDirs: options?.fontDirs ?? [],
    }),
    onPreviewArtifact: (artifact) => recordedPreviews.push(artifact),
  });

  const byName = new Map<string, DshToolDefinition>(
    tools.map((tool) => [tool.name, tool]),
  );

  return { tools, byName, launchedUris, recordedPreviews, startedJobs };
}

describe("dsh-miaotu 12 tools & whitelist JSON Schema", () => {
  it("registers all 12 tools with strictly whitelisted JSON Schemas", () => {
    const { tools } = buildFixture();
    expect(tools.map((t) => t.name)).toEqual([...MIAOTU_TOOL_NAMES]);
    for (const tool of tools) {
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

  it("executes read tools 1-7 with font-dir injection and presentationMeta", async () => {
    const { byName, recordedPreviews } = buildFixture({
      fontDirs: ["/fonts/shx", "/fonts/ttf"],
    });

    const inspectOut = (await byName.get("miaotu_inspect")!.execute({
      file: "/tmp/missing-xref.dwg",
    })) as Record<string, unknown>;
    expect(inspectOut.entity_count).toBe(128420);
    expect(inspectOut.font_dirs_received).toEqual(["/fonts/shx", "/fonts/ttf"]);
    const inspectMeta = byName.get("miaotu_inspect")!.output.presentationMeta!(
      { file: "/tmp/missing-xref.dwg" },
      inspectOut,
    );
    expect(inspectMeta.warning).toEqual({
      missingXrefs: ["GRID_BASE.dwg"],
      missingFontCount: 0,
      truncated: false,
    });
    expect(
      byName
        .get("miaotu_inspect")!
        .output.render({ file: "/tmp/missing-xref.dwg" }, inspectOut)[0]?.text,
    ).toContain("missing 1 Xref");

    const sheetsOut = (await byName.get("miaotu_sheets")!.execute({
      file: "/tmp/plan.dwg",
    })) as { sheets: unknown[] };
    expect(sheetsOut.sheets).toHaveLength(1);

    const layersOut = (await byName.get("miaotu_layers")!.execute({
      file: "/tmp/plan.dwg",
      onlyVisible: true,
    })) as { layers: Array<{ total_length: number }> };
    expect(layersOut.layers[0]?.total_length).toBe(1425.5);

    const searchOut = (await byName.get("miaotu_search")!.execute({
      file: "/tmp/plan.dwg",
      query: "FM1021",
      regex: false,
      layers: ["A-DOOR"],
      sheet: 0,
      offset: 0,
      limit: 20,
    })) as { total_matches: number };
    expect(searchOut.total_matches).toBe(2);

    const blocksOut = (await byName.get("miaotu_blocks")!.execute({
      file: "/tmp/plan.dwg",
      includeInstances: true,
    })) as { instances?: unknown[] };
    expect(blocksOut.instances).toHaveLength(1);

    const queryOut = (await byName.get("miaotu_query")!.execute({
      file: "/tmp/plan.dwg",
      handles: ["3F9A"],
      bbox: [0, 0, 8400, 4200],
      nearTextRadius: 500,
    })) as { total_length: number };
    expect(queryOut.total_length).toBe(620.5);

    const diffOut = (await byName.get("miaotu_diff")!.execute({
      baseFile: "/tmp/v1.dwg",
      revisedFile: "/tmp/v2.dwg",
      alignSheets: true,
      renderOut: "/tmp/diff.png",
      focusDiff: true,
    })) as { added_segments: number; render_path: string };
    expect(diffOut.added_segments).toBe(18);
    expect(diffOut.render_path).toBe("/tmp/diff.png");
    expect(recordedPreviews.at(-1)?.kind).toBe("diff");
  });

  it("executes render, export_pdf, export_table, batch (bg + fg), and open", async () => {
    const { byName, recordedPreviews, launchedUris, startedJobs } =
      buildFixture({
        installedDesktop: true,
        withJobs: true,
      });

    const renderOut = (await byName.get("miaotu_render")!.execute({
      file: "/tmp/plan.dwg",
      out: "/tmp/crop.png",
      handle: "3F9A",
      padRatio: 0.35,
    })) as { width: number };
    expect(renderOut.width).toBe(1600);
    expect(recordedPreviews.some((p) => p.kind === "render")).toBe(true);

    const pdfOut = (await byName.get("miaotu_export_pdf")!.execute({
      file: "/tmp/plan.dwg",
      out: "/tmp/review.pdf",
      mode: "sheets",
    })) as { raster_images: number; pages: number };
    expect(pdfOut.raster_images).toBe(0);
    expect(pdfOut.pages).toBe(3);
    expect(recordedPreviews.some((p) => p.kind === "pdf")).toBe(true);

    const tableOut = (await byName.get("miaotu_export_table")!.execute({
      records: [{ group: "MEP", length: 142.5 }],
      out: "/tmp/takeoff.xlsx",
      format: "xlsx",
    })) as { record_count: number };
    expect(tableOut.record_count).toBe(5);

    const bgBatch = (await byName.get("miaotu_batch")!.execute({
      targets: ["/tmp/project"],
      action: "inspect",
      runInBackground: true,
    })) as { mode: string; jobId: string };
    expect(bgBatch.mode).toBe("background");
    expect(bgBatch.jobId).toBe("miaotu-job-1");
    await startedJobs[0]!.spec.done;
    expect(startedJobs[0]!.chunks.join("")).toContain('"succeeded":3');

    const fgFixture = buildFixture({ withJobs: false });
    const fgBatch = (await fgFixture.byName.get("miaotu_batch")!.execute({
      targets: ["/tmp/project"],
      action: "inspect",
      runInBackground: true,
    })) as { mode: string; succeeded: number };
    expect(fgBatch.mode).toBe("foreground");
    expect(fgBatch.succeeded).toBe(3);

    const openOk = (await byName.get("miaotu_open")!.execute({
      path: "/tmp/plan.dwg",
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
    const openMissing = (await uninstalled.byName.get("miaotu_open")!.execute({
      path: "/tmp/plan.dwg",
    })) as { installed: boolean; installUrl: string };
    expect(openMissing.installed).toBe(false);
    expect(openMissing.installUrl).toBe(MIAOTU_INSTALL_URL);
  });

  it("rejects malformed Zod args and unsafe deep link paths", async () => {
    const { byName } = buildFixture({ installedDesktop: true });

    await expect(
      byName
        .get("miaotu_search")!
        .execute({ file: "/tmp/a.dwg", query: "x", limit: 999 }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName
        .get("miaotu_query")!
        .execute({ file: "/tmp/a.dwg", bbox: [10, 0, 5, 10] }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName
        .get("miaotu_batch")!
        .execute({ targets: ["/tmp/a"], action: "search" }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName
        .get("miaotu_open")!
        .execute({ path: "https://evil.example/a.dwg" }),
    ).rejects.toMatchObject({ code: "UNSAFE_DEEP_LINK" });

    await expect(
      byName.get("miaotu_open")!.execute({ path: "/tmp/../etc/passwd" }),
    ).rejects.toMatchObject({ code: "UNSAFE_DEEP_LINK" });

    await expect(
      byName
        .get("miaotu_open")!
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
        .get("miaotu_inspect")!
        .execute({ file: "/tmp/hang.dwg" }, { signal: ac.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(Date.now() - start).toBeLessThan(3000);

    await expect(
      byName.get("miaotu_inspect")!.execute({ file: "/tmp/huge.dwg" }),
    ).rejects.toMatchObject({ code: "CLI_OUTPUT_TOO_LARGE" });

    await expect(
      byName.get("miaotu_inspect")!.execute({ file: "/tmp/not-found.dwg" }),
    ).rejects.toBeInstanceOf(MiaotuPluginError);

    await expect(
      byName
        .get("miaotu_render")!
        .execute({ file: "/tmp/gpu-fail.dwg", out: "/tmp/o.png" }),
    ).rejects.toMatchObject({ code: "GPU_UNAVAILABLE" });
  });
});
