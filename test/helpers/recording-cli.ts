import type { CliBaseEnvelope } from "../../src/index.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseCliOutput } from "../../src/host/kernel/cli-runner.ts";
import { CliRunner } from "../../src/index.ts";

export interface RecordedCliCall {
  readonly args: readonly string[];
  readonly cwd: string | undefined;
}

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function writeTinyPng(targetPath: string | undefined): void {
  if (!targetPath) return;
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, Buffer.from(TINY_PNG_BASE64, "base64"));
}

function flagValue(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function buildMockEnvelope(args: readonly string[]): Record<string, unknown> {
  const cmd = args[0];
  const base = { ok: true, schema_version: 1, elapsed_ms: 1.2 };
  const diagnostics = {
    missing_xrefs: [],
    missing_font_count: 0,
    recovery_warnings: 0,
    truncated: false,
    entity_limit_hit: false,
    segment_budget_hit: false,
    triangle_budget_hit: false,
  };
  if (cmd === "inspect") {
    const file = args[1] ?? "";
    const lower = file.toLowerCase();
    const format = lower.endsWith(".dxf")
      ? "dxf"
      : lower.endsWith(".ncad")
        ? "ncad"
        : "dwg";
    return {
      ...base,
      file,
      sha256: "b".repeat(64),
      format,
      dwg_version: format === "dwg" ? "AC1027" : null,
      units: "mm",
      active_layout: "Model",
      layouts: ["Model"],
      bounds: { min_x: 0, min_y: 0, max_x: 1000, max_y: 800 },
      entity_count: 42,
      segment_count: 120,
      triangle_count: 0,
      text_count: 8,
      block_ref_count: 4,
      layer_count: 5,
      sheet_count: 1,
      diagnostics,
    };
  }
  if (cmd === "sheets") {
    return { ...base, active_layout: "Model", sheets: [], diagnostics };
  }
  if (cmd === "layers") {
    return {
      ...base,
      active_layout: "Model",
      units: "mm",
      layers: [],
      diagnostics,
    };
  }
  if (cmd === "search") {
    return {
      ...base,
      query: flagValue(args, "--query") ?? "Q",
      total_matches: 0,
      offset: 0,
      limit: 50,
      matches: [],
      diagnostics,
    };
  }
  if (cmd === "blocks") {
    return {
      ...base,
      total_definitions: 0,
      total_references: 0,
      summary: [],
      diagnostics,
    };
  }
  if (cmd === "query") {
    return {
      ...base,
      total_matched: 0,
      total_length: 0,
      total_closed_area: 0,
      aggregate_bounds: null,
      entities: [],
      diagnostics,
    };
  }
  if (cmd === "diff") {
    const renderPath = flagValue(args, "--render-out") ?? null;
    if (renderPath) writeTinyPng(renderPath);
    return {
      ...base,
      base_file: args[1] ?? "",
      revised_file: args[2] ?? "",
      tolerance: 0,
      aligned_sheets: args.includes("--align-sheets")
        ? [{ title: "Sheet-1", dx: 10, dy: 0 }]
        : [],
      added_segments: 3,
      removed_segments: 1,
      common_segments: 10,
      diff_bounds: { min_x: 0, min_y: 0, max_x: 100, max_y: 100 },
      hotspots: [],
      render_path: renderPath,
      diagnostics,
    };
  }
  if (cmd === "render") {
    const outPath = flagValue(args, "--out") ?? "";
    const markupPath = flagValue(args, "--markup-json");
    writeTinyPng(outPath);
    return {
      ...base,
      out_path: outPath,
      width: 800,
      height: 600,
      bytes: 68,
      theme: "dark",
      viewport_bounds: { min_x: 0, min_y: 0, max_x: 1000, max_y: 800 },
      entity_count: markupPath && fs.existsSync(markupPath) ? 43 : 42,
      segment_count: 120,
      diagnostics,
    };
  }
  if (cmd === "export-pdf") {
    return {
      ...base,
      out_path: flagValue(args, "--out") ?? "",
      bytes: 2048,
      pages: 1,
      mode: "all",
      color: "paper",
      raster_images: 0,
      diagnostics,
    };
  }
  if (cmd === "export-table") {
    return {
      ...base,
      out_path: flagValue(args, "--out") ?? "",
      format: "xlsx",
      bytes: 1024,
      record_count: 1,
      totals: { 梁: { length: 100, area: 0, count: 1 } },
    };
  }
  return {
    ...base,
    action: flagValue(args, "--action") ?? "inspect",
    total_files: 1,
    succeeded: 1,
    failed: 0,
    items: [],
    errors: [],
  };
}

export class RecordingCliRunner extends CliRunner {
  readonly calls: RecordedCliCall[] = [];

  constructor() {
    super({
      resolveBinary: () => Promise.resolve("/bin/echo"),
      getFontDirs: () => [],
    });
  }

  override runJson<T extends CliBaseEnvelope>(
    args: readonly string[],
    options: { cwd?: string } = {},
  ): Promise<T> {
    this.calls.push({ args: [...args], cwd: options.cwd });
    return Promise.resolve(
      parseCliOutput<T>(JSON.stringify(buildMockEnvelope(args)), "", 0),
    );
  }
}
