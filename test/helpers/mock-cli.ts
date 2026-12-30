export const MOCK_CLI_SCRIPT = `#!/usr/bin/env node
import {writeFileSync} from "node:fs";
function main() {
const args = process.argv.slice(2);
const cmd = args[0];
const fontDirs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--font-dir" && args[i + 1]) fontDirs.push(args[i + 1]);
}
const getFlag = (flag) => {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
};
const diag = {
  truncated: false,
  entity_limit_hit: false,
  segment_budget_hit: false,
  triangle_budget_hit: false,
  missing_xrefs: args.includes("/tmp/missing-xref.dwg") ? ["GRID_BASE.dwg"] : [],
  missing_font_count: fontDirs.length === 0 ? 1 : 0,
  recovery_warnings: 0,
};
if (args.includes("/tmp/hang.dwg")) {
  process.on("SIGTERM", () => {});
  setTimeout(() => {}, 30000);
  return;
}
if (args.includes("/tmp/huge.dwg")) {
  process.stdout.write(JSON.stringify({ ok: true, schema_version: 1, elapsed_ms: 1, pad: "x".repeat(40000) }));
  return;
}
if (args.includes("/tmp/not-found.dwg")) {
  process.stdout.write(JSON.stringify({ ok: false, schema_version: 1, code: "FILE_NOT_FOUND", message: "No such drawing" }));
  process.exit(3);
}
if (args.includes("/tmp/gpu-fail.dwg")) {
  process.stdout.write(JSON.stringify({ ok: false, schema_version: 1, code: "GPU_UNAVAILABLE", message: "No GPU adapter" }));
  process.exit(5);
}
const bounds = { min_x: 0, min_y: 0, max_x: 8400, max_y: 4200 };
let payload;
switch (cmd) {
  case "inspect": {
    const targetFile = args[1] || "";
    const lower = targetFile.toLowerCase();
    const format = lower.endsWith(".dxf") ? "dxf" : lower.endsWith(".ncad") ? "ncad" : "dwg";
    const dwgVersion = format === "dwg" ? "AC1032" : null;
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 4,
      file: targetFile, sha256: "a".repeat(64), format, dwg_version: dwgVersion,
      units: "mm", active_layout: "Model", layouts: ["Model", "A1"],
      bounds, entity_count: 128420, segment_count: 240100, triangle_count: 12000,
      layer_count: 34, text_count: 890, sheet_count: 3, block_ref_count: 420,
      font_dirs_received: fontDirs, diagnostics: diag,
    };
    break;
  }
  case "sheets":
    if (args[1] === "/tmp/partial.dwg") process.exit(3);
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 5, active_layout: "Model",
      sheets: [{ index: 0, title: "A-101 Plan", bounds, width: 8400, height: 4200, aspect_ratio: 2, entity_count: 3000 }],
      diagnostics: diag,
    };
    break;
  case "layers":
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 6, active_layout: "Model", units: "mm",
      layers: args[1] === "/tmp/partial.dwg" ? Array.from({length:71},(_,index)=>({name:String(index),visible:true,entity_count:index})) : [{ index: 0, name: "MEP-PIPE", visible: true, color_rgb: [37, 99, 235], entity_count: 120, segment_count: 400, total_length: 1425.5, closed_area: 88.2 }],
      diagnostics: diag,
    };
    break;
  case "search":
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 3, query: getFlag("--query") || "",
      total_matches: 2, offset: Number(getFlag("--offset") || 0), limit: Number(getFlag("--limit") || 50),
      matches: [{ handle: "3F9A", text: "FM1021", layer: "A-DOOR", bounds, sheet_index: 0 }],
      diagnostics: diag,
    };
    break;
  case "blocks":
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 5, total_definitions: 12, total_references: 48,
      summary: [{ name: "DOOR_FIRE", count: 16, layers: ["A-DOOR"], attribute_tags: ["CODE", "WIDTH"] }],
      instances: args.includes("--include-instances") ? [{ handle: "4B12", name: "DOOR_FIRE", layer: "A-DOOR", position: [120, 240], rotation_deg: 0, scale: [1, 1], sheet_index: 0, attributes: [{ tag: "CODE", value: "FM1021" }] }] : undefined,
      diagnostics: diag,
    };
    break;
  case "query":
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 4, total_matched: 2, total_length: 620.5, total_closed_area: 45,
      aggregate_bounds: bounds,
      entities: [{ handle: "3F9A", kind: "LWPOLYLINE", layer: "A-WALL", bounds, width: 300, height: 200, segment_count: 4, length: 620.5, closed_area: 45, nearby_texts: ["AXIS-2"] }],
      diagnostics: diag,
    };
    break;
  case "diff":
    if (getFlag("--render-out") && process.env.MOCK_PREVIEW_DATA) {
      writeFileSync(getFlag("--render-out"), Buffer.from(process.env.MOCK_PREVIEW_DATA, "base64"));
    }
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 9, base_file: args[1], revised_file: args[2],
      tolerance: Number(getFlag("--tolerance") || 0), common_segments: 9000, removed_segments: 14, added_segments: 18,
      diff_bounds: bounds,
      aligned_sheets: args.includes("--align-sheets") ? [{ title: "A-101 Plan", dx: 120.5, dy: -40 }] : [],
      hotspots: [{ index: 0, bounds, changed_segments: 32 }],
      render_path: getFlag("--render-out") || null, diagnostics: diag,
    };
    break;
  case "render":
    if (process.env.MOCK_PREVIEW_DATA) writeFileSync(getFlag("--out"), Buffer.from(process.env.MOCK_PREVIEW_DATA,"base64"));
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 15, out_path: getFlag("--out"),
      width: Number(getFlag("--width") || 1600), height: Number(getFlag("--height") || 900),
      bytes: 48200, theme: getFlag("--theme") || "dark", viewport_bounds: bounds,
      entity_count: 1500, segment_count: 4000, diagnostics: diag,
    };
    break;
  case "export-pdf":
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 19, out_path: getFlag("--out"),
      bytes: 128400, pages: 3, mode: getFlag("--mode") || "all",
      color: getFlag("--color") || "paper", raster_images: 0, diagnostics: diag,
    };
    break;
  case "export-table":
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 7, out_path: getFlag("--out"),
      format: getFlag("--format") || "xlsx", bytes: 9420, record_count: 5,
      totals: { MEP: { length: 142.5, area: 0, count: 5 } },
    };
    break;
  case "batch":
    payload = {
      ok: true, schema_version: 1, elapsed_ms: 28, action: getFlag("--action"),
      total_files: 4, succeeded: 3, failed: 1,
      items: [{ file: "/tmp/a.dwg", ok: true }],
      errors: [{ file: "/tmp/bad.dwg", code: "CORRUPT_DRAWING", message: "corrupt header" }],
    };
    break;
  default:
    process.stdout.write(JSON.stringify({ ok: false, schema_version: 1, code: "INVALID_ARGS", message: "unknown command" }));
    process.exit(2);
}
process.stdout.write(JSON.stringify(payload));
}
main();
`;
