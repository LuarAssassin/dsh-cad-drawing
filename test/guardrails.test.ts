import { describe, expect, it } from "vitest";
import { checkMarkdownLink, exceedsDocsDepth } from "../scripts/checks/docs.ts";
import {
  clearReportedErrors,
  getReportedErrors,
} from "../scripts/checks/report.ts";
import { inspectSource } from "../scripts/checks/source.ts";

describe("anti-AI-slop structural guardrail meta-tests", () => {
  it("catches comments, >400 lines, any, double assertions, ts-ignore, and skipped tests", () => {
    const slash = "/".repeat(2);
    const commentCode = `const x = 1;\n${slash} note\nexport { x };\n`;
    expect(
      inspectSource("src/host/demo.ts", commentCode).some((v) =>
        v.message.includes("comment"),
      ),
    ).toBe(true);

    const blockComment = `const x = 1;\n/* block */\nexport { x };\n`;
    expect(
      inspectSource("src/host/demo.ts", blockComment).some((v) =>
        v.message.includes("comment"),
      ),
    ).toBe(true);

    const cssComment = `body { color: red; }\n/* bad */\n`;
    expect(
      inspectSource("src/client/demo.css", cssComment).some((v) =>
        v.message.includes("CSS comment"),
      ),
    ).toBe(true);

    const tooLong = Array.from(
      { length: 405 },
      (_, i) => `const v${i} = ${i};`,
    ).join("\n");
    expect(
      inspectSource("src/host/big.ts", tooLong).some((v) =>
        v.message.includes("400"),
      ),
    ).toBe(true);

    const anyCode = `export function f(x: any): number { return 1; }\n`;
    expect(
      inspectSource("src/host/a.ts", anyCode).some((v) =>
        v.message.includes("any"),
      ),
    ).toBe(true);

    const doubleCast = `export const x = ("a" as unknown) as number;\n`;
    expect(
      inspectSource("src/host/b.ts", doubleCast).some((v) =>
        v.message.includes("unknown"),
      ),
    ).toBe(true);

    const tsIgnore = `${slash} @ts-ignore\nexport const y = 1;\n`;
    expect(
      inspectSource("src/host/c.ts", tsIgnore).some((v) =>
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
      inspectSource("src/host/bad.ts", hostDsh).some((v) =>
        v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const clientHost = `import { CliRunner } from "../host/cli-runner.ts";\nexport { CliRunner };\n`;
    expect(
      inspectSource("src/client/bad.tsx", clientHost).some((v) =>
        v.message.includes("Layer violation"),
      ),
    ).toBe(true);

    const clientBadDsh = `import { x } from "@deepseek-ai/dsh-private";\nexport { x };\n`;
    expect(
      inspectSource("src/client/bad.tsx", clientBadDsh).some((v) =>
        v.message.includes("disallowed"),
      ),
    ).toBe(true);

    const clientAllowedDsh = `import { Button } from "@deepseek-ai/dsh-client-ui-primitives/client";\nexport { Button };\n`;
    expect(inspectSource("src/client/ok.tsx", clientAllowedDsh)).toEqual([]);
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
