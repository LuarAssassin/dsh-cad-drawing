import type {
  ContentBlock,
  DshJobSpec,
  DshPluginContext,
  DshToolDefinition,
} from "../src/shared/types.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DesktopAppManager } from "../src/host/bootstrap/desktop-app.ts";
import { CadSessionCoordinator } from "../src/host/bridge/session-coordinator.ts";
import { CliRunner } from "../src/host/kernel/cli-runner.ts";
import { CAD_TOOL_NAMES, createMiaotuTools } from "../src/host/tools/index.ts";
import { validateWhitelistSchema } from "../src/shared/schema-whitelist.ts";
import {
  DEFAULT_PLUGIN_SETTINGS,
  MIAOTU_INSTALL_URL,
  MiaotuPluginError,
} from "../src/shared/types.ts";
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
  withAttachments?: boolean;
  fontDirs?: string[];
  maxOutputBytes?: number;
}) {
  const launchedUris: string[] = [];
  const savedImageNames: string[] = [];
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
    env: { ...process.env, MOCK_PREVIEW_DATA: TINY_PNG_BASE64 },
  });

  const desktopAppManager = new DesktopAppManager({
    platform: "darwin",
    existsSyncFn: () => Boolean(options?.installedDesktop),
    launchUriFn: async (uri) => {
      launchedUris.push(uri);
    },
  });

  const ctx: DshPluginContext = {
    ...(options?.withJobs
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
      : {}),
    ...(options?.withAttachments
      ? {
          attachments: {
            async saveImages(inputs) {
              return inputs.map((inp, idx) => {
                savedImageNames.push(inp.name ?? `img-${idx}.png`);
                return {
                  attachmentId: `att-${idx + 1}`,
                  mediaType: "image/png" as const,
                  bytes: inp.data.byteLength,
                  width: 1,
                  height: 1,
                  name: inp.name,
                };
              });
            },
          },
        }
      : {}),
  };

  const coordinator = new CadSessionCoordinator();
  const tools = createMiaotuTools({
    ctx,
    dshHome: tempDir,
    coordinator,
    cliRunner,
    desktopAppManager,
    getSettings: () => ({
      ...DEFAULT_PLUGIN_SETTINGS,
      fontDirs: options?.fontDirs ?? [],
    }),
  });

  const byName = new Map<string, DshToolDefinition>(
    tools.map((tool) => [tool.name, tool]),
  );

  return {
    tools,
    byName,
    coordinator,
    launchedUris,
    savedImageNames,
    startedJobs,
  };
}

