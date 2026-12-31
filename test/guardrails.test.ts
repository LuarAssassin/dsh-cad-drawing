import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkMarkdownLink,
  exceedsDocsDepth,
  inspectSkillDoc,
  SKILL_DOC_MAX_BYTES,
  SKILL_DOC_REL_PATH,
} from "../scripts/checks/docs.ts";
import {
  clearReportedErrors,
  getReportedErrors,
} from "../scripts/checks/report.ts";
import { inspectSource } from "../scripts/checks/source.ts";

const ROOT = resolve(import.meta.dirname, "..");

describe("anti-AI-slop structural guardrail meta-tests", () => {
  it("catches comments, >500 lines, any, double assertions, ts-ignore, and skipped tests", () => {
    const slash = "/".repeat(2);
    const commentCode = `const x = 1;\n${slash} note\nexport { x };\n`;
    expect(
      inspectSource("src/host/tools/demo.ts", commentCode).some((v) =>
        v.message.includes("comment"),
      ),
    ).toBe(true);

    const blockComment = `const x = 1;\n/* block */\nexport { x };\n`;
    expect(
      inspectSource("src/host/tools/demo.ts", blockComment).some((v) =>
        v.message.includes("comment"),
      ),
    ).toBe(true);

    const cssComment = `body { color: red; }\n/* bad */\n`;
    expect(
      inspectSource("src/client/viewer/demo.css", cssComment).some((v) =>
        v.message.includes("CSS comment"),
      ),
    ).toBe(true);

    const tooLong = Array.from(
      { length: 505 },
      (_, i) => `const v${i} = ${i};`,
    ).join("\n");
    expect(
      inspectSource("src/host/tools/big.ts", tooLong).some((v) =>
        v.message.includes("500"),
      ),
    ).toBe(true);

    const anyCode = `export function f(x: any): number { return 1; }\n`;
    expect(
      inspectSource("src/host/tools/a.ts", anyCode).some((v) =>
        v.message.includes("any"),
      ),
    ).toBe(true);

    const doubleCast = `export const x = ("a" as unknown) as number;\n`;
    expect(
      inspectSource("src/host/tools/b.ts", doubleCast).some((v) =>
        v.message.includes("unknown"),
      ),
    ).toBe(true);

    const tsIgnore = `${slash} @ts-ignore\nexport const y = 1;\n`;
    expect(
      inspectSource("src/host/tools/c.ts", tsIgnore).some((v) =>
        v.message.includes("suppression"),
      ),
    ).toBe(true);

    const skippedTest = `describe("a", () => { it.skip("b", () => {}); xit("c", () => {}); });\n`;
    const skipHits = inspectSource("test/fake.test.ts", skippedTest);
    expect(skipHits.length).toBeGreaterThanOrEqual(2);

    const badInject = `export const inject = { optional: ["tools"] } as const;\n`;
    expect(
      inspectSource("src/index.ts", badInject).some((v) =>
        v.message.includes("Cordis inject"),
      ),
    ).toBe(true);

    const uninjectedClientRead = `import type { DshClientContext } from "./client-types.ts";\nexport const f = (ctx: DshClientContext) => ctx.connection;\n`;
    expect(
      inspectSource("src/client/shell/bad.ts", uninjectedClientRead).some((v) =>
        v.message.includes("Cordis inject violation"),
      ),
    ).toBe(true);

    const uninjectedHostRead = `import type { DshPluginContext } from "../shared/types.ts";\nexport const f = (ctx: DshPluginContext) => ctx.tools;\n`;
    expect(
      inspectSource("src/host/bridge/bad.ts", uninjectedHostRead).some((v) =>
        v.message.includes("Cordis inject violation"),
      ),
    ).toBe(true);
  });

  it("catches cross-layer and disallowed @deepseek-ai imports", () => {
    const sharedNode = `import * as fs from "node:fs";\nexport { fs };\n`;
    expect(
      inspectSource("src/shared/bad.ts", sharedNode).some((v) =>
        v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const hostDsh = `import { defineTool } from "@deepseek-ai/dsh-tools";\nexport { defineTool };\n`;
    expect(
      inspectSource("src/host/tools/bad.ts", hostDsh).some((v) =>
        v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const clientHost = `import { CliRunner } from "../../host/kernel/cli-runner.ts";\nexport { CliRunner };\n`;
    expect(
      inspectSource("src/client/viewer/bad.tsx", clientHost).some((v) =>
        v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const clientBadDsh = `import { x } from "@deepseek-ai/dsh-private";\nexport { x };\n`;
    expect(
      inspectSource("src/client/viewer/bad.tsx", clientBadDsh).some((v) =>
        v.message.includes("disallowed"),
      ),
    ).toBe(true);

    const clientAllowedDsh = `import { Button } from "@deepseek-ai/dsh-client-ui-primitives/client";\nexport { Button };\n`;
    expect(inspectSource("src/client/viewer/ok.tsx", clientAllowedDsh)).toEqual(
      [],
    );

    const sharedEscape = `import { apply } from "../index.ts";\nexport { apply };\n`;
    expect(
      inspectSource("src/shared/escape.ts", sharedEscape).some((v) =>
        v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const sharedExternal = `import { z } from "zod";\nexport { z };\n`;
    expect(
      inspectSource("src/shared/ext.ts", sharedExternal).some((v) =>
        v.message.includes("zero-dependency"),
      ),
    ).toBe(true);

    const typertHostEscape = `import { createMiaotuRpc } from "../host/bridge/rpc.ts";\nexport { createMiaotuRpc };\n`;
    expect(
      inspectSource("src/typert/bad.ts", typertHostEscape).some((v) =>
        v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const typertNode = `import { readFileSync } from "fs";\nexport { readFileSync };\n`;
    expect(
      inspectSource("src/typert/node.ts", typertNode).some((v) =>
        v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const clientImportType = `export type Bad = import("../../host/bridge/rpc.ts").MiaotuRpcController;\n`;
    expect(
      inspectSource("src/client/shell/type-escape.ts", clientImportType).some(
        (v) => v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const clientBareBuiltin = `import path from "path";\nexport { path };\n`;
    expect(
      inspectSource("src/client/shell/bare-node.ts", clientBareBuiltin).some(
        (v) => v.message.includes("Node builtin"),
      ),
    ).toBe(true);

    const computedDynamic = `export const load = (p: string) => import(p);\n`;
    expect(
      inspectSource("src/host/tools/dyn.ts", computedDynamic).some((v) =>
        v.message.includes("Computed dynamic import"),
      ),
    ).toBe(true);
  });

  it("enforces two-level directory placement, client sub-layer DAG, and host capability allowlists", () => {
    expect(
      inspectSource("src/host/flat.ts", "export const a = 1;\n").some((v) =>
        v.message.includes("Directory violation"),
      ),
    ).toBe(true);

    expect(
      inspectSource("src/client/flat.tsx", "export const a = 1;\n").some((v) =>
        v.message.includes("Directory violation"),
      ),
    ).toBe(true);

    expect(
      inspectSource("src/client/index.tsx", "export const a = 1;\n"),
    ).toEqual([]);

    expect(
      inspectSource(
        "src/client/vector/bad.ts",
        `import * as React from "react";\nexport { React };\n`,
      ).some((v) => v.message.includes("Sub-layer violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/client/vector/bad-rel.ts",
        `import { x } from "../viewer/workspace.tsx";\nexport { x };\n`,
      ).some((v) => v.message.includes("Sub-layer violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/client/cards/bad-peer.tsx",
        `import { x } from "../viewer/workspace.tsx";\nexport { x };\n`,
      ).some((v) => v.message.includes("Sub-layer violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/client/settings/bad-peer.tsx",
        `import { x } from "../cards/result-card.tsx";\nexport { x };\n`,
      ).some((v) => v.message.includes("Sub-layer violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/client/canvas/bad-up.tsx",
        `import { x } from "../viewer/workspace.tsx";\nexport { x };\n`,
      ).some((v) => v.message.includes("Sub-layer violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/host/tools/bad-spawn.ts",
        `import { spawn } from "node:child_process";\nexport { spawn };\n`,
      ).some((v) => v.message.includes("Capability violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/host/workspace/bad-req-spawn.ts",
        `export const bad = () => require("node:child_process");\n`,
      ).some((v) => v.message.includes("Capability violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/host/kernel/bad-upward.ts",
        `import { x } from "../tools/viewer.ts";\nexport { x };\n`,
      ).some((v) => v.message.includes("Sub-layer violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/host/kernel/ok-spawn.ts",
        `import { spawn } from "node:child_process";\nexport { spawn };\n`,
      ),
    ).toEqual([]);

    expect(
      inspectSource(
        "src/host/bootstrap/desktop-app.ts",
        `import { spawn } from "node:child_process";\nexport { spawn };\n`,
      ),
    ).toEqual([]);

    expect(
      inspectSource(
        "src/host/tools/bad-write.ts",
        `import { writeFileSync } from "node:fs";\nexport { writeFileSync };\n`,
      ).some((v) => v.message.includes("Capability violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/host/bridge/bad-ns-write.ts",
        `import * as fs from "node:fs";\nexport const run = () => fs.writeFileSync("/tmp/a", "1");\n`,
      ).some((v) => v.message.includes("Capability violation")),
    ).toBe(true);

    expect(
      inspectSource(
        "src/host/tools/ok-read.ts",
        `import * as fs from "node:fs";\nexport const ok = () => fs.existsSync("/tmp/a") && fs.readFileSync("/tmp/a", "utf8");\n`,
      ),
    ).toEqual([]);

    expect(
      inspectSource(
        "src/host/workspace/ok-write.ts",
        `import * as fs from "node:fs";\nexport const save = () => fs.writeFileSync("/tmp/a", "1");\n`,
      ),
    ).toEqual([]);
  });

  it("enforces 1-to-1 sync and size budget on docs/SKILL.md", () => {
    const realSkill = readFileSync(join(ROOT, SKILL_DOC_REL_PATH), "utf8");
    expect(inspectSkillDoc(realSkill)).toEqual([]);

    expect(
      inspectSkillDoc(
        "# No frontmatter\ncad_viewer cad_inspect\n",
        "cad-drawing",
        ["cad_viewer", "cad_inspect"],
      ).some((e) => e.includes("frontmatter")),
    ).toBe(true);

    const validFront =
      "---\nname: cad-drawing\ndescription: Deterministic CAD drawing tools and viewer workflow for DSH.\n---\n";
    expect(
      inspectSkillDoc(
        `${validFront}Use cad_viewer and cad_ghost_tool.\n`,
        "cad-drawing",
        ["cad_viewer"],
      ).some((e) => e.includes("cad_ghost_tool")),
    ).toBe(true);

    expect(
      inspectSkillDoc(
        `${validFront}Only mentions cad_viewer.\n`,
        "cad-drawing",
        ["cad_viewer", "cad_inspect"],
      ).some((e) => e.includes('omits registered tool "cad_inspect"')),
    ).toBe(true);

    const bloated = `${validFront}cad_viewer\n${"x".repeat(SKILL_DOC_MAX_BYTES)}`;
    expect(
      inspectSkillDoc(bloated, "cad-drawing", ["cad_viewer"]).some((e) =>
        e.includes("limit"),
      ),
    ).toBe(true);

    expect(
      inspectSkillDoc(
        `${validFront}Use cad_viewer with Echo Ping sonar.\n`,
        "cad-drawing",
        ["cad_viewer"],
      ).some((e) => e.includes("metaphor")),
    ).toBe(true);

    expect(
      inspectSkillDoc(
        `${validFront}Use cad_viewer via miaotu engine.\n`,
        "cad-drawing",
        ["cad_viewer"],
      ).some((e) => e.includes("brand")),
    ).toBe(true);
  });

  it("keeps package.json check gate, lefthook prepare, and CI workflow aligned", () => {
    const pkg = JSON.parse(
      readFileSync(join(ROOT, "package.json"), "utf8"),
    ) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.prepare).toContain("lefthook install");

    const checkCmd = pkg.scripts?.check ?? "";
    for (const step of [
      "dprint check",
      "bun run structure",
      "bun run typecheck",
      "bun run lint",
      "bun run test",
      "bun run knip",
    ]) {
      expect(checkCmd).toContain(step);
    }

    const ciPath = join(ROOT, ".github", "workflows", "check.yml");
    expect(existsSync(ciPath)).toBe(true);
    const ciText = readFileSync(ciPath, "utf8");
    expect(ciText).toContain("bun run check");
    expect(ciText).toContain("bun run check:pack");
  });

  it("catches excessive docs depth and broken markdown links", () => {
    expect(exceedsDocsDepth("docs/a/b")).toBe(false);
    expect(exceedsDocsDepth("docs/a/b/c")).toBe(true);

    clearReportedErrors();
    checkMarkdownLink(
      "README.md",
      "[bad](docs/nonexistent.md)",
      0,
      "docs/nonexistent.md",
    );
    checkMarkdownLink(
      "README.md",
      "[bad](docs/architecture.md#no-such-heading)",
      0,
      "docs/architecture.md#no-such-heading",
    );
    expect(getReportedErrors().length).toBe(2);
    clearReportedErrors();
  });
});
