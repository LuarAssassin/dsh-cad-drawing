import type {
  Bounds,
  CliBatchResult,
  CliDiffResult,
  CliExportPdfResult,
  CliRenderResult,
} from "../../shared/cli-types.ts";
import type { WorldBbox } from "../../shared/file-resource.ts";
import type {
  PdfColorMode,
  PdfRange,
  RenderThemeMode,
  SnapHit,
  ViewerMarkup,
} from "../../shared/types.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { KernelDaemon, KernelPriority } from "./kernel-daemon.ts";
import * as fs from "node:fs";
import {
  withEphemeralFilePath,
  withEphemeralJsonFile,
} from "../workspace/dsh-cad-store.ts";

export interface RawVectorOpenEnvelope {
  ok: true;
  schema_version: number;
  elapsed_ms: number;
  doc_rev?: number;
  origin: [number, number];
  bounds: [number, number, number, number];
  fit_bounds: [number, number, number, number];
  segment_count: number;
  triangle_vertex_count: number;
  levels: Array<{
    ref_ppw: number | null;
    first_tile: number;
    tile_count: number;
    segments: number;
    triangles: number;
  }>;
  tiles: Array<
    [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ]
  >;
  layers: Array<{ name: string; color: string; visible: boolean }>;
  patterns: Array<{ elements: number[]; count: number; total: number }>;
  index_ms?: number;
}

function toCadBounds(bbox: WorldBbox): Bounds {
  return {
    min_x: bbox[0],
    min_y: bbox[1],
    max_x: bbox[2],
    max_y: bbox[3],
  };
}

export async function runKernelDiff(
  cli: CliRunner,
  daemon: KernelDaemon | undefined,
  baseFile: string,
  revisedFile: string,
  sig: AbortSignal,
  options: {
    layout?: string;
    tolerance?: number;
    alignSheets?: boolean;
    focusDiff?: boolean;
    renderOut?: string;
    theme?: RenderThemeMode;
    width?: number;
    height?: number;
    binaryPng?: boolean;
    priority?: KernelPriority;
    cwd?: string;
  },
): Promise<{ data: CliDiffResult; png?: Buffer }> {
  if (daemon && daemon.capabilities.serveProtocol >= 2) {
    const fontDirs = cli.cleanFontDirs();
    const req = {
      method: "diff",
      base_file: baseFile,
      revised_file: revisedFile,
      ...(options.layout ? { layout: options.layout } : {}),
      ...(fontDirs.length > 0 ? { font_dirs: fontDirs } : {}),
      ...(options.tolerance !== undefined
        ? { tolerance: options.tolerance }
        : {}),
      align_sheets: Boolean(options.alignSheets),
      focus_diff: Boolean(options.focusDiff),
      ...(options.renderOut ? { render_out: options.renderOut } : {}),
      ...(options.theme ? { theme: options.theme } : {}),
      ...(options.width ? { width: options.width } : {}),
      ...(options.height ? { height: options.height } : {}),
      binary_png: Boolean(options.binaryPng),
    };
    if (options.binaryPng) {
      const { header, binary } = await daemon.requestBinary<CliDiffResult>(
        req,
        sig,
        options.priority ?? "foreground",
      );
      return { data: header, png: binary };
    }
    const data = await daemon.request<CliDiffResult>(
      req,
      sig,
      options.priority ?? "foreground",
    );
    return { data };
  }
  const runCliDiff = async (effectiveOut: string | undefined) => {
    const args = ["diff", baseFile, revisedFile];
    if (options.tolerance !== undefined)
      args.push("--tolerance", String(options.tolerance));
    if (options.alignSheets) args.push("--align-sheets");
    if (options.focusDiff) args.push("--focus-diff");
    if (effectiveOut) args.push("--render-out", effectiveOut);
    if (options.theme) args.push("--theme", options.theme);
    if (options.width) args.push("--width", String(options.width));
    if (options.height) args.push("--height", String(options.height));
    if (options.layout) args.push("--layout", options.layout);
    const data = await cli.runJson<CliDiffResult>(args, {
      signal: sig,
      cwd: options.cwd,
    });
    const png =
      effectiveOut && fs.existsSync(effectiveOut)
        ? fs.readFileSync(effectiveOut)
        : undefined;
    return {
      data: options.renderOut ? data : { ...data, render_path: null },
      ...(png ? { png } : {}),
    };
  };
  if (!options.renderOut && options.binaryPng) {
    return withEphemeralFilePath("diff", "overlay.png", (tempOut) =>
      runCliDiff(tempOut),
    );
  }
  return runCliDiff(options.renderOut);
}

