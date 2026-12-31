import type {
  CliExportTableResult,
  CliMeasureCategoryTotal,
  CliTableTotalValue,
} from "../../shared/cli-types.ts";
import type {
  MeasurementRecord,
  MeasurementTotals,
} from "../../shared/types.ts";
import { Buffer } from "node:buffer";
import { MiaotuPluginError } from "../../shared/types.ts";
import { measurementTotals } from "../../shared/viewer-tools.ts";
import { atomicWriteFileSync } from "../workspace/dsh-cad-store.ts";
import {
  buildXlsxBuffer,
  formatScalarText,
  guardFormulaText,
  stripXmlInvalidChars,
} from "./xlsx-xml.ts";

export interface TableSheetSpec {
  readonly name?: string;
  readonly records: ReadonlyArray<Record<string, unknown>>;
  readonly columns?: readonly string[];
}

const CANONICAL_MEASUREMENT_KEYS = new Set([
  "category",
  "kind",
  "value",
  "segments",
  "radius",
  "points",
]);

const CANONICAL_MEASUREMENT_KINDS = new Set([
  "distance",
  "polyline",
  "area",
  "count",
  "arc",
  "angle",
]);

export function isCanonicalMeasurementRecords(
  records: ReadonlyArray<Record<string, unknown>>,
): records is ReadonlyArray<MeasurementRecord & Record<string, unknown>> {
  if (records.length === 0) return false;
  for (const row of records) {
    const keys = Object.keys(row);
    if (
      keys.length === 0 ||
      keys.some((k) => !CANONICAL_MEASUREMENT_KEYS.has(k))
    ) {
      return false;
    }
    if (typeof row.category !== "string" || row.category.trim().length === 0) {
      return false;
    }
    if (
      typeof row.kind !== "string" ||
      !CANONICAL_MEASUREMENT_KINDS.has(row.kind)
    ) {
      return false;
    }
    if (typeof row.value !== "number" || !Number.isFinite(row.value)) {
      return false;
    }
    if (
      !Array.isArray(row.segments) ||
      row.segments.some((s) => typeof s !== "number" || !Number.isFinite(s))
    ) {
      return false;
    }
    if (
      row.radius !== undefined &&
      row.radius !== null &&
      (typeof row.radius !== "number" || !Number.isFinite(row.radius))
    ) {
      return false;
    }
  }
  return true;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(Object.is(value, -0) ? 0 : value);
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  const safe = guardFormulaText(formatScalarText(value));
  return `"${safe.replaceAll('"', '""')}"`;
}