describe("dsh-cad-drawing v2 6 vertical cad_* tools & whitelist JSON Schema", () => {
  it("registers all 6 vertical cad_* tools with whitelisted JSON Schemas and zero 'offline' claims", () => {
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

  it("executes cad_inspect, cad_query (sheets/layers/texts/blocks/entities), cad_annotate, and cad_audit", async () => {
    const { byName } = buildFixture({
      fontDirs: ["/fonts/shx", "/fonts/ttf"],
      withAttachments: true,
    });

    const inspectTool = byName.get("cad_inspect")!;
    const inspectOut = (await inspectTool.execute({
      file: "/tmp/missing-xref.dwg",
    })) as Record<string, unknown>;
    expect(inspectOut.entity_count).toBe(128420);
    const inspectMeta = inspectTool.output.presentationMeta!(
      { file: "/tmp/missing-xref.dwg" },
      inspectOut,
    );
    expect(inspectMeta.warning).toEqual({
      missingXrefs: ["GRID_BASE.dwg"],
      missingFontCount: 0,
      truncated: false,
    });
    const inspectText = firstText(
      inspectTool.output.render({ file: "/tmp/missing-xref.dwg" }, inspectOut),
    );
    expect(inspectText).toContain("GRID_BASE.dwg");
    expect(inspectText).toContain("World bounds:");

    const queryTool = byName.get("cad_query")!;
    const sheetsOut = (await queryTool.execute({
      file: "/tmp/plan.dwg",
      select: "sheets",
    })) as { sheets: unknown[] };
    expect(sheetsOut.sheets).toHaveLength(1);
    expect(
      firstText(queryTool.output.render({ file: "/tmp/plan.dwg" }, sheetsOut)),
    ).toContain("#0 | title=");

    const layersOut = (await queryTool.execute({
      file: "/tmp/plan.dwg",
      select: "layers",
      onlyVisible: true,
    })) as { layers: Array<{ name: string; total_length: number }> };
    expect(layersOut.layers[0]?.total_length).toBe(1425.5);

    const searchOut = (await queryTool.execute({
      file: "/tmp/plan.dwg",
      select: "texts",
      query: "FM1021",
      layers: ["A-DOOR"],
      sheet: 0,
      limit: 20,
    })) as { total_matches: number };
    expect(searchOut.total_matches).toBe(2);

    const blocksOut = (await queryTool.execute({
      file: "/tmp/plan.dwg",
      select: "blocks",
      includeInstances: true,
    })) as { instances?: unknown[] };
    expect(blocksOut.instances).toHaveLength(1);

    const entitiesOut = (await queryTool.execute({
      file: "/tmp/plan.dwg",
      select: "entities",
      handles: ["3F9A"],
      bbox: [0, 0, 8400, 4200],
      nearTextRadius: 500,
    })) as { total_length: number };
    expect(entitiesOut.total_length).toBe(620.5);

    const realDwg = path.join(tempDir, "annotated.dwg");
    fs.writeFileSync(realDwg, "AC1032", "utf8");
    const annotateTool = byName.get("cad_annotate")!;
    const annOut = (await annotateTool.execute({
      file: realDwg,
      marks: [{ kind: "cloud", a: [10, 20], b: [300, 200] }],
    })) as { total_annotations: number; index_path: string };
    expect(annOut.total_annotations).toBe(1);
    expect(fs.existsSync(annOut.index_path)).toBe(true);

    const auditTool = byName.get("cad_audit")!;
    const diffPngPath = path.join(tempDir, "diff.png");
    const auditOut = (await auditTool.execute({
      baseFile: "/tmp/v1.dwg",
      revisedFile: realDwg,
      alignSheets: true,
      renderOut: diffPngPath,
      focusDiff: true,
      issues: [
        {
          severity: "warning",
          kind: "CLEARANCE",
          summary: "净距不足 300mm",
          handles: ["3F9A"],
        },
      ],
    })) as {
      diff: { added_segments: number; render_path: string };
      open_issue_count: number;
      image_attachment: { attachmentId: string } | null;
    };
    expect(auditOut.diff.added_segments).toBe(18);
    expect(auditOut.diff.render_path).toBe(diffPngPath);
    expect(auditOut.open_issue_count).toBe(1);
    expect(auditOut.image_attachment?.attachmentId).toBe("att-1");
    const auditBlocks = auditTool.output.render({}, auditOut);
    expect(auditBlocks.some((b) => b.type === "image")).toBe(true);
  });

  it("executes cad_export (render with image attachment, pdf, table, batch) and cad_viewer desktop companion", async () => {
    const { byName, launchedUris, savedImageNames, startedJobs } = buildFixture(
      {
        installedDesktop: true,
        withJobs: true,
        withAttachments: true,
      },
    );

    const exportTool = byName.get("cad_export")!;
    const renderOut = (await exportTool.execute({
      kind: "render",
      file: "/tmp/plan.dwg",
      handle: "3F9A",
      padRatio: 0.35,
    })) as {
      width: number;
      out_path: string;
      image_attachment: { attachmentId: string } | null;
    };
    expect(renderOut.width).toBe(1600);
    expect(renderOut.out_path).toContain(".png");
    expect(renderOut.image_attachment?.attachmentId).toBe("att-1");
    expect(savedImageNames.length).toBe(1);
    expect(
      exportTool.output.render({}, renderOut).some((b) => b.type === "image"),
    ).toBe(true);

    const pdfOut = (await exportTool.execute({
      kind: "pdf",
      file: "/tmp/plan.dwg",
      out: path.join(tempDir, "review.pdf"),
      mode: "sheets",
    })) as { raster_images: number; pages: number };
    expect(pdfOut.raster_images).toBe(0);
    expect(pdfOut.pages).toBe(3);

    const tablePath = path.join(tempDir, "takeoff.xlsx");
    const tableOut = (await exportTool.execute({
      kind: "table",
      records: [{ group: "MEP", length: 142.5 }],
      out: tablePath,
      format: "xlsx",
    })) as { record_count: number; totals: Record<string, number> };
    expect(tableOut.record_count).toBe(1);
    expect(tableOut.totals.length).toBe(142.5);
    expect(fs.existsSync(tablePath)).toBe(true);

    const bgBatch = (await exportTool.execute({
      kind: "batch",
      targets: ["/tmp/project"],
      batchAction: "inspect",
      runInBackground: true,
    })) as { job_id: string; succeeded: number; total_files: number };
    expect(bgBatch.job_id).toBe("cad-job-1");
    expect(bgBatch.total_files).toBe(1);
    expect(bgBatch.succeeded).toBe(0);
    expect(await startedJobs[0]!.spec.done).toMatchObject({
      status: "completed",
    });

    const fgBatch = (await exportTool.execute({
      kind: "batch",
      targets: ["/tmp/project"],
      batchAction: "inspect",
    })) as { job_id: string | null; succeeded: number };
    expect(fgBatch.job_id).toBeNull();
    expect(fgBatch.succeeded).toBe(3);

    const viewerTool = byName.get("cad_viewer")!;
    const openOk = (await viewerTool.execute({
      file: "/tmp/plan.dwg",
      layout: "Model",
      sheet: 0,
      handle: "3f9a",
      highlights: [{ name: "孔位核查", color: "#ef4444", handles: ["3f9a"] }],
      openDesktop: true,
    })) as {
      highlights: Array<{
        name: string;
        bounds: {
          min_x: number;
          min_y: number;
          max_x: number;
          max_y: number;
        } | null;
      }>;
      desktop_companion: { installed: boolean; launched: boolean; uri: string };
    };
    expect(openOk.highlights[0]?.name).toBe("孔位核查");
    expect(openOk.highlights[0]?.bounds).not.toBeNull();
    expect(openOk.desktop_companion.installed).toBe(true);
    expect(openOk.desktop_companion.launched).toBe(true);
    expect(openOk.desktop_companion.uri).toContain("miaotu://open?");
    expect(openOk.desktop_companion.uri).toContain("handle=3F9A");
    expect(launchedUris).toEqual([openOk.desktop_companion.uri]);

    const uninstalled = buildFixture({ installedDesktop: false });
    const openMissing = (await uninstalled.byName.get("cad_viewer")!.execute({
      file: "/tmp/plan.dwg",
      openDesktop: true,
    })) as {
      desktop_companion: { installed: boolean; installUrl: string };
    };
    expect(openMissing.desktop_companion.installed).toBe(false);
    expect(openMissing.desktop_companion.installUrl).toBe(MIAOTU_INSTALL_URL);
  });

  it("rejects malformed Zod args, missing file when no drawing is open, unsafe deep links, and terminates hanging CLI", async () => {
    const { byName } = buildFixture({
      installedDesktop: true,
      maxOutputBytes: 4096,
    });

    await expect(byName.get("cad_inspect")!.execute({})).rejects.toMatchObject({
      code: "INVALID_ARGS",
    });

    await expect(
      byName.get("cad_query")!.execute({
        file: "/tmp/a.dwg",
        select: "texts",
        query: "x",
        limit: 9999,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName
        .get("cad_query")!
        .execute({ file: "/tmp/a.dwg", bbox: [10, 0, 5, 10] }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName.get("cad_export")!.execute({
        kind: "batch",
        targets: ["/tmp/a"],
        batchAction: "search",
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGS" });

    await expect(
      byName.get("cad_viewer")!.execute({
        file: "https://evil.example/a.dwg",
        openDesktop: true,
      }),
    ).rejects.toMatchObject({ code: "UNSAFE_DEEP_LINK" });

    await expect(
      byName.get("cad_viewer")!.execute({
        file: "/tmp/../etc/passwd",
        openDesktop: true,
      }),
    ).rejects.toMatchObject({ code: "UNSAFE_DEEP_LINK" });

    const preAborted = new AbortController();
    preAborted.abort("user-cancel");
    await expect(
      byName
        .get("cad_inspect")!
        .execute({ file: "/tmp/hang.dwg" }, { signal: preAborted.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });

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
      byName.get("cad_export")!.execute({
        kind: "render",
        file: "/tmp/gpu-fail.dwg",
        out: path.join(tempDir, "o.png"),
      }),
    ).rejects.toMatchObject({ code: "GPU_UNAVAILABLE" });
  });
});
