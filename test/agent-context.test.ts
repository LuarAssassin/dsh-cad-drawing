import type {
  DshPluginContext,
  DshPromptContext,
  DshPromptSection,
  DshToolDefinition,
} from "../src/index.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CAD_PROMPT_CONTEXT_NAME,
  CAD_PROMPT_SECTION_NAME,
  CAD_TOOL_NAMES,
  createMiaotuPlugin,
  parseDshFileResourceAddress,
} from "../src/index.ts";
import { MOCK_CLI_SCRIPT } from "./helpers/mock-cli.ts";

let tempDir = "";
let mockCliPath = "";

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-cad-context-"));
  mockCliPath = path.join(tempDir, "mock-miaotu-cli.mjs");
  fs.writeFileSync(mockCliPath, MOCK_CLI_SCRIPT, "utf8");
  fs.chmodSync(mockCliPath, 0o755);
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function createScopedHostHarness() {
  const directTools: DshToolDefinition[] = [];
  const sections: DshPromptSection[] = [];
  const contexts: DshPromptContext[] = [];

  const ctx: DshPluginContext = {
    dshHomePath: () => tempDir,
    tools: {
      register(def) {
        directTools.push(def);
        return () => {
          const idx = directTools.indexOf(def);
          if (idx >= 0) directTools.splice(idx, 1);
        };
      },
    },
    systemPrompt: {
      getSectionOrder: () => 3000,
      getContextOrder: () => 210,
      section(sec) {
        sections.push(sec);
        return () => {
          const idx = sections.indexOf(sec);
          if (idx >= 0) sections.splice(idx, 1);
        };
      },
      context(c) {
        contexts.push(c);
        return () => {
          const idx = contexts.indexOf(c);
          if (idx >= 0) contexts.splice(idx, 1);
        };
      },
    },
  };

  return { ctx, directTools, sections, contexts };
}