export async function runKernelRender(
  cli: CliRunner,
  daemon: KernelDaemon | undefined,
  sourcePayload: Record<string, unknown>,
  file: string,
  sig: AbortSignal,
  options: {
    layout?: string;
    theme?: RenderThemeMode;
    width?: number;
    height?: number;
    sheet?: number;
    bbox?: WorldBbox;
    handle?: string;
    padRatio?: number;
    hideLayers?: readonly string[];
    dimLayers?: readonly string[];
    marks?: readonly ViewerMarkup[];
    outPath?: string;
    binaryPng?: boolean;
    priority?: KernelPriority;
    cwd?: string;
  },
): Promise<{ data: CliRenderResult; png?: Buffer }> {
  if (daemon) {
    const wantBinary = options.binaryPng !== false;
    const payload: Record<string, unknown> = {
      method: "render",
      ...sourcePayload,
      ...(options.theme ? { theme: options.theme } : {}),
      ...(options.width ? { width: options.width } : {}),
      ...(options.height ? { height: options.height } : {}),
      ...(options.sheet !== undefined ? { sheet: options.sheet } : {}),
      ...(options.bbox ? { bbox: toCadBounds(options.bbox) } : {}),
      ...(options.handle ? { handle: options.handle } : {}),
      ...(options.padRatio !== undefined
        ? { pad_ratio: options.padRatio }
        : {}),
      ...(options.hideLayers?.length
        ? { hide_layers: [...options.hideLayers] }
        : {}),
      ...(options.dimLayers?.length
        ? { dim_layers: [...options.dimLayers] }
        : {}),
      markup_json: options.marks ?? [],
      ...(options.outPath ? { out: options.outPath } : {}),
      binary_png: wantBinary,
      fast_png: true,
    };
    if (wantBinary) {
      const { header, binary } = await daemon.requestBinary<CliRenderResult>(
        payload,
        sig,
        options.priority ?? "foreground",
      );
      return { data: header, png: binary };
    }
    const data = await daemon.request<CliRenderResult>(
      payload,
      sig,
      options.priority ?? "foreground",
    );
    return { data };
  }
  const executeCliRender = async (targetOut: string) => {
    const args = ["render", file, "--out", targetOut, "--fast-png"];
    if (options.theme) args.push("--theme", options.theme);
    if (options.width) args.push("--width", String(options.width));
    if (options.height) args.push("--height", String(options.height));
    if (options.sheet !== undefined)
      args.push("--sheet", String(options.sheet));
    if (options.bbox) args.push("--bbox", options.bbox.join(","));
    if (options.handle) args.push("--handle", options.handle);
    if (options.padRatio !== undefined)
      args.push("--pad-ratio", String(options.padRatio));
    for (const l of options.hideLayers ?? []) args.push("--hide-layer", l);
    for (const l of options.dimLayers ?? []) args.push("--dim-layer", l);
    if (options.layout) args.push("--layout", options.layout);
    const runCli = async (extraArgs: string[]) => {
      const data = await cli.runJson<CliRenderResult>([...args, ...extraArgs], {
        signal: sig,
        cwd: options.cwd,
      });
      const png = fs.existsSync(targetOut)
        ? fs.readFileSync(targetOut)
        : undefined;
      return { data, ...(png ? { png } : {}) };
    };
    if (options.marks && options.marks.length > 0) {
      return withEphemeralJsonFile("marks", options.marks, (p) =>
        runCli(["--markup-json", p]),
      );
    }
    return runCli([]);
  };
  if (!options.outPath) {
    return withEphemeralFilePath("render", "preview.png", executeCliRender);
  }
  return executeCliRender(options.outPath);
}

