import type {
  CliBaseEnvelope,
  CliExportPdfResult,
  CliExportTableResult,
  CliSearchResult,
} from "../shared/cli-types.ts";
import type { PdfColorMode, SnapHit, ViewerActions } from "../shared/types.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { RenderSessionPool } from "./render-session.ts";
import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { MiaotuPluginError } from "../shared/types.ts";
import {
  PdfInput,
  SearchInput,
  SnapInput,
  TableInput,
} from "../typert/schemas.ts";
import { drawingPath } from "./preview-loader.ts";
import { parseToolInput } from "./tools/schemas-read.ts";
import {
  sourceOptions,
  viewOptions,
  withJsonFile,
  withViewFlags,
} from "./viewer-options.ts";

async function exportFile<T>(
  home: string,
  source: string,
  extension: string,
  run: (out: string) => Promise<T>,
) {
  const parent = join(home, "exports");
  const directory = join(parent, "miaotu");
  for (const dir of [parent, directory]) {
    await mkdir(dir, { mode: 0o700, recursive: true });
    if (!(await lstat(dir)).isDirectory())
      throw new MiaotuPluginError(
        "INVALID_ARGS",
        "Expected a local export directory.",
      );
  }
  await chmod(directory, 0o700);
  const stem = basename(source)
    .replace(/\.(?:dwg(?:\.\.octet-stream)?|dxf|ncad)$/i, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .slice(0, 60);
  const out = join(
    directory,
    `${stem || "drawing"}-${Date.now()}-${randomUUID().slice(0, 8)}.${extension}`,
  );
  try {
    return await run(out);
  } catch (err) {
    await rm(out, { force: true });
    throw err;
  }
}

async function inline(out: string, bytes: number, data?: string) {
  const info = await lstat(out);
  if (!info.isFile() || info.size !== bytes || !bytes)
    throw new MiaotuPluginError("CLI_ERROR", "Invalid export file.");
  if (bytes <= 12 * 1024 * 1024) return data ?? readFile(out, "base64");
}

export function viewerActions(
  cli: CliRunner,
  pool: RenderSessionPool,
  home: string,
  defaultColor: () => PdfColorMode,
): ViewerActions {
  return {
    async searchDrawing(raw) {
      const {
        path,
        layout,
        query,
        offset = 0,
        limit = 100,
      } = parseToolInput(SearchInput, raw);
      const file = drawingPath(path);
      const signal = AbortSignal.timeout(120000);
      const session = await pool.acquire(signal);
      const res = session
        ? await session.request<CliSearchResult>(
            {
              method: "search",
              ...sourceOptions(cli, file, layout),
              query,
              offset,
              limit,
            },
            signal,
          )
        : await cli.runJson<CliSearchResult>(
            [
              "search",
              file,
              "--query",
              query,
              "--offset",
              String(offset),
              "--limit",
              String(limit),
              ...(layout ? ["--layout", layout] : []),
            ],
            { signal },
          );
      return {
        query: res.query,
        totalMatches: res.total_matches,
        elapsedMs: res.elapsed_ms,
        matches: res.matches.map(
          ({ handle, text, layer, bounds, sheet_index }) => ({
            handle,
            text,
            layer,
            bounds,
            sheetIndex: sheet_index,
          }),
        ),
      };
    },
    async snapDrawing(raw) {
      const { path, layout, x, y, tolerance, modeMask, hideLayers } =
        parseToolInput(SnapInput, raw);
      const file = drawingPath(path);
      const signal = AbortSignal.timeout(10000);
      const session = await pool.acquire(signal);
      if (!session) return { hit: null, elapsedMs: 0 };
      const res = await session.request<
        CliBaseEnvelope & { hit: SnapHit | null }
      >(
        {
          method: "snap",
          ...sourceOptions(cli, file, layout),
          x,
          y,
          tolerance,
          mode_mask: modeMask,
          hide_layers: hideLayers,
        },
        signal,
      );
      return { hit: res.hit, elapsedMs: res.elapsed_ms };
    },
    async exportDrawingPdf(raw) {
      const input = parseToolInput(PdfInput, raw);
      const { path, layout, mode, color = defaultColor() } = input;
      const file = drawingPath(path);
      return exportFile(home, file, "pdf", async (out) => {
        const signal = AbortSignal.timeout(120000);
        const session = await pool.acquire(signal);
        const res = session
          ? await session.request<CliExportPdfResult>(
              {
                method: "export_pdf",
                ...sourceOptions(cli, file, layout),
                ...viewOptions(input),
                mode,
                color,
                out,
                inline_base64: true,
              },
              signal,
            )
          : await withViewFlags(input, (flags) =>
              cli.runJson<CliExportPdfResult>(
                [
                  "export-pdf",
                  file,
                  "--out",
                  out,
                  "--mode",
                  mode,
                  "--color",
                  color,
                  ...flags,
                ],
                { signal },
              ),
            );
        if (res.raster_images !== 0 || res.pages < 1)
          throw new MiaotuPluginError(
            "CLI_ERROR",
            "Expected vector PDF pages.",
          );
        return {
          outPath: out,
          bytes: res.bytes,
          pages: res.pages,
          mode: res.mode,
          color: res.color,
          rasterImages: res.raster_images,
          elapsedMs: res.elapsed_ms,
          pdfBase64: await inline(out, res.bytes, res.pdf_base64),
        };
      });
    },
    async exportMeasurements(raw) {
      const { path, records, format } = parseToolInput(TableInput, raw);
      return exportFile(
        home,
        path ? drawingPath(path) : "measurements",
        format,
        async (out) => {
          const signal = AbortSignal.timeout(120000);
          const session = await pool.acquire(signal);
          const json = JSON.stringify(records);
          const res = session
            ? await session.request<CliExportTableResult>(
                {
                  method: "export_table",
                  format,
                  out,
                  records_json: json,
                  inline_base64: true,
                },
                signal,
              )
            : await withJsonFile("records.json", json, (file) =>
                cli.runJson<CliExportTableResult>(
                  [
                    "export-table",
                    "--input-json",
                    file,
                    "--out",
                    out,
                    "--format",
                    format,
                  ],
                  { signal, includeFontDirs: false },
                ),
              );
          return {
            outPath: out,
            bytes: res.bytes,
            format: res.format,
            recordCount: res.record_count,
            totals: res.totals,
            elapsedMs: res.elapsed_ms,
            fileBase64: await inline(out, res.bytes, res.file_base64),
          };
        },
      );
    },
  };
}
