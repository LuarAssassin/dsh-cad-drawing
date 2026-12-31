import type {
  CliBatchResult,
  CliBlocksResult,
  CliDiffResult,
  CliExportPdfResult,
  CliInspectResult,
  CliLayersResult,
  CliQueryResult,
  CliRenderResult,
  CliSearchResult,
  CliServeOpenResult,
  CliSheetsResult,
  CliVersionResult,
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
import type { RawVectorOpenEnvelope } from "./document-kernel-ops.ts";
import type { KernelCapabilities, KernelPriority } from "./kernel-daemon.ts";
import * as path from "node:path";
import { validateSafeDrawingPath } from "../../shared/deep-link.ts";
import { throwIfAborted } from "../../shared/types.ts";
import {
  runKernelBatch,
  runKernelDiff,
  runKernelExportPdf,
  runKernelRender,
  runKernelSnap,
} from "./document-kernel-ops.ts";
import {
  runKernelBlocks,
  runKernelInspect,
  runKernelLayers,
  runKernelOpenDocument,
  runKernelQuery,
  runKernelSearch,
  runKernelSheets,
} from "./document-kernel-queries.ts";
import { KernelDaemon } from "./kernel-daemon.ts";

export type { KernelCapabilities, KernelPriority, RawVectorOpenEnvelope };
export { KernelDaemon };

export function resolveSafeDrawingPath(rawPath: string): string {
  const safe = validateSafeDrawingPath(rawPath);
  return path.win32.isAbsolute(safe) && !safe.startsWith("/")
    ? path.win32.normalize(safe)
    : path.posix.normalize(safe);
}

export class CadDocumentKernel {
  private readonly probes = new Map<string, Promise<KernelCapabilities>>();
  private readonly daemons = new Map<string, KernelDaemon>();
  private readonly lifetime = new AbortController();
  private backgroundChain: Promise<void> = Promise.resolve();

  constructor(readonly cli: CliRunner) {}

  private defaultSignal(signal?: AbortSignal): AbortSignal {
    return signal
      ? AbortSignal.any([this.lifetime.signal, signal])
      : AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(120000)]);
  }

  private sourcePayload(
    file: string,
    layout?: string,
  ): Record<string, unknown> {
    const fontDirs = this.cli.cleanFontDirs();
    return {
      file,
      ...(layout ? { layout } : {}),
      ...(fontDirs.length > 0 ? { font_dirs: fontDirs } : {}),
    };
  }

  async acquire(signal?: AbortSignal): Promise<KernelDaemon | undefined> {
    const eff = this.defaultSignal(signal);
    throwIfAborted(eff);
    if (this.cli.env.MIAOTU_CLI_DISABLE_SERVE === "1") return undefined;
    const binaryPath = await this.cli.resolveBinary(eff);
    throwIfAborted(eff);
    let probe = this.probes.get(binaryPath);
    if (!probe) {
      probe = this.cli
        .runJson<CliVersionResult>(["version"], {
          binaryPath,
          includeFontDirs: false,
          signal: AbortSignal.any([
            this.lifetime.signal,
            AbortSignal.timeout(5000),
          ]),
        })
        .then(
          (result) => ({
            serve: result.serve === true,
            serveProtocol:
              result.serve === true && typeof result.serve_protocol === "number"
                ? result.serve_protocol
                : result.serve === true
                  ? 1
                  : 0,
            vector:
              result.serve === true && typeof result.vector === "number"
                ? result.vector
                : 0,
          }),
          (err) => {
            if (
              this.lifetime.signal.aborted ||
              (err instanceof Error &&
                (err.name === "AbortError" || err.name === "TimeoutError"))
            ) {
              this.probes.delete(binaryPath);
            }
            return { serve: false, serveProtocol: 0, vector: 0 };
          },
        );
      this.probes.set(binaryPath, probe);
    }
    const capabilities = await probe;
    throwIfAborted(eff);
    if (!capabilities.serve) return undefined;
    let daemon = this.daemons.get(binaryPath);
    if (!daemon) {
      daemon = new KernelDaemon(binaryPath, this.cli, capabilities);
      this.daemons.set(binaryPath, daemon);
    }
    return daemon;
  }

  private async buildReadContext(
    rawFile: string,
    layout: string | undefined,
    cwd: string | undefined,
    signal: AbortSignal | undefined,
  ) {
    const file = resolveSafeDrawingPath(rawFile);
    const sig = this.defaultSignal(signal);
    const daemon = await this.acquire(sig);
    return {
      cli: this.cli,
      daemon,
      sourcePayload: this.sourcePayload(file, layout),
      file,
      sig,
      cwd,
    };
  }

  async openDocument(
    rawFile: string,
    options: {
      layout?: string;
      priority?: KernelPriority;
      cwd?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<CliServeOpenResult> {
    const ctx = await this.buildReadContext(
      rawFile,
      options.layout,
      options.cwd,
      options.signal,
    );
    return runKernelOpenDocument(ctx, options);
  }

  async inspect(
    rawFile: string,
    options: {
      layout?: string;
      priority?: KernelPriority;
      cwd?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<CliInspectResult> {
    const ctx = await this.buildReadContext(
      rawFile,
      options.layout,
      options.cwd,
      options.signal,
    );
    return runKernelInspect(ctx, options);
  }

  async sheets(
    rawFile: string,
    options: {
      layout?: string;
      priority?: KernelPriority;
      cwd?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<CliSheetsResult> {
    const ctx = await this.buildReadContext(
      rawFile,
      options.layout,
      options.cwd,
      options.signal,
    );
    return runKernelSheets(ctx, options);
  }

  async layers(
    rawFile: string,
    options: {
      layout?: string;
      onlyVisible?: boolean;
      priority?: KernelPriority;
      cwd?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<CliLayersResult> {
    const ctx = await this.buildReadContext(
      rawFile,
      options.layout,
      options.cwd,
      options.signal,
    );
    return runKernelLayers(ctx, options);
  }

  async blocks(
    rawFile: string,
    options: {
      layout?: string;
      name?: string;
      layers?: readonly string[];
      sheet?: number;
      includeInstances?: boolean;
      offset?: number;
      limit?: number;
      priority?: KernelPriority;
      cwd?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<CliBlocksResult> {
    const ctx = await this.buildReadContext(
      rawFile,
      options.layout,
      options.cwd,
      options.signal,
    );
    return runKernelBlocks(ctx, options);
  }

  async query(
    rawFile: string,
    options: {
      layout?: string;
      handles?: readonly string[];
      bbox?: WorldBbox;
      layers?: readonly string[];
      kinds?: readonly string[];
      nearTextRadius?: number;
      offset?: number;
      limit?: number;
      priority?: KernelPriority;
      cwd?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<CliQueryResult> {
    const ctx = await this.buildReadContext(
      rawFile,
      options.layout,
      options.cwd,
      options.signal,
    );
    return runKernelQuery(ctx, options);
  }

  async search(
    rawFile: string,
    options: {
      layout?: string;
      query: string;
      regex?: boolean;
      layers?: readonly string[];
      sheet?: number;
      offset?: number;
      limit?: number;
      priority?: KernelPriority;
      cwd?: string;
      signal?: AbortSignal;
    },
  ): Promise<CliSearchResult> {
    const ctx = await this.buildReadContext(
      rawFile,
      options.layout,
      options.cwd,
      options.signal,
    );
    return runKernelSearch(ctx, options);
  }

  async snap(
    rawFile: string,
    options: {
      layout?: string;
      x: number;
      y: number;
      tolerance: number;
      modeMask?: number;
      hideLayers?: readonly string[];
      signal?: AbortSignal;
    },
  ): Promise<{ hit: SnapHit | null; elapsedMs: number; supported: boolean }> {
    const file = resolveSafeDrawingPath(rawFile);
    const sig = this.defaultSignal(options.signal);
    const daemon = await this.acquire(sig);
    return runKernelSnap(
      daemon,
      this.sourcePayload(file, options.layout),
      sig,
      options,
    );
  }

  async diff(
    rawBaseFile: string,
    rawRevisedFile: string,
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
      signal?: AbortSignal;
    } = {},
  ): Promise<{ data: CliDiffResult; png?: Buffer }> {
    const baseFile = resolveSafeDrawingPath(rawBaseFile);
    const revisedFile = resolveSafeDrawingPath(rawRevisedFile);
    const sig = this.defaultSignal(options.signal);
    const daemon = await this.acquire(sig);
    return runKernelDiff(this.cli, daemon, baseFile, revisedFile, sig, options);
  }

  async render(
    rawFile: string,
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
      signal?: AbortSignal;
    } = {},
  ): Promise<{ data: CliRenderResult; png?: Buffer }> {
    const file = resolveSafeDrawingPath(rawFile);
    const sig = this.defaultSignal(options.signal);
    const daemon = await this.acquire(sig);
    return runKernelRender(
      this.cli,
      daemon,
      this.sourcePayload(file, options.layout),
      file,
      sig,
      options,
    );
  }

  async exportPdf(
    rawFile: string,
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
      signal?: AbortSignal;
    },
  ): Promise<CliExportPdfResult> {
    const file = resolveSafeDrawingPath(rawFile);
    const sig = this.defaultSignal(options.signal);
    const daemon = await this.acquire(sig);
    return runKernelExportPdf(
      this.cli,
      daemon,
      this.sourcePayload(file, options.layout),
      file,
      sig,
      options,
    );
  }

  async batch(
    paths: readonly string[],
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
      signal?: AbortSignal;
    },
  ): Promise<CliBatchResult> {
    const sig = this.defaultSignal(options.signal);
    const prev = this.backgroundChain;
    let release!: () => void;
    this.backgroundChain = prev.then(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    await prev;
    try {
      return await runKernelBatch(this.cli, paths, sig, options);
    } finally {
      release();
    }
  }

  async openVector(
    rawFile: string,
    layout?: string,
    signal?: AbortSignal,
  ): Promise<
    | { supported: false; reason: "cli" | "serve" }
    | {
        supported: true;
        daemon: KernelDaemon;
        source: Record<string, unknown>;
        raw: RawVectorOpenEnvelope;
      }
  > {
    const file = resolveSafeDrawingPath(rawFile);
    const sig = this.defaultSignal(signal);
    const daemon = await this.acquire(sig);
    if (!daemon) return { supported: false, reason: "serve" };
    if (daemon.capabilities.vector < 1)
      return { supported: false, reason: "cli" };
    const source = this.sourcePayload(file, layout);
    const raw = await daemon.request<RawVectorOpenEnvelope>(
      { method: "vector_open", ...source },
      sig,
      "foreground",
    );
    return { supported: true, daemon, source, raw };
  }

  async readVectorTiles(
    daemon: KernelDaemon,
    source: Record<string, unknown>,
    ids: readonly number[],
    signal?: AbortSignal,
  ): Promise<Buffer> {
    const sig = this.defaultSignal(signal);
    const { binary } = await daemon.requestBinary(
      { method: "vector_tiles", ...source, ids: [...ids] },
      sig,
      "realtime",
    );
    return binary;
  }

  dispose(): void {
    this.lifetime.abort();
    for (const daemon of this.daemons.values()) daemon.dispose();
    this.daemons.clear();
    this.probes.clear();
  }
}