export async function runKernelExportPdf(
  cli: CliRunner,
  daemon: KernelDaemon | undefined,
  sourcePayload: Record<string, unknown>,
  file: string,
  sig: AbortSignal,
  options: {
    layout?: string;
    outPath: string;
    mode?: PdfRange;
    color?: PdfColorMode;
    bbox?: WorldBbox;
    hideLayers?: readonly string[];
    dimLayers?: readonly string[];
    marks?: readonly ViewerMarkup[];
    priority?: KernelPriority;
    cwd?: string;
  },
): Promise<CliExportPdfResult> {
  if (daemon) {
    return daemon.request<CliExportPdfResult>(
      {
        method: "export_pdf",
        ...sourcePayload,
        out: options.outPath,
        mode: options.mode ?? "all",
        color: options.color ?? "paper",
        ...(options.bbox ? { bbox: toCadBounds(options.bbox) } : {}),
        ...(options.hideLayers?.length
          ? { hide_layers: [...options.hideLayers] }
          : {}),
        ...(options.dimLayers?.length
          ? { dim_layers: [...options.dimLayers] }
          : {}),
        markup_json: options.marks ?? [],
        inline_base64: false,
      },
      sig,
      options.priority ?? "foreground",
    );
  }
  const args = [
    "export-pdf",
    file,
    "--out",
    options.outPath,
    "--mode",
    options.mode ?? "all",
    "--color",
    options.color ?? "paper",
  ];
  if (options.bbox) args.push("--bbox", options.bbox.join(","));
  for (const l of options.hideLayers ?? []) args.push("--hide-layer", l);
  for (const l of options.dimLayers ?? []) args.push("--dim-layer", l);
  if (options.layout) args.push("--layout", options.layout);
  if (options.marks && options.marks.length > 0) {
    return withEphemeralJsonFile("marks", options.marks, (p) =>
      cli.runJson<CliExportPdfResult>([...args, "--markup-json", p], {
        signal: sig,
        cwd: options.cwd,
      }),
    );
  }
  return cli.runJson<CliExportPdfResult>(args, {
    signal: sig,
    cwd: options.cwd,
  });
}

export async function runKernelSnap(
  daemon: KernelDaemon | undefined,
  sourcePayload: Record<string, unknown>,
  sig: AbortSignal,
  options: {
    x: number;
    y: number;
    tolerance: number;
    modeMask?: number;
    hideLayers?: readonly string[];
  },
): Promise<{ hit: SnapHit | null; elapsedMs: number; supported: boolean }> {
  if (!daemon) return { hit: null, elapsedMs: 0, supported: false };
  const res = await daemon.request<{
    ok: true;
    schema_version: number;
    elapsed_ms: number;
    hit: SnapHit | null;
  }>(
    {
      method: "snap",
      ...sourcePayload,
      x: options.x,
      y: options.y,
      tolerance: options.tolerance,
      ...(options.modeMask !== undefined
        ? { mode_mask: options.modeMask }
        : {}),
      ...(options.hideLayers?.length
        ? { hide_layers: [...options.hideLayers] }
        : {}),
    },
    sig,
    "realtime",
  );
  return { hit: res.hit, elapsedMs: res.elapsed_ms, supported: true };
}

export async function runKernelBatch(
  cli: CliRunner,
  paths: readonly string[],
  sig: AbortSignal,
  options: {
    action: "inspect" | "search" | "sheets" | "export-pdf";
    query?: string;
    regex?: boolean;
    outDir?: string;
    mode?: "all" | "sheets";
    color?: PdfColorMode;
    maxFiles?: number;
    layout?: string;
    cwd?: string;
  },
): Promise<CliBatchResult> {
  const args = ["batch", ...paths, "--action", options.action];
  if (options.query) args.push("--query", options.query);
  if (options.regex) args.push("--regex");
  if (options.outDir) args.push("--out-dir", options.outDir);
  if (options.mode) args.push("--mode", options.mode);
  if (options.color) args.push("--color", options.color);
  if (options.maxFiles !== undefined)
    args.push("--max-files", String(options.maxFiles));
  if (options.layout) args.push("--layout", options.layout);
  return cli.runJson<CliBatchResult>(args, { signal: sig, cwd: options.cwd });
}
