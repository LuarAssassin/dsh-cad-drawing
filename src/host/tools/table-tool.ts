import type {
  CliExportTableResult,
  CliTableTotalValue,
} from "../../shared/cli-types.ts";
import type { DshToolDefinition } from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { SessionCwdResolver } from "../session-cwd.ts";
import type { TableSheetSpec } from "../table-writer.ts";
import * as fs from "node:fs";
import { MiaotuPluginError } from "../../shared/types.ts";
import { resolvePathWithCwd } from "../session-cwd.ts";
import {
  isCanonicalMeasurementRecords,
  writeRelationalTable,
} from "../table-writer.ts";
import { withJsonFile } from "../viewer-options.ts";
import { ExportTableOutputSchema } from "./output-schemas-deliver.ts";
import {
  buildPresentationMeta,
  formatBytes,
  shortFileName,
} from "./presentation.ts";
import { renderExportTableOutput } from "./render-output-deliver.ts";
import {
  ExportTableInputZod,
  ExportTableParamsSchema,
  TableSheetInputZod,
} from "./schemas-deliver.ts";
import { parseToolInput } from "./schemas-read.ts";

function parseTableInputJsonFile(
  filePath: string,
  explicitColumns?: readonly string[],
): TableSheetSpec[] {
  if (!fs.existsSync(filePath)) {
    throw new MiaotuPluginError(
      "FILE_NOT_FOUND",
      `Table input JSON file not found: ${filePath}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      `Invalid inputJson (${filePath}): malformed JSON (${detail})`,
    );
  }
  if (Array.isArray(parsed)) {
    return [
      parseToolInput(TableSheetInputZod, {
        name: "工程量清单",
        records: parsed,
        ...(explicitColumns ? { columns: explicitColumns } : {}),
      }),
    ];
  }
  if (typeof parsed === "object" && parsed !== null) {
    if (
      "sheets" in parsed &&
      Array.isArray((parsed as { sheets: unknown }).sheets)
    ) {
      return (parsed as { sheets: unknown[] }).sheets.map((item) =>
        parseToolInput(TableSheetInputZod, item),
      );
    }
    if (
      "records" in parsed &&
      Array.isArray((parsed as { records: unknown }).records)
    ) {
      const recObj = parsed as {
        name?: string;
        records: unknown[];
        columns?: string[];
      };
      return [
        parseToolInput(TableSheetInputZod, {
          name: recObj.name ?? "工程量清单",
          records: recObj.records,
          ...(explicitColumns
            ? { columns: explicitColumns }
            : recObj.columns
              ? { columns: recObj.columns }
              : {}),
        }),
      ];
    }
  }
  throw new MiaotuPluginError(
    "INVALID_ARGS",
    `Invalid inputJson (${filePath}): expected a records array [...] or { records } / { sheets }`,
  );
}

export function createExportTableTool(deps: {
  cliRunner: CliRunner;
  resolveSessionCwd?: SessionCwdResolver;
}): DshToolDefinition {
  const { cliRunner, resolveSessionCwd } = deps;
  return {
    name: "cad_export_table",
    description:
      "Export any structured CAD schedule, BOM, quantity takeoff, or measurement records to an Excel workbook (.xlsx, single- or multi-sheet) or UTF-8 CSV file.",
    parameters: ExportTableParamsSchema,
    output: {
      schema: ExportTableOutputSchema,
      render(_args, value) {
        return renderExportTableOutput(
          value as CliExportTableResult<CliTableTotalValue>,
        );
      },
      presentationMeta(_args, value) {
        const res = value as CliExportTableResult<CliTableTotalValue>;
        return buildPresentationMeta({
          tool: "cad_export_table",
          title: `Table · ${shortFileName(res.out_path)}`,
          kpiLine: `${res.record_count} records · ${res.format.toUpperCase()} · ${formatBytes(res.bytes)}`,
          elapsedMs: res.elapsed_ms,
          details: [
            { label: "Output", value: res.out_path },
            ...(res.columns?.length
              ? [
                  {
                    label: "Columns",
                    value: res.columns.slice(0, 8).join(", "),
                  },
                ]
              : []),
            ...Object.entries(res.totals)
              .slice(0, 5)
              .map(([key, total]) => ({
                label: key,
                value:
                  typeof total === "number"
                    ? String(total)
                    : JSON.stringify(total),
              })),
          ],
        });
      },
    },
    async execute(rawInput, exec) {
      const input = parseToolInput(ExportTableInputZod, rawInput);
      const sessionCwd = await resolveSessionCwd?.(exec);
      const outPath = resolvePathWithCwd(input.out, sessionCwd);
      const format =
        input.format ??
        (outPath.toLowerCase().endsWith(".csv") ? "csv" : "xlsx");

      const sheets: TableSheetSpec[] = input.sheets
        ? input.sheets
        : input.inputJson
          ? parseTableInputJsonFile(
              resolvePathWithCwd(input.inputJson, sessionCwd),
              input.columns,
            )
          : [
              {
                name: "工程量清单",
                records: input.records ?? [],
                ...(input.columns ? { columns: input.columns } : {}),
              },
            ];

      if (
        sheets.length === 1 &&
        !input.sheets &&
        !input.columns &&
        isCanonicalMeasurementRecords(sheets[0]!.records)
      ) {
        return withJsonFile(
          "records.json",
          JSON.stringify(sheets[0]!.records),
          (inputPath) =>
            cliRunner.runJson<CliExportTableResult>(
              [
                "export-table",
                "--input-json",
                inputPath,
                "--out",
                outPath,
                "--format",
                format,
              ],
              {
                signal: exec?.signal,
                includeFontDirs: false,
                cwd: sessionCwd,
              },
            ),
        );
      }

      return writeRelationalTable({
        outPath,
        format,
        sheets,
      });
    },
  };
}
