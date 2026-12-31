import type {
  ContentBlock,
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
  buildDshFileResourceAddress,
  CAD_PROMPT_CONTEXT_NAME,
  CAD_PROMPT_SECTION_NAME,
  CAD_TOOL_NAMES,
  createMiaotuPlugin,
  parseDshFileResourceAddress,
} from "../src/index.ts";
import { MOCK_CLI_SCRIPT } from "./helpers/mock-cli.ts";

let tempDir = "";
let mockCliPath = "";

function firstText(blocks: readonly ContentBlock[]): string {
  const found = blocks.find((b) => b.type === "text" && "text" in b);
  return found && "text" in found && typeof found.text === "string"
    ? found.text
    : "";
}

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

describe("first-principles Agent context, 6-tool catalog, and bidirectional sidebar viewer sync", () => {
  it("round-trips session-scoped DSH file resource addresses cleanly", () => {
    const addr = buildDshFileResourceAddress(
      "/Users/eng/plan A.dwg",
      "sess-42",
    );
    const parsed = parseDshFileResourceAddress(addr);
    expect(parsed).toEqual({
      path: "/Users/eng/plan A.dwg",
      isRemoteHost: false,
      sessionId: "sess-42",
    });
  });

  it("injects anti-CUA system prompt section and dynamic session-scoped active drawing context with selected handles", async () => {
    const harness = createScopedHostHarness();
    const plugin = createMiaotuPlugin(harness.ctx, {
      dshHome: tempDir,
      initialConfig: { customBinaryPath: mockCliPath },
      desktopOptions: { existsSyncFn: () => false },
    });

    const sec = harness.sections.find(
      (s) => s.name === CAD_PROMPT_SECTION_NAME,
    );
    expect(sec?.order).toBe(3050);
    const secText = typeof sec?.text === "string" ? sec.text : "";
    expect(secText).toContain("cad_viewer");
    expect(secText).toContain("NEVER use `cua`");
    expect(secText).toContain(".dsh-cad/INDEX.md");

    const dynCtx = harness.contexts.find(
      (c) => c.name === CAD_PROMPT_CONTEXT_NAME,
    );
    const resolveCtxText = (sessionId: string) =>
      typeof dynCtx?.text === "function"
        ? dynCtx.text({ session: { id: sessionId } })
        : "";

    expect(resolveCtxText("sess-A")).toBe("");

    await plugin.rpc.syncSessionViewer({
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
      selectedHandles: ["3F9A", "4B12"],
      marksCount: 2,
    });

    const activeText = resolveCtxText("sess-A");
    expect(activeText).toContain('"/workspace/floor-1.dwg"');
    expect(activeText).toContain('sheet #0 ("首层平面图")');
    expect(activeText).toContain("hidden: AXIS");
    expect(activeText).toContain("[0, 0, 12000, 8400]");
    expect(activeText).toContain("User selected handles: [3F9A, 4B12]");
    expect(resolveCtxText("sess-B")).toBe("");

    await plugin.rpc.syncSessionViewer({
      sessionId: "sess-A",
      open: false,
      filePath: null,
    });
    expect(resolveCtxText("sess-A")).toBe("");

    await plugin.dispose();
  });

  it("registers all 6 cad_* tools upfront within compact schema budget and resolves active viewer file automatically", async () => {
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
    expect(serializedBytes).toBeLessThan(16 * 1024);

    const viewerAgent = { session: { id: "sess-viewer" } };
    await plugin.rpc.syncSessionViewer({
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

    const queryTool = plugin.tools.find((t) => t.name === "cad_query")!;
    const sheetsViaActive = (await queryTool.execute(
      { select: "sheets" },
      { agent: viewerAgent, sessionId: "sess-viewer" },
    )) as { source_file: string };
    expect(sheetsViaActive.source_file).toBe("/tmp/plan.dwg");

    await plugin.dispose();
    expect(harness.directTools).toHaveLength(0);
  });

  it("exposes user redline markups and measurements in context and bumps bridgeRevision on cad_viewer control calls", async () => {
    const harness = createScopedHostHarness();
    const plugin = createMiaotuPlugin(harness.ctx, {
      dshHome: tempDir,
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

    await plugin.rpc.syncSessionViewer({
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
    const statusRendered = firstText(viewerTool.output.render({}, statusVal));
    expect(statusRendered).toContain("此处管线碰撞");
    expect(statusRendered).toContain("[机房] area=32500000 mm²");

    const refocusedVal = (await viewerTool.execute(
      { hideLayers: ["HATCH"] },
      { agent: collabAgent, sessionId: "sess-collab" },
    )) as {
      action: string;
      bridge_revision: number;
      marks: unknown[];
      measurements: unknown[];
    };
    expect(refocusedVal.action).toBe("control");
    expect(refocusedVal.bridge_revision).toBe(1);
    expect(refocusedVal.marks).toHaveLength(2);
    expect(refocusedVal.measurements).toHaveLength(2);
    const openMeta = viewerTool.output.presentationMeta?.(
      { hideLayers: ["HATCH"] },
      refocusedVal,
    );
    expect(openMeta?.autoFocusSidebar).toBe(true);

    await plugin.dispose();
  });

  it("enforces 100% physical isolation between Human-UI Project ECHO lexicon and Agent-injected context", async () => {
    const forbiddenAgentTerms =
      /\b(?:echo|sonar|sounding|ping|miaotu)\b|鲸呐|回声|声呐|航标|深海|秒图/iu;
    const wsDir = fs.mkdtempSync(path.join(tempDir, "iso-ws-"));
    const dwgPath = path.join(wsDir, "A-101.dwg");
    fs.writeFileSync(dwgPath, "DUMMY-DWG", "utf8");

    const harness = createScopedHostHarness();
    const plugin = createMiaotuPlugin(harness.ctx, {
      dshHome: tempDir,
      initialConfig: { customBinaryPath: mockCliPath },
      desktopOptions: { existsSyncFn: () => false },
    });

    for (const tool of harness.directTools) {
      expect(tool.name).not.toMatch(forbiddenAgentTerms);
      expect(tool.description).not.toMatch(forbiddenAgentTerms);
      expect(JSON.stringify(tool.parameters)).not.toMatch(forbiddenAgentTerms);
      expect(JSON.stringify(tool.output.schema)).not.toMatch(
        forbiddenAgentTerms,
      );
    }

    for (const sec of harness.sections) {
      const text = typeof sec.text === "string" ? sec.text : "";
      expect(text).not.toMatch(forbiddenAgentTerms);
    }

    await plugin.rpc.syncSessionViewer({
      sessionId: "sess-iso",
      open: true,
      filePath: dwgPath,
      layout: "Model",
      units: "mm",
      selectedHandles: ["2F8A"],
    });
    const dynCtx = harness.contexts.find(
      (c) => c.name === CAD_PROMPT_CONTEXT_NAME,
    );
    const activeCtxText =
      typeof dynCtx?.text === "function"
        ? dynCtx.text({ session: { id: "sess-iso" } })
        : "";
    expect(activeCtxText).not.toMatch(forbiddenAgentTerms);

    const skillDoc = fs.readFileSync(
      path.resolve(import.meta.dirname, "../docs/SKILL.md"),
      "utf8",
    );
    expect(skillDoc).not.toMatch(forbiddenAgentTerms);

    const execCtx = {
      workingDirectory: wsDir,
      agent: { session: { id: "sess-iso", workingDirectory: wsDir } },
      sessionId: "sess-iso",
    };
    const inspectTool = plugin.tools.find((t) => t.name === "cad_inspect")!;
    const inspectOut = await inspectTool.execute({ file: dwgPath }, execCtx);
    expect(
      firstText(inspectTool.output.render({ file: dwgPath }, inspectOut)),
    ).not.toMatch(forbiddenAgentTerms);

    const annotateTool = plugin.tools.find((t) => t.name === "cad_annotate")!;
    const annOut = await annotateTool.execute(
      {
        file: dwgPath,
        action: "add",
        marks: [{ kind: "cloud", a: [0, 0], b: [100, 100] }],
      },
      execCtx,
    );
    expect(
      firstText(annotateTool.output.render({ file: dwgPath }, annOut)),
    ).not.toMatch(forbiddenAgentTerms);

    const indexMdPath =
      (annOut as { index_path?: string | null }).index_path ?? "";
    expect(fs.existsSync(indexMdPath)).toBe(true);
    expect(fs.readFileSync(indexMdPath, "utf8")).not.toMatch(
      forbiddenAgentTerms,
    );

    await plugin.dispose();
  });
});
