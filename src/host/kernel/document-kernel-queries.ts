import type {
  CliBlocksResult,
  CliInspectResult,
  CliLayersResult,
  CliQueryResult,
  CliSearchResult,
  CliServeOpenResult,
  CliSheetsResult,
} from "../../shared/cli-types.ts";
import type { WorldBbox } from "../../shared/file-resource.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { KernelDaemon, KernelPriority } from "./kernel-daemon.ts";

export interface KernelReadCallContext {
  cli: CliRunner;
  daemon: KernelDaemon | undefined;
  sourcePayload: Record<string, unknown>;
  file: string;
  sig: AbortSignal;
  cwd?: string;
}

export async function runKernelInspect(
  ctx: KernelReadCallContext,
  options: { layout?: string; priority?: KernelPriority },
): Promise<CliInspectResult> {
  if (ctx.daemon && ctx.daemon.capabilities.serveProtocol >= 2) {
    return ctx.daemon.request<CliInspectResult>(
      { method: "inspect", ...ctx.sourcePayload },
      ctx.sig,
      options.priority ?? "foreground",
    );
  }
  if (ctx.daemon) {
    const opened = await runKernelOpenDocument(ctx, options);
    return {
      ok: true,
      schema_version: opened.schema_version,
      elapsed_ms: opened.elapsed_ms,
      doc_rev: opened.doc_rev,
      ...opened.inspect,
    };
  }
  return ctx.cli.runJson<CliInspectResult>(
    [
      "inspect",
      ctx.file,
      ...(options.layout ? ["--layout", options.layout] : []),
    ],
    { signal: ctx.sig, cwd: ctx.cwd },
  );
}

export async function runKernelSheets(
  ctx: KernelReadCallContext,
  options: { layout?: string; priority?: KernelPriority },
): Promise<CliSheetsResult> {
  if (ctx.daemon && ctx.daemon.capabilities.serveProtocol >= 2) {
    return ctx.daemon.request<CliSheetsResult>(
      { method: "sheets", ...ctx.sourcePayload },
      ctx.sig,
      options.priority ?? "foreground",
    );
  }
  if (ctx.daemon) {
    const opened = await runKernelOpenDocument(ctx, options);
    return {
      ok: true,
      schema_version: opened.schema_version,
      elapsed_ms: opened.elapsed_ms,
      doc_rev: opened.doc_rev,
      ...opened.sheets,
    };
  }
  return ctx.cli.runJson<CliSheetsResult>(
    [
      "sheets",
      ctx.file,
      ...(options.layout ? ["--layout", options.layout] : []),
    ],
    { signal: ctx.sig, cwd: ctx.cwd },
  );
}

export async function runKernelLayers(
  ctx: KernelReadCallContext,
  options: {
    layout?: string;
    onlyVisible?: boolean;
    priority?: KernelPriority;
  },
): Promise<CliLayersResult> {
  if (ctx.daemon && ctx.daemon.capabilities.serveProtocol >= 2) {
    return ctx.daemon.request<CliLayersResult>(
      {
        method: "layers",
        ...ctx.sourcePayload,
        ...(options.onlyVisible !== undefined
          ? { only_visible: options.onlyVisible }
          : {}),
      },
      ctx.sig,
      options.priority ?? "foreground",
    );
  }
  if (ctx.daemon && !options.onlyVisible) {
    const opened = await runKernelOpenDocument(ctx, options);
    return {
      ok: true,
      schema_version: opened.schema_version,
      elapsed_ms: opened.elapsed_ms,
      doc_rev: opened.doc_rev,
      ...opened.layers,
    };
  }
  return ctx.cli.runJson<CliLayersResult>(
    [
      "layers",
      ctx.file,
      ...(options.onlyVisible ? ["--only-visible"] : []),
      ...(options.layout ? ["--layout", options.layout] : []),
    ],
    { signal: ctx.sig, cwd: ctx.cwd },
  );
}

export async function runKernelOpenDocument(
  ctx: KernelReadCallContext,
  options: { layout?: string; priority?: KernelPriority },
): Promise<CliServeOpenResult> {
  if (ctx.daemon) {
    return ctx.daemon.request<CliServeOpenResult>(
      { method: "open", ...ctx.sourcePayload },
      ctx.sig,
      options.priority ?? "foreground",
    );
  }
  const layoutArgs = options.layout ? ["--layout", options.layout] : [];
  const execOpts = { signal: ctx.sig, cwd: ctx.cwd };
  const [inspect, sheets, layers] = await Promise.all([
    ctx.cli.runJson<CliInspectResult>(
      ["inspect", ctx.file, ...layoutArgs],
      execOpts,
    ),
    ctx.cli.runJson<CliSheetsResult>(
      ["sheets", ctx.file, ...layoutArgs],
      execOpts,
    ),
    ctx.cli.runJson<CliLayersResult>(
      ["layers", ctx.file, ...layoutArgs],
      execOpts,
    ),
  ]);
  return {
    ok: true,
    schema_version: 1,
    elapsed_ms: Number(
      (inspect.elapsed_ms + sheets.elapsed_ms + layers.elapsed_ms).toFixed(2),
    ),
    doc_rev: 1,
    inspect,
    sheets,
    layers,
  };
}

