import type {
  CliBaseEnvelope,
  CliSearchMatch,
  CliSearchResult,
  ContentBlock,
} from "../src/index.ts";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { DesktopAppManager } from "../src/host/bootstrap/desktop-app.ts";
import { CliRunner, parseCliOutput } from "../src/host/kernel/cli-runner.ts";
import {
  classifySearchMatchTier,
  isBroadScanQuery,
} from "../src/host/kernel/search-rank.ts";
import { createMiaotuTools } from "../src/host/tools/index.ts";
import { DEFAULT_PLUGIN_SETTINGS } from "../src/shared/types.ts";
import { runToolThroughDshPipeline } from "./helpers/dsh-contract.ts";

const SAMPLE_BOUNDS = { min_x: 0, min_y: 0, max_x: 100, max_y: 40 };
const CLEAN_DIAG = {
  truncated: false,
  entity_limit_hit: false,
  segment_budget_hit: false,
  triangle_budget_hit: false,
  missing_xrefs: [],
  missing_font_count: 0,
  recovery_warnings: 0,
};

function firstText(blocks: readonly ContentBlock[]): string {
  const found = blocks.find((b) => b.type === "text" && "text" in b);
  return found && "text" in found && typeof found.text === "string"
    ? found.text
    : "";
}

function makeMatch(
  index: number,
  text: string,
  layer = "TEXT",
): CliSearchMatch {
  return {
    handle: (0x100 + index).toString(16).toUpperCase(),
    text,
    layer,
    bounds: SAMPLE_BOUNDS,
    sheet_index: 0,
  };
}

class CorpusSearchRunner extends CliRunner {
  readonly calls: Array<readonly string[]> = [];
  private readonly corpus: readonly CliSearchMatch[];

  constructor(corpus: readonly CliSearchMatch[]) {
    super({
      resolveBinary: () => Promise.resolve("/bin/echo"),
      getFontDirs: () => [],
      env: { MIAOTU_CLI_DISABLE_SERVE: "1" },
    });
    this.corpus = corpus;
  }

  override runJson<T extends CliBaseEnvelope>(
    args: readonly string[],
  ): Promise<T> {
    this.calls.push([...args]);
    const flag = (name: string) => {
      const i = args.indexOf(name);
      return i >= 0 ? args[i + 1] : undefined;
    };
    const query = flag("--query") ?? "";
    const isRegex = args.includes("--regex");
    const offset = Number(flag("--offset") ?? 0);
    const limit = Math.min(500, Number(flag("--limit") ?? 50));
    const re = isRegex ? new RegExp(query, "i") : null;
    const needle = query.toLowerCase();

    const matched = this.corpus
      .filter((m) =>
        re ? re.test(m.text) : m.text.toLowerCase().includes(needle),
      )
      .sort((a, b) => {
        const aPref = !a.text.toLowerCase().startsWith(needle);
        const bPref = !b.text.toLowerCase().startsWith(needle);
        if (aPref !== bPref) return Number(aPref) - Number(bPref);
        return Buffer.byteLength(a.text) - Buffer.byteLength(b.text);
      });

    const res: CliSearchResult = {
      ok: true,
      schema_version: 1,
      elapsed_ms: 2,
      query,
      total_matches: matched.length,
      offset,
      limit,
      matches: matched.slice(offset, offset + limit),
      diagnostics: CLEAN_DIAG,
    };
    return Promise.resolve(parseCliOutput<T>(JSON.stringify(res), "", 0));
  }
}

