import type { DshPluginContext, DshToolDefinition } from "../src/index.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createMiaotuPlugin,
  expandHomePath,
  resolveDesktopTargetPath,
  resolvePathWithCwd,
} from "../src/index.ts";
import { MOCK_CLI_SCRIPT } from "./helpers/mock-cli.ts";
import { RecordingCliRunner } from "./helpers/recording-cli.ts";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
let tempRoot = "";
let workspaceCwd = "";
let mockCliPath = "";

beforeAll(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-cad-cwd-"));
  mockCliPath = path.join(tempRoot, "mock-miaotu-cli.mjs");
  fs.writeFileSync(mockCliPath, MOCK_CLI_SCRIPT, "utf8");
  fs.chmodSync(mockCliPath, 0o755);
  workspaceCwd = path.join(
    tempRoot,
    "下载",
    "转流数部杨林-CAD图纸-姚状-2026.6.25",
  );
  fs.mkdirSync(workspaceCwd, { recursive: true });
});

afterAll(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("session workingDirectory relative path resolution across all 13 cad_* tools", () => {
  it("expands home paths and preserves scheme URIs and parent traversal guards", () => {
    expect(expandHomePath("~/drawings/a.dwg")).toBe(
      path.join(os.homedir(), "drawings/a.dwg"),
    );
    expect(resolvePathWithCwd("8TBC.090.A350015.2_1.DWG", workspaceCwd)).toBe(
      path.join(workspaceCwd, "8TBC.090.A350015.2_1.DWG"),
    );
    expect(resolvePathWithCwd("https://evil.example/a.dwg", workspaceCwd)).toBe(
      "https://evil.example/a.dwg",
    );
    expect(
      resolveDesktopTargetPath("8TBC.090.A350015.2_1.DWG", workspaceCwd),
    ).toBe(path.join(workspaceCwd, "8TBC.090.A350015.2_1.DWG"));
    expect(resolveDesktopTargetPath("../etc/passwd", workspaceCwd)).toBe(
      "../etc/passwd",
    );
  });

  it("resolves relative paths against injected workingDirectory, session header, sessions service, and host target", async () => {
    expect(workspaceCwd).not.toBe(process.cwd());
    const launchedUris: string[] = [];
    let currentWorkingDir = workspaceCwd;
    const toolsByName = new Map<string, DshToolDefinition>();

    const injectedState: { unload?: () => void } = {};
    const ctx: DshPluginContext = {
      dshHomePath: () => tempRoot,
      workingDirectory: {
        ensure: () => Promise.resolve(currentWorkingDir),
        get: () => currentWorkingDir,
      },
      sessions: {
        get: (sid) =>
          sid === "sess-header-only"
            ? { id: sid, header: { cwd: path.join(tempRoot, "header-ws") } }
            : undefined,
      },
      tools: {
        register(def) {
          toolsByName.set(def.name, def);
        },
      },
      inject(deps, cb) {
        if (deps[0] === "workingDirectory") {
          const off = cb(ctx);
          if (typeof off === "function") injectedState.unload = off;
          return off;
        }
        if (deps[0] === "tools") {
          return cb(ctx);
        }
      },
    };

    const plugin = createMiaotuPlugin(ctx, {
      dshHome: tempRoot,
      env: { ...process.env, MOCK_PREVIEW_DATA: TINY_PNG_BASE64 },
      initialConfig: { customBinaryPath: mockCliPath },
      desktopOptions: {
        existsSyncFn: () => true,
        launchUriFn: (uri) => {
          launchedUris.push(uri);
          return Promise.resolve();
        },
      },
    });
    const recorder = new RecordingCliRunner();
    Object.assign(plugin.cliRunner, {
      runJson: recorder.runJson.bind(recorder),
    });
    const call = (name: string, input: unknown, exec: object) =>
      toolsByName.get(name)!.execute(input, exec);

    const acpAgent = {
      id: "bae6fa78",
      session: { id: "bae6fa78", header: { cwd: workspaceCwd } },
    };
    const relDwg = "8TBC.090.A350015.2_1.DWG";
    const expectedDwg = path.join(workspaceCwd, relDwg);

    const inspectOut = (await call(
      "cad_inspect",
      { file: relDwg },
      { agent: acpAgent },
    )) as { file: string };
    expect(inspectOut.file).toBe(expectedDwg);
    expect(recorder.calls.at(-1)).toEqual({
      args: ["inspect", expectedDwg],
      cwd: workspaceCwd,
    });

    for (const [toolName, extra] of [
      ["cad_sheets", {}],
      ["cad_layers", { onlyVisible: true }],
      ["cad_search", { query: "DN25" }],
      ["cad_blocks", { includeInstances: true }],
      ["cad_query", { kinds: ["LINE"] }],
    ] as const) {
      const out = (await call(
        toolName,
        { file: relDwg, ...extra },
        { agent: acpAgent },
      )) as { source_file: string };
      expect(out.source_file).toBe(expectedDwg);
      expect(recorder.calls.at(-1)?.cwd).toBe(workspaceCwd);
    }

    const diffOut = (await call(
      "cad_diff",
      { baseFile: "v1/b.dwg", revisedFile: "v2/r.dwg", renderOut: "o/d.png" },
      { agent: acpAgent },
    )) as { base_file: string; revised_file: string; render_path: string };
    expect(diffOut.base_file).toBe(path.join(workspaceCwd, "v1/b.dwg"));
    expect(diffOut.revised_file).toBe(path.join(workspaceCwd, "v2/r.dwg"));
    expect(diffOut.render_path).toBe(path.join(workspaceCwd, "o/d.png"));

    const renderRes = (await call(
      "cad_render",
      {
        file: relDwg,
        out: "renders/s0.png",
        marks: [{ kind: "text", a: [10, 20], text: "Check" }],
      },
      { agent: acpAgent },
    )) as { out_path: string; entity_count: number };
    expect(renderRes.out_path).toBe(path.join(workspaceCwd, "renders/s0.png"));
    expect(renderRes.entity_count).toBe(43);

    const relMarksFile = path.join(workspaceCwd, "marks", "r.json");
    fs.mkdirSync(path.dirname(relMarksFile), { recursive: true });
    fs.writeFileSync(
      relMarksFile,
      JSON.stringify([{ kind: "cloud", a: [0, 0], b: [100, 80] }]),
      "utf8",
    );
    await call(
      "cad_export_pdf",
      { file: relDwg, out: "exp/r.pdf", markupJson: "marks/r.json" },
      { agent: acpAgent },
    );
    expect(recorder.calls.at(-1)?.args).toContain(
      path.join(workspaceCwd, "exp/r.pdf"),
    );
    expect(recorder.calls.at(-1)?.args).toContain("--markup-json");

    const relTableInput = path.join(workspaceCwd, "tables", "raw.json");
    fs.mkdirSync(path.dirname(relTableInput), { recursive: true });
    fs.writeFileSync(
      relTableInput,
      JSON.stringify([{ category: "导线夹", item: "Φ22孔", count: 15 }]),
      "utf8",
    );
    const tableRes = (await call(
      "cad_export_table",
      { inputJson: "tables/raw.json", out: "exp/bom.xlsx" },
      { agent: acpAgent },
    )) as {
      out_path: string;
      record_count: number;
      totals: Record<string, number>;
    };
    expect(tableRes.out_path).toBe(path.join(workspaceCwd, "exp/bom.xlsx"));
    expect(fs.existsSync(path.join(workspaceCwd, "exp/bom.xlsx"))).toBe(true);
    expect(tableRes.record_count).toBe(1);
    expect(tableRes.totals.count).toBe(15);

    await call(
      "cad_batch",
      { targets: [".", "sub"], action: "export-pdf", outDir: "pdfs" },
      { agent: acpAgent },
    );
    expect(recorder.calls.at(-1)?.args).toEqual([
      "batch",
      workspaceCwd,
      path.join(workspaceCwd, "sub"),
      "--action",
      "export-pdf",
      "--out-dir",
      path.join(workspaceCwd, "pdfs"),
      "--color",
      "paper",
    ]);

    const viewerRes = (await call(
      "cad_viewer",
      { file: relDwg },
      { agent: acpAgent },
    )) as { file: string };
    expect(viewerRes.file).toBe(expectedDwg);

    const desktopRes = (await call(
      "cad_open_desktop",
      { file: relDwg },
      { agent: acpAgent },
    )) as { launched: boolean; source_path: string };
    expect(desktopRes.launched).toBe(true);
    expect(desktopRes.source_path).toBe(expectedDwg);
    expect(launchedUris).toHaveLength(1);

    await expect(
      call("cad_open_desktop", { path: "../etc/passwd" }, { agent: acpAgent }),
    ).rejects.toMatchObject({ code: "UNSAFE_DEEP_LINK" });

    currentWorkingDir = path.join(tempRoot, "moved-workspace");
    const moved = (await call(
      "cad_inspect",
      { file: "next.dwg" },
      { agent: acpAgent },
    )) as { file: string };
    expect(moved.file).toBe(path.join(currentWorkingDir, "next.dwg"));

    const hostOut = (await call(
      "cad_inspect",
      { file: "remote.dwg" },
      { agent: acpAgent, host: { id: "h1", cwd: "/srv/cad-work" } },
    )) as { file: string };
    expect(hostOut.file).toBe(path.resolve("/srv/cad-work", "remote.dwg"));

    injectedState.unload?.();
    ctx.workingDirectory = undefined;
    const headerOut = (await call(
      "cad_inspect",
      { file: "header.dwg" },
      { sessionId: "sess-header-only" },
    )) as { file: string };
    expect(headerOut.file).toBe(path.join(tempRoot, "header-ws", "header.dwg"));

    await plugin.dispose();
  });
});