export async function runKernelBlocks(
  ctx: KernelReadCallContext,
  options: {
    layout?: string;
    name?: string;
    layers?: readonly string[];
    sheet?: number;
    includeInstances?: boolean;
    offset?: number;
    limit?: number;
    priority?: KernelPriority;
  },
): Promise<CliBlocksResult> {
  if (ctx.daemon && ctx.daemon.capabilities.serveProtocol >= 2) {
    return ctx.daemon.request<CliBlocksResult>(
      {
        method: "blocks",
        ...ctx.sourcePayload,
        ...(options.name ? { name: options.name } : {}),
        ...(options.layers?.length ? { layers: [...options.layers] } : {}),
        ...(options.sheet !== undefined ? { sheet: options.sheet } : {}),
        include_instances: Boolean(options.includeInstances),
        ...(options.offset !== undefined ? { offset: options.offset } : {}),
        ...(options.limit !== undefined ? { limit: options.limit } : {}),
      },
      ctx.sig,
      options.priority ?? "foreground",
    );
  }
  const args = ["blocks", ctx.file];
  if (options.name) args.push("--name", options.name);
  for (const layer of options.layers ?? []) args.push("--layer", layer);
  if (options.sheet !== undefined) args.push("--sheet", String(options.sheet));
  if (options.includeInstances) args.push("--include-instances");
  if (options.offset !== undefined)
    args.push("--offset", String(options.offset));
  if (options.limit !== undefined) args.push("--limit", String(options.limit));
  if (options.layout) args.push("--layout", options.layout);
  return ctx.cli.runJson<CliBlocksResult>(args, {
    signal: ctx.sig,
    cwd: ctx.cwd,
  });
}

export async function runKernelQuery(
  ctx: KernelReadCallContext,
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
  },
): Promise<CliQueryResult> {
  if (ctx.daemon && ctx.daemon.capabilities.serveProtocol >= 2) {
    return ctx.daemon.request<CliQueryResult>(
      {
        method: "query",
        ...ctx.sourcePayload,
        ...(options.handles?.length ? { handles: [...options.handles] } : {}),
        ...(options.bbox ? { bbox: options.bbox } : {}),
        ...(options.layers?.length ? { layers: [...options.layers] } : {}),
        ...(options.kinds?.length ? { kinds: [...options.kinds] } : {}),
        ...(options.nearTextRadius !== undefined
          ? { near_text_radius: options.nearTextRadius }
          : {}),
        ...(options.offset !== undefined ? { offset: options.offset } : {}),
        ...(options.limit !== undefined ? { limit: options.limit } : {}),
      },
      ctx.sig,
      options.priority ?? "foreground",
    );
  }
  const args = ["query", ctx.file];
  for (const h of options.handles ?? []) args.push("--handle", h);
  if (options.bbox) args.push("--bbox", options.bbox.join(","));
  for (const l of options.layers ?? []) args.push("--layer", l);
  for (const k of options.kinds ?? []) args.push("--kind", k);
  if (options.nearTextRadius !== undefined)
    args.push("--near-text-radius", String(options.nearTextRadius));
  if (options.offset !== undefined)
    args.push("--offset", String(options.offset));
  if (options.limit !== undefined) args.push("--limit", String(options.limit));
  if (options.layout) args.push("--layout", options.layout);
  return ctx.cli.runJson<CliQueryResult>(args, {
    signal: ctx.sig,
    cwd: ctx.cwd,
  });
}

export async function runKernelSearch(
  ctx: KernelReadCallContext,
  options: {
    layout?: string;
    query: string;
    regex?: boolean;
    layers?: readonly string[];
    sheet?: number;
    offset?: number;
    limit?: number;
    priority?: KernelPriority;
  },
): Promise<CliSearchResult> {
  if (ctx.daemon) {
    return ctx.daemon.request<CliSearchResult>(
      {
        method: "search",
        ...ctx.sourcePayload,
        query: options.query,
        regex: Boolean(options.regex),
        ...(options.layers?.length ? { layers: [...options.layers] } : {}),
        ...(options.sheet !== undefined ? { sheet: options.sheet } : {}),
        ...(options.offset !== undefined ? { offset: options.offset } : {}),
        ...(options.limit !== undefined ? { limit: options.limit } : {}),
      },
      ctx.sig,
      options.priority ?? "foreground",
    );
  }
  const args = ["search", ctx.file, "--query", options.query];
  if (options.regex) args.push("--regex");
  for (const layer of options.layers ?? []) args.push("--layer", layer);
  if (options.sheet !== undefined) args.push("--sheet", String(options.sheet));
  if (options.offset !== undefined)
    args.push("--offset", String(options.offset));
  if (options.limit !== undefined) args.push("--limit", String(options.limit));
  if (options.layout) args.push("--layout", options.layout);
  return ctx.cli.runJson<CliSearchResult>(args, {
    signal: ctx.sig,
    cwd: ctx.cwd,
  });
}