describe("cad_query(select='texts') smart broad-scan ranking and next_offset pagination", () => {
  it("distinguishes broad wildcard regex scans from targeted engineering queries", () => {
    expect(isBroadScanQuery(".", true)).toBe(true);
    expect(isBroadScanQuery(".*", true)).toBe(true);
    expect(isBroadScanQuery(".+", true)).toBe(true);
    expect(isBroadScanQuery(".{2,}", true)).toBe(true);
    expect(isBroadScanQuery(".", false)).toBe(false);
    expect(isBroadScanQuery("技术要求", true)).toBe(false);
    expect(isBroadScanQuery("^[A-H]$", true)).toBe(false);
    expect(isBroadScanQuery("Φ\\d+", true)).toBe(false);

    expect(classifySearchMatchTier(makeMatch(1, "1", "图框层"))).toBe(3);
    expect(classifySearchMatchTier(makeMatch(2, "10", "图框层"))).toBe(3);
    expect(classifySearchMatchTier(makeMatch(3, "A", "0"))).toBe(3);
    expect(classifySearchMatchTier(makeMatch(4, "1250", "DIM"))).toBe(2);
    expect(classifySearchMatchTier(makeMatch(5, "D-D", "ANNO"))).toBe(1);
    expect(classifySearchMatchTier(makeMatch(6, "技术要求", "TEXT"))).toBe(0);
    expect(
      classifySearchMatchTier(makeMatch(7, "8TBC.090.A30686.2", "TITLE")),
    ).toBe(0);
  });

  it("surfaces Chinese title blocks and technical requirements ahead of 540 border grid labels across multi-page CLI results", async () => {
    const gridNoise: CliSearchMatch[] = [];
    for (let i = 0; i < 540; i += 1) {
      const token =
        i % 3 === 0 ? String((i % 12) + 1) : String.fromCharCode(65 + (i % 8));
      gridNoise.push(makeMatch(i, token, "图框层"));
    }
    const highSignal: CliSearchMatch[] = [
      makeMatch(600, "材料", "标题栏"),
      makeMatch(601, "技术要求", "技术要求层"),
      makeMatch(602, "8TBC.090.A30686.2", "标题栏"),
      makeMatch(603, "导气槽分布示意图", "标注层"),
      makeMatch(604, "1. 未注公差按 GB/T 1804-m 执行", "技术要求层"),
      makeMatch(605, "D-D", "标注层"),
    ];
    const runner = new CorpusSearchRunner([...gridNoise, ...highSignal]);
    const tools = createMiaotuTools({
      dshHome: path.join(os.tmpdir(), "dsh-cad-rank"),
      cliRunner: runner,
      desktopAppManager: new DesktopAppManager({
        platform: "darwin",
        existsSyncFn: () => false,
      }),
      getSettings: () => DEFAULT_PLUGIN_SETTINGS,
    });
    const queryTool = tools.find((t) => t.name === "cad_query")!;

    const page1 = await runToolThroughDshPipeline(queryTool, {
      file: "/tmp/rotor.dwg",
      select: "texts",
      query: ".",
      regex: true,
      limit: 6,
    });
    const val1 = page1.value as {
      total_matches: number;
      next_offset: number | null;
      matches: CliSearchMatch[];
    };
    expect(val1.total_matches).toBe(546);
    expect(val1.next_offset).toBe(6);
    expect(val1.matches.map((m) => m.text)).toEqual([
      "材料",
      "技术要求",
      "导气槽分布示意图",
      "8TBC.090.A30686.2",
      "1. 未注公差按 GB/T 1804-m 执行",
      "D-D",
    ]);
    expect(firstText(page1.rendered)).toContain("next_offset=6");

    const finalPage = await runToolThroughDshPipeline(queryTool, {
      file: "/tmp/rotor.dwg",
      select: "texts",
      query: ".",
      regex: true,
      offset: 540,
      limit: 20,
    });
    const valFinal = finalPage.value as {
      next_offset: number | null;
      matches: CliSearchMatch[];
    };
    expect(valFinal.matches).toHaveLength(6);
    expect(valFinal.next_offset).toBeNull();

    runner.calls.length = 0;
    const targeted = await runToolThroughDshPipeline(queryTool, {
      file: "/tmp/rotor.dwg",
      select: "texts",
      query: "^[A-H]$",
      regex: true,
      limit: 5,
    });
    expect(runner.calls).toHaveLength(1);
    expect(
      (targeted.value as { matches: CliSearchMatch[] }).matches.every((m) =>
        /^[A-H]$/.test(m.text),
      ),
    ).toBe(true);
  });
});