describe("first-principles Agent context, upfront ACP-compatible tool catalog, and sidebar viewer sync", () => {
  it("extracts sessionId from session-scoped DSH file resource addresses", () => {
    const parsed = parseDshFileResourceAddress(
      "dsh-resource://file/session/sess-42//Users/eng/plan%20A.dwg",
    );
    expect(parsed).toEqual({
      path: "/Users/eng/plan A.dwg",
      isRemoteHost: false,
      sessionId: "sess-42",
    });
  });

  it("injects anti-CUA system prompt section and dynamic session-scoped active drawing context", async () => {
    const harness = createScopedHostHarness();
    const plugin = createMiaotuPlugin(harness.ctx, {
      dshHome: tempDir,
      initialConfig: { customBinaryPath: mockCliPath },
      desktopOptions: { existsSyncFn: () => false },
    });

    const sec = harness.sections.find(
      (s) => s.name === CAD_PROMPT_SECTION_NAME,
    );
    expect(sec).toBeDefined();
    expect(sec?.order).toBe(3050);
    expect(sec?.interpolate).toBe(false);
    const secText = typeof sec?.text === "string" ? sec.text : "";
    expect(secText).toContain("cad_viewer");
    expect(secText).toContain("NEVER use `cua`");
    expect(secText).toContain("session working directory");

    const dynCtx = harness.contexts.find(
      (c) => c.name === CAD_PROMPT_CONTEXT_NAME,
    );
    expect(dynCtx).toBeDefined();
    expect(dynCtx?.order).toBe(215);
    expect(dynCtx?.interpolate).toBe(false);

    const resolveCtxText = (sessionId: string) =>
      typeof dynCtx?.text === "function"
        ? dynCtx.text({ session: { id: sessionId } })
        : "";

    expect(resolveCtxText("sess-A")).toBe("");

    await plugin.rpc.syncViewerState?.({
      sessionId: "sess-A",
      open: true,
      filePath: "/workspace/floor-1.dwg",
      layout: "Model",
      activeSheet: 0,
      sheetTitle: "首层平面图",
      units: "mm",
      theme: "dark",
      entityCount: 5420,
      layerCount: 28,
      hiddenLayers: ["AXIS"],
      visibleBbox: [0, 0, 12000, 8400],
      marksCount: 2,
    });

    const activeText = resolveCtxText("sess-A");
    expect(activeText).toContain('"/workspace/floor-1.dwg"');
    expect(activeText).toContain('sheet #0 ("首层平面图")');
    expect(activeText).toContain("hidden: AXIS");
    expect(activeText).toContain("[0, 0, 12000, 8400]");
    expect(resolveCtxText("sess-B")).toBe("");

    await plugin.rpc.syncViewerState?.({
      sessionId: "sess-A",
      open: false,
      filePath: null,
    });
    expect(resolveCtxText("sess-A")).toBe("");

    await plugin.dispose();
  });

  it("registers all 13 cad_* tools upfront for ACP initial snapshot compatibility within eager schema budget", async () => {
    const harness = createScopedHostHarness();
    const plugin = createMiaotuPlugin(harness.ctx, {
      dshHome: tempDir,
      initialConfig: { customBinaryPath: mockCliPath },
      desktopOptions: { existsSyncFn: () => false },
    });

    expect(harness.directTools.map((t) => t.name)).toEqual([...CAD_TOOL_NAMES]);

    const mcpCatalog = harness.directTools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: { ...t.parameters, type: "object" },
    }));
    const serializedBytes = Buffer.byteLength(JSON.stringify(mcpCatalog));
    expect(serializedBytes).toBeLessThan(32 * 1024);

    const viewerAgent = { session: { id: "sess-viewer" } };
    await plugin.rpc.syncViewerState?.({
      sessionId: "sess-viewer",
      open: true,
      filePath: "/tmp/plan.dwg",
      layout: "Model",
    });

    const inspectTool = plugin.tools.find((t) => t.name === "cad_inspect")!;
    const inspectViaActive = (await inspectTool.execute(
      {},
      { agent: viewerAgent, sessionId: "sess-viewer" },
    )) as { entity_count: number };
    expect(inspectViaActive.entity_count).toBe(128420);

    const sheetsTool = plugin.tools.find((t) => t.name === "cad_sheets")!;
    const sheetsViaActive = (await sheetsTool.execute(
      {},
      { agent: viewerAgent, sessionId: "sess-viewer" },
    )) as { source_file: string };
    expect(sheetsViaActive.source_file).toBe("/tmp/plan.dwg");

    const layersTool = plugin.tools.find((t) => t.name === "cad_layers")!;
    const layersViaActive = (await layersTool.execute(
      {},
      { agent: viewerAgent, sessionId: "sess-viewer" },
    )) as { source_file: string };
    expect(layersViaActive.source_file).toBe("/tmp/plan.dwg");

    await plugin.dispose();
    expect(harness.directTools).toHaveLength(0);
  });

  it("exposes user redline markups and measurements in context and cad_viewer while preserving them across same-drawing viewer updates", async () => {
    const tinyPngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const harness = createScopedHostHarness();
    const plugin = createMiaotuPlugin(harness.ctx, {
      dshHome: tempDir,
      env: { ...process.env, MOCK_PREVIEW_DATA: tinyPngBase64 },
      initialConfig: { customBinaryPath: mockCliPath },
      desktopOptions: { existsSyncFn: () => false },
    });

    const dynCtx = harness.contexts.find(
      (c) => c.name === CAD_PROMPT_CONTEXT_NAME,
    );
    const resolveCtxText = (sessionId: string) =>
      typeof dynCtx?.text === "function"
        ? dynCtx.text({ session: { id: sessionId } })
        : "";

    await plugin.rpc.syncViewerState?.({
      sessionId: "sess-collab",
      open: true,
      filePath: "/tmp/plan.dwg",
      layout: "Model",
      units: "mm",
      marks: [
        { kind: "cloud", a: [5600, 7800], b: [1200, 3400] },
        { kind: "text", a: [2400, 5100], height: 250, text: "此处管线碰撞" },
      ],
      measurements: [
        {
          category: "框架梁",
          kind: "distance",
          value: 8400,
          segments: [8400],
          points: [
            [1200, 3400],
            [9600, 3400],
          ],
        },
        {
          category: "机房",
          kind: "area",
          value: 32500000,
          segments: [6500, 5000, 6500, 5000],
          points: [
            [0, 0],
            [6500, 0],
            [6500, 5000],
            [0, 5000],
          ],
          active: true,
        },
      ],
    });

    const ctxText = resolveCtxText("sess-collab");
    expect(ctxText).toContain("cloud bbox [1200, 3400, 5600, 7800]");
    expect(ctxText).toContain('text at [2400, 5100]: "此处管线碰撞"');
    expect(ctxText).toContain("[框架梁] distance=8400 mm");
    expect(ctxText).toContain("[机房 (active)] area=32500000 mm²");

    const viewerTool = plugin.tools.find((t) => t.name === "cad_viewer")!;
    const collabAgent = { session: { id: "sess-collab" } };
    const statusVal = await viewerTool.execute(
      {},
      { agent: collabAgent, sessionId: "sess-collab" },
    );
    const statusMeta = viewerTool.output.presentationMeta?.({}, statusVal);
    expect(statusMeta?.autoFocusSidebar).toBeFalsy();
    const statusRendered = viewerTool.output.render({}, statusVal)[0]?.text;
    expect(statusRendered).toContain("bbox=[1200, 3400, 5600, 7800]");
    expect(statusRendered).toContain("此处管线碰撞");
    expect(statusRendered).toContain("[机房 (active)] area=32500000 mm²");

    const refocusedVal = (await viewerTool.execute(
      { hideLayers: ["HATCH"] },
      { agent: collabAgent, sessionId: "sess-collab" },
    )) as {
      action: string;
      marks: unknown[];
      measurements: unknown[];
    };
    expect(refocusedVal.action).toBe("open");
    expect(refocusedVal.marks).toHaveLength(2);
    expect(refocusedVal.measurements).toHaveLength(2);
    const openMeta = viewerTool.output.presentationMeta?.(
      { hideLayers: ["HATCH"] },
      refocusedVal,
    );
    expect(openMeta?.autoFocusSidebar).toBe(true);

    await plugin.dispose();
  });
});
