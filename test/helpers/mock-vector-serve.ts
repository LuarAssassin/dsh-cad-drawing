export const MOCK_VECTOR_SERVE = `#!/usr/bin/env node
const { appendFileSync } = await import("node:fs");
const log = process.env.MOCK_LOG;
const record = (entry) => appendFileSync(log, JSON.stringify({ ...entry, pid: process.pid }) + "\\n");
const header = (value) => JSON.stringify({ ok: true, schema_version: 1, elapsed_ms: 1, ...value }) + "\\n";
const cmd = process.argv[2];
record({ cmd });
const tiles = [
  [0, 1e6, 2e6, 1e6 + 100, 2e6 + 50, 1e6 + 50, 2e6 + 25, 2, 3, 1.5],
  [1, 1e6, 2e6, 1e6 + 100, 2e6 + 50, 1e6 + 50, 2e6 + 25, 3, 0, 1.5],
];
function tileBatch(ids) {
  const parts = [Buffer.from("MTV1"), Buffer.alloc(4)];
  parts[1].writeUInt32LE(ids.length);
  for (const id of ids) {
    const t = tiles[id];
    const head = Buffer.alloc(32);
    head.writeUInt32LE(id, 0);
    head.writeUInt32LE(t[7], 4);
    head.writeUInt32LE(t[8], 8);
    head.writeDoubleLE(t[5], 16);
    head.writeDoubleLE(t[6], 24);
    const segs = Buffer.alloc(t[7] * 36);
    for (let i = 0; i < t[7]; i++) {
      segs.writeFloatLE(-50 + i, i * 36);
      segs.writeFloatLE(25, i * 36 + 12);
      segs.writeUInt32LE(0xffffffff, i * 36 + 16);
      segs.writeFloatLE(1.5, i * 36 + 20);
      segs.writeFloatLE(1, i * 36 + 28);
    }
    parts.push(head, segs, Buffer.alloc(t[8] * 16));
  }
  return Buffer.concat(parts);
}
async function send(text, binary) {
  const frame = binary ? Buffer.concat([Buffer.from(text), binary]) : Buffer.from(text);
  for (let at = 0; at < frame.length; at += 7) {
    process.stdout.write(frame.subarray(at, at + 7));
    if (at % 21 === 0) await new Promise((resolve) => setImmediate(resolve));
  }
}
if (cmd === "version") {
  process.stdout.write(header({ version: "1.0.2", serve: true, vector: process.env.MOCK_NO_VECTOR ? undefined : 1 }));
} else if (cmd === "serve") {
  const { createInterface } = await import("node:readline");
  for await (const line of createInterface({ input: process.stdin })) {
    const req = JSON.parse(line);
    record(req);
    if (req.file?.endsWith("wedge.dwg")) continue;
    if (req.file?.endsWith("slow.dwg")) await new Promise((resolve) => setTimeout(resolve, 250));
    if (req.method === "vector_open") {
      await send(header({
        vector_protocol: 1, segment_stride: 36, triangle_vertex_stride: 16,
        origin: [1e6 + 50, 2e6 + 25], bounds: [1e6, 2e6, 1e6 + 100, 2e6 + 50],
        fit_bounds: [1e6, 2e6, 1e6 + 100, 2e6 + 50], segment_count: 3, triangle_vertex_count: 3,
        levels: [
          { ref_ppw: 20, first_tile: 0, tile_count: 1, segments: 2, triangles: 1 },
          { ref_ppw: null, first_tile: 1, tile_count: 1, segments: 3, triangles: 0 },
        ],
        tiles,
        layers: [{ name: "WALL", color: "#ffffff", visible: true }],
        patterns: [{ elements: [0, 0, 0, 0, 0, 0, 0, 0], count: 0, total: 0 }],
        index_ms: 1.5,
      }));
    } else if (req.method === "vector_tiles") {
      if (req.ids.some((id) => id >= tiles.length)) {
        process.stdout.write(JSON.stringify({ ok: false, schema_version: 1, code: "INVALID_ARGUMENT", message: "bad tile" }) + "\\n");
        continue;
      }
      const body = tileBatch(req.ids);
      await send(header({ tiles: req.ids.length, binary_length: body.length }), body);
    } else if (req.method === "render") {
      const png = Buffer.from(process.env.MOCK_PREVIEW_DATA, "base64");
      const meta = { width: req.width, height: req.height, theme: req.theme, viewport_bounds: { min_x: 0, min_y: 0, max_x: 20, max_y: 10 }, bytes: png.length, entity_count: 3, segment_count: 3 };
      if (req.binary_png) await send(header({ ...meta, binary_length: png.length }), png);
      else process.stdout.write(header({ ...meta, png_base64: req.inline_base64 ? png.toString("base64") : undefined }));
    } else {
      process.stdout.write(header({ inspect: { units: "mm", entity_count: 3, layer_count: 1 }, sheets: { sheets: [] }, layers: { layers: [] } }));
    }
  }
}
`;