function sanitizeSheetNames(specs: readonly TableSheetSpec[]): string[] {
  const used = new Set<string>();
  return specs.map((spec, idx) => {
    const raw = stripXmlInvalidChars(spec.name ?? "")
      .replace(/[[\]:*?/\\]/gu, "_")
      .trim();
    const base = (raw || `Sheet${idx + 1}`).slice(0, 28);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base.slice(0, 25)}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

function resolveSheetColumns(spec: TableSheetSpec): string[] {
  if (spec.columns && spec.columns.length > 0) {
    return [...new Set(spec.columns.map((c) => c.trim()).filter(Boolean))];
  }
  const seen = new Set<string>();
  for (const row of spec.records) {
    for (const key of Object.keys(row)) {
      if (key.length > 0) seen.add(key);
    }
  }
  return [...seen];
}

function buildCsvBuffer(
  sheetNames: readonly string[],
  resolvedSheets: ReadonlyArray<{
    columns: readonly string[];
    records: ReadonlyArray<Record<string, unknown>>;
  }>,
): Buffer {
  const blocks: string[] = [];
  const multi = resolvedSheets.length > 1;
  for (let i = 0; i < resolvedSheets.length; i += 1) {
    const sheet = resolvedSheets[i]!;
    const lines: string[] = [];
    if (multi) {
      lines.push(csvCell(`# ${sheetNames[i]}`));
    }
    lines.push(sheet.columns.map((col) => csvCell(col)).join(","));
    for (const row of sheet.records) {
      lines.push(sheet.columns.map((col) => csvCell(row[col])).join(","));
    }
    blocks.push(lines.join("\r\n"));
  }
  return Buffer.from(`\uFEFF${blocks.join("\r\n\r\n")}\r\n`, "utf8");
}

function computeNumericTotals(
  resolvedSheets: ReadonlyArray<{
    columns: readonly string[];
    records: ReadonlyArray<Record<string, unknown>>;
  }>,
): Record<string, number> {
  const sums = new Map<string, number>();
  const tainted = new Set<string>();
  for (const sheet of resolvedSheets) {
    for (const row of sheet.records) {
      for (const col of sheet.columns) {
        const val = row[col];
        if (val === null || val === undefined) continue;
        if (typeof val === "number" && Number.isFinite(val)) {
          sums.set(col, (sums.get(col) ?? 0) + val);
        } else {
          tainted.add(col);
        }
      }
    }
  }
  const totals: Record<string, number> = {};
  for (const [col, sum] of sums) {
    if (!tainted.has(col)) {
      const rounded = Number(sum.toFixed(6));
      totals[col] = Object.is(rounded, -0) ? 0 : rounded;
    }
  }
  return totals;
}

export function writeRelationalTable(options: {
  outPath: string;
  format: "xlsx" | "csv";
  sheets: readonly TableSheetSpec[];
}): CliExportTableResult<CliTableTotalValue> {
  const start = performance.now();
  const nonEmptySheets = options.sheets.filter((s) => s.records.length > 0);
  if (nonEmptySheets.length === 0) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "Invalid tool arguments: records: At least one non-empty record row is required to export a table.",
    );
  }
  const resolvedSheets = nonEmptySheets.map((spec) => {
    const columns = resolveSheetColumns(spec);
    if (columns.length === 0) {
      throw new MiaotuPluginError(
        "INVALID_ARGS",
        "Invalid tool arguments: records: Table records must contain at least one column key.",
      );
    }
    return { columns, records: spec.records };
  });
  const sheetNames = sanitizeSheetNames(nonEmptySheets);
  const bytesBuf =
    options.format === "csv"
      ? buildCsvBuffer(sheetNames, resolvedSheets)
      : buildXlsxBuffer(sheetNames, resolvedSheets);

  atomicWriteFileSync(options.outPath, bytesBuf);

  const allColumns = [
    ...new Set(resolvedSheets.flatMap((sheet) => sheet.columns)),
  ];
  const recordCount = resolvedSheets.reduce(
    (sum, sheet) => sum + sheet.records.length,
    0,
  );
  const elapsedMs = Number((performance.now() - start).toFixed(2));

  return {
    ok: true,
    schema_version: 1,
    elapsed_ms: elapsedMs,
    out_path: options.outPath,
    format: options.format,
    bytes: bytesBuf.length,
    record_count: recordCount,
    columns: allColumns,
    ...(sheetNames.length > 1 ? { sheet_names: sheetNames } : {}),
    totals: computeNumericTotals(resolvedSheets),
  };
}

export function writeMeasurementTable(options: {
  outPath: string;
  format: "xlsx" | "csv";
  records: readonly MeasurementRecord[];
}): CliExportTableResult<CliMeasureCategoryTotal> {
  if (options.records.length === 0) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "At least one measurement record is required.",
    );
  }
  const includeRadius = options.records.some(
    (r) => typeof r.radius === "number" && Number.isFinite(r.radius),
  );
  const rows = options.records.map((r, idx) => ({
    index: idx + 1,
    category: r.category,
    kind: r.kind,
    value: Number(r.value.toFixed(4)),
    ...(includeRadius
      ? {
          radius:
            typeof r.radius === "number" ? Number(r.radius.toFixed(4)) : "",
        }
      : {}),
    segments: r.segments.map((s) => Number(s.toFixed(4))).join(", "),
  }));
  const totals: MeasurementTotals = measurementTotals(options.records);
  const summaryRows = Object.entries(totals).map(([cat, group]) => ({
    category: cat,
    count: group.count,
    total_length: Number(group.length.toFixed(4)),
    total_area: Number(group.area.toFixed(4)),
  }));
  const written = writeRelationalTable({
    outPath: options.outPath,
    format: options.format,
    sheets:
      options.format === "xlsx"
        ? [
            { name: "Measurements", records: rows },
            { name: "CategoryTotals", records: summaryRows },
          ]
        : [{ name: "Measurements", records: rows }],
  });
  const plainTotals: Record<string, CliMeasureCategoryTotal> = {};
  for (const [k, v] of Object.entries(totals)) {
    plainTotals[k] = {
      count: v.count,
      length: Number(v.length.toFixed(6)),
      area: Number(v.area.toFixed(6)),
    };
  }
  return {
    ...written,
    record_count: options.records.length,
    totals: plainTotals,
  };
}
