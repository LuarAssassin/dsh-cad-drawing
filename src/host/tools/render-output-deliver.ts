import type {
  CliBatchResult,
  CliExportPdfResult,
  CliExportTableResult,
  CliRenderResult,
  CliTableTotalValue,
} from "../../shared/cli-types.ts";
import type { ContentBlock, OpenDesktopResult } from "../../shared/types.ts";
import {
  extractWarning,
  formatBytes,
  formatWarningText,
  makeTextBlock,
} from "./presentation.ts";
import { fmtBounds, fmtNum } from "./render-output.ts";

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
  res: CliExportTableResult<CliTableTotalValue>,
): ContentBlock[] {
  const colsPart = res.columns?.length
    ? ` | Columns: ${res.columns.join(", ")}`
    : "";
  const sheetsPart = res.sheet_names?.length
    ? ` | Sheets: ${res.sheet_names.join(", ")}`
    : "";
  const lines = [
    `Exported ${res.format.toUpperCase()} table: ${res.out_path}`,
    `Records: ${res.record_count} | Size: ${formatBytes(res.bytes)}${colsPart}${sheetsPart} (${res.elapsed_ms}ms)`,
  ];
  const entries = Object.entries(res.totals);
  if (entries.length > 0) {
    lines.push("Totals:");
    for (const [key, tot] of entries.slice(0, 40)) {
      if (typeof tot === "number") {
        lines.push(`- ${key}: sum=${fmtNum(tot)}`);
      } else {
        lines.push(
          `- ${key}: count=${tot.count}, length=${fmtNum(tot.length)}, area=${fmtNum(tot.area)}`,
        );
      }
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
