import type {
  Bounds,
  CliBatchResult,
  CliBlocksResult,
  CliDiffResult,
  CliExportPdfResult,
  CliExportTableResult,
  CliInspectResult,
  CliLayersResult,
  CliQueryResult,
  CliRenderResult,
  CliSearchResult,
  CliSheetsResult,
} from "../../shared/cli-types.ts";
import type {
  ActiveViewerState,
  ContentBlock,
  OpenDesktopResult,
} from "../../shared/types.ts";
import {
  extractWarning,
  formatBytes,
  formatWarningText,
  makeTextBlock,
} from "./presentation.ts";

function fmtNum(n: number, digits = 2): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(digits);
}

function fmtBounds(b: Bounds | null | undefined): string {
  if (!b) return "n/a";
  return `[${fmtNum(b.min_x)}, ${fmtNum(b.min_y)}, ${fmtNum(b.max_x)}, ${fmtNum(b.max_y)}]`;
}

function fmtTuple(
  bbox: readonly [number, number, number, number] | null | undefined,
): string {
  if (!bbox) return "n/a";
  return `[${bbox.map((v) => fmtNum(v)).join(", ")}]`;
}

export function renderViewerOutput(
  state: ActiveViewerState | null,
  action: "status" | "open",
  previewPng?: string,
): ContentBlock[] {
  if (!state?.open || !state.filePath) {
    return makeTextBlock(
      [
        "DSH right-sidebar CAD viewer: no drawing is currently open in this session.",
        'Pass { file: "/path/to/drawing.dwg" } to cad_viewer to open a drawing in the sidebar, or call cad_inspect({ file }) to inspect a file on disk.',
      ].join("\n"),
    );
  }
  const lines = [
    action === "open"
      ? `Opened CAD drawing in DSH right-sidebar viewer: ${state.filePath}`
      : `Active CAD drawing in DSH right-sidebar viewer: ${state.filePath}`,
  ];
  const view: string[] = [];
  if (state.layout) view.push(`layout="${state.layout}"`);
  if (state.activeSheet !== null && state.activeSheet !== undefined) {
    view.push(
      state.sheetTitle
        ? `sheet=#${state.activeSheet} ("${state.sheetTitle}")`
        : `sheet=#${state.activeSheet}`,
    );
  }
  if (state.units) view.push(`units=${state.units}`);
  if (state.theme) view.push(`theme=${state.theme}`);
  if (view.length > 0) lines.push(`View: ${view.join(", ")}`);

  const stats: string[] = [];
  if (state.entityCount !== undefined) {
    stats.push(`entities=${state.entityCount}`);
  }
  if (state.layerCount !== undefined) stats.push(`layers=${state.layerCount}`);
  if (state.sheetCount !== undefined) stats.push(`sheets=${state.sheetCount}`);
  if (state.visibleBbox) {
    stats.push(`visible_bbox=${fmtTuple(state.visibleBbox)}`);
  }
  if (state.marksCount) stats.push(`markups=${state.marksCount}`);
  if (stats.length > 0) lines.push(`Metrics: ${stats.join(", ")}`);

  if (state.hiddenLayers?.length) {
    lines.push(`Hidden layers: ${state.hiddenLayers.join(", ")}`);
  }
  if (state.dimmedLayers?.length) {
    lines.push(`Dimmed layers: ${state.dimmedLayers.join(", ")}`);
  }
  if (state.marks?.length) {
    lines.push(`User markups (${state.marks.length}):`);
    for (const [idx, m] of state.marks.slice(0, 20).entries()) {
      if (m.kind === "text") {
        lines.push(
          `  - #${idx + 1} text at [${fmtNum(m.a[0])}, ${fmtNum(m.a[1])}]: "${m.text}"`,
        );
      } else {
        const bbox: [number, number, number, number] = [
          Math.min(m.a[0], m.b[0]),
          Math.min(m.a[1], m.b[1]),
          Math.max(m.a[0], m.b[0]),
          Math.max(m.a[1], m.b[1]),
        ];
        lines.push(
          `  - #${idx + 1} ${m.kind} [${fmtNum(m.a[0])}, ${fmtNum(m.a[1])}] -> [${fmtNum(m.b[0])}, ${fmtNum(m.b[1])}] (bbox=${fmtTuple(bbox)})`,
        );
      }
    }
  }
  if (state.measurements?.length) {
    const unit = state.units ?? "";
    lines.push(`User measurements (${state.measurements.length}):`);
    for (const item of state.measurements.slice(0, 20)) {
      const suffix = unit ? ` ${unit}${item.kind === "area" ? "²" : ""}` : "";
      const tag = item.active ? `${item.category} (active)` : item.category;
      const pts = item.points?.length
        ? ` | pts=${item.points.map(([x, y]) => `[${fmtNum(x)},${fmtNum(y)}]`).join("->")}`
        : "";
      lines.push(
        `  - [${tag}] ${item.kind}=${fmtNum(item.value)}${suffix}${pts}`,
      );
    }
  }
  if (previewPng) {
    lines.push(`Rendered preview PNG: ${previewPng}`);
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderInspectOutput(res: CliInspectResult): ContentBlock[] {
  const warn = extractWarning(res.diagnostics);
  const lines = [
    `Drawing: ${res.file}`,
    `Format: ${res.format.toUpperCase()} (${res.dwg_version}) | Units: ${res.units} | Active layout: "${res.active_layout}"`,
    `Layouts (${res.layouts.length}): ${res.layouts.join(", ") || res.active_layout}`,
    `World bounds: ${fmtBounds(res.bounds)}`,
    `Counts: entities=${res.entity_count}, segments=${res.segment_count}, texts=${res.text_count}, layers=${res.layer_count}, sheets=${res.sheet_count}, block_refs=${res.block_ref_count} (${res.elapsed_ms}ms)`,
  ];
  if (warn) {
    const diagParts: string[] = [];
    if (warn.missingXrefs.length > 0) {
      diagParts.push(`missing_xrefs=[${warn.missingXrefs.join(", ")}]`);
    }
    if (warn.missingFontCount > 0) {
      diagParts.push(`missing_font_count=${warn.missingFontCount}`);
    }
    if (warn.truncated) {
      diagParts.push("truncated=true");
    }
    lines.push(`Risk diagnostics: ${diagParts.join("; ")}`);
  } else {
    lines.push(
      "Risk diagnostics: clean (0 missing xrefs, 0 missing fonts, not truncated)",
    );
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderSheetsOutput(
  file: string,
  res: CliSheetsResult,
): ContentBlock[] {
  const warn = formatWarningText(extractWarning(res.diagnostics));
  const lines = [
    `Sheets in ${file} (layout "${res.active_layout}"): ${res.sheets.length} sheet(s) detected (${res.elapsed_ms}ms)${warn}`,
  ];
  const shown = res.sheets.slice(0, 80);
  for (const s of shown) {
    lines.push(
      `- #${s.index} | title="${s.title ?? "Untitled"}" | size=${fmtNum(s.width, 1)}x${fmtNum(s.height, 1)} | entities=${s.entity_count} | bounds=${fmtBounds(s.bounds)}`,
    );
  }
  if (res.sheets.length > shown.length) {
    lines.push(`... (${res.sheets.length - shown.length} more sheets omitted)`);
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderLayersOutput(
  file: string,
  res: CliLayersResult,
): ContentBlock[] {
  const warn = formatWarningText(extractWarning(res.diagnostics));
  const totalLen = res.layers.reduce((sum, l) => sum + l.total_length, 0);
  const totalArea = res.layers.reduce((sum, l) => sum + l.closed_area, 0);
  const lines = [
    `Layers in ${file} (layout "${res.active_layout}", units ${res.units}): ${res.layers.length} layer(s), total_length=${fmtNum(totalLen)}, total_closed_area=${fmtNum(totalArea)} (${res.elapsed_ms}ms)${warn}`,
  ];
  const shown = res.layers.slice(0, 120);
  for (const l of shown) {
    lines.push(
      `- ${l.name} | visible=${l.visible} | entities=${l.entity_count} | length=${fmtNum(l.total_length)} | closed_area=${fmtNum(l.closed_area)}`,
    );
  }
  if (res.layers.length > shown.length) {
    lines.push(`... (${res.layers.length - shown.length} more layers omitted)`);
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderSearchOutput(
  file: string,
  res: CliSearchResult,
): ContentBlock[] {
  const warn = formatWarningText(extractWarning(res.diagnostics));
  const lines = [
    `Text search in ${file} for "${res.query}": ${res.total_matches} total match(es), showing ${res.matches.length} (offset=${res.offset}, limit=${res.limit}, ${res.elapsed_ms}ms)${warn}`,
  ];
  const shown = res.matches.slice(0, 120);
  for (const m of shown) {
    const sheetPart =
      m.sheet_index !== null ? `sheet=#${m.sheet_index}` : "sheet=n/a";
    lines.push(
      `- handle=${m.handle} | layer="${m.layer}" | ${sheetPart} | bounds=${fmtBounds(m.bounds)} | text=${JSON.stringify(m.text)}`,
    );
  }
  if (res.matches.length > shown.length) {
    lines.push(
      `... (${res.matches.length - shown.length} more matches in page omitted)`,
    );
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderBlocksOutput(
  file: string,
  res: CliBlocksResult,
): ContentBlock[] {
  const warn = formatWarningText(extractWarning(res.diagnostics));
  const lines = [
    `Blocks in ${file}: ${res.total_definitions} definition(s), ${res.total_references} reference(s) (${res.elapsed_ms}ms)${warn}`,
  ];
  const shownSummary = res.summary.slice(0, 80);
  for (const b of shownSummary) {
    const attrs = b.attribute_tags.length
      ? ` | attrs=[${b.attribute_tags.join(", ")}]`
      : "";
    lines.push(
      `- ${b.name}: count=${b.count} | layers=[${b.layers.slice(0, 6).join(", ")}]${attrs}`,
    );
  }
  if (res.summary.length > shownSummary.length) {
    lines.push(
      `... (${res.summary.length - shownSummary.length} more block definitions omitted)`,
    );
  }
  if (res.instances && res.instances.length > 0) {
    lines.push(`Instances (${res.instances.length} returned):`);
    for (const inst of res.instances.slice(0, 100)) {
      const attrPairs = inst.attributes
        .map((a) => `${a.tag}=${JSON.stringify(a.value)}`)
        .join(", ");
      const sheetPart =
        inst.sheet_index !== null ? ` | sheet=#${inst.sheet_index}` : "";
      lines.push(
        `  * handle=${inst.handle} | block="${inst.name}" | layer="${inst.layer}" | pos=(${fmtNum(inst.position[0])}, ${fmtNum(inst.position[1])})${sheetPart}${attrPairs ? ` | ${attrPairs}` : ""}`,
      );
    }
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderQueryOutput(
  file: string,
  res: CliQueryResult,
): ContentBlock[] {
  const warn = formatWarningText(extractWarning(res.diagnostics));
  const lines = [
    `Geometry query in ${file}: ${res.total_matched} matched (showing ${res.entities.length}), total_length=${fmtNum(res.total_length)}, total_closed_area=${fmtNum(res.total_closed_area)}, aggregate_bounds=${fmtBounds(res.aggregate_bounds)} (${res.elapsed_ms}ms)${warn}`,
  ];
  for (const ent of res.entities.slice(0, 100)) {
    const near = ent.nearby_texts.length
      ? ` | nearby_texts=${JSON.stringify(ent.nearby_texts.slice(0, 6))}`
      : "";
    lines.push(
      `- handle=${ent.handle} | kind=${ent.kind} | layer="${ent.layer}" | length=${fmtNum(ent.length)} | closed_area=${fmtNum(ent.closed_area)} | bounds=${fmtBounds(ent.bounds)}${near}`,
    );
  }
  if (res.entities.length > 100) {
    lines.push(
      `... (${res.entities.length - 100} more entities in page omitted)`,
    );
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderDiffOutput(res: CliDiffResult): ContentBlock[] {
  const warn = formatWarningText(extractWarning(res.diagnostics));
  const lines = [
    `CAD Diff: "${res.base_file}" -> "${res.revised_file}" (${res.elapsed_ms}ms)${warn}`,
    `Segments: +${res.added_segments} added, -${res.removed_segments} removed, ${res.common_segments} unchanged (tolerance=${res.tolerance}, aligned_sheets=${res.aligned_sheets})`,
    `Diff bounds: ${fmtBounds(res.diff_bounds)}`,
  ];
  if (res.render_path) {
    lines.push(`Overlay PNG: ${res.render_path} (view via read_image)`);
  }
  if (res.hotspots.length > 0) {
    lines.push(`Hotspots (${res.hotspots.length}):`);
    for (const h of res.hotspots.slice(0, 40)) {
      lines.push(
        `- #${h.index} | changed_segments=${h.changed_segments} | bounds=${fmtBounds(h.bounds)}`,
      );
    }
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderPngOutput(res: CliRenderResult): ContentBlock[] {
  const warn = formatWarningText(extractWarning(res.diagnostics));
  const lines = [
    `Rendered PNG: ${res.out_path}`,
    `Dimensions: ${res.width}x${res.height} px (${formatBytes(res.bytes)}, theme=${res.theme}, entities=${res.entity_count}, segments=${res.segment_count}, ${res.elapsed_ms}ms)${warn}`,
    `Viewport world bounds: ${fmtBounds(res.viewport_bounds)}`,
    `Use read_image on "${res.out_path}" if visual inspection is needed.`,
  ];
  return makeTextBlock(lines.join("\n"));
}

export function renderExportPdfOutput(res: CliExportPdfResult): ContentBlock[] {
  const warn = formatWarningText(extractWarning(res.diagnostics));
  return makeTextBlock(
    [
      `Exported vector PDF: ${res.out_path}`,
      `Pages: ${res.pages} | Size: ${formatBytes(res.bytes)} | Mode: ${res.mode} | Color: ${res.color} | Raster images: ${res.raster_images} (${res.elapsed_ms}ms)${warn}`,
    ].join("\n"),
  );
}

export function renderExportTableOutput(
  res: CliExportTableResult,
): ContentBlock[] {
  const lines = [
    `Exported ${res.format.toUpperCase()} table: ${res.out_path}`,
    `Records: ${res.record_count} | Size: ${formatBytes(res.bytes)} (${res.elapsed_ms}ms)`,
  ];
  const categories = Object.entries(res.totals);
  if (categories.length > 0) {
    lines.push("Category totals:");
    for (const [cat, tot] of categories.slice(0, 40)) {
      lines.push(
        `- ${cat}: count=${tot.count}, length=${fmtNum(tot.length)}, area=${fmtNum(tot.area)}`,
      );
    }
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderBatchOutput(res: CliBatchResult): ContentBlock[] {
  const lines = [
    `Batch ${res.action}: ${res.succeeded}/${res.total_files} succeeded, ${res.failed} failed (${res.elapsed_ms}ms)`,
  ];
  for (const item of res.items.slice(0, 50)) {
    lines.push(`- item: ${JSON.stringify(item)}`);
  }
  if (res.items.length > 50) {
    lines.push(`... (${res.items.length - 50} more items omitted)`);
  }
  for (const err of res.errors.slice(0, 30)) {
    lines.push(`- ERROR ${err.file} [${err.code}]: ${err.message}`);
  }
  return makeTextBlock(lines.join("\n"));
}

export function renderOpenDesktopOutput(
  res: OpenDesktopResult,
): ContentBlock[] {
  if (!res.installed) {
    return makeTextBlock(
      `Desktop CAD app is not installed. Install guide: ${res.installUrl} (prepared deep link: ${res.uri}).`,
    );
  }
  return makeTextBlock(`${res.message} (${res.uri})`);
}
