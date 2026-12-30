import type {
  CliBaseEnvelope,
  CliInspectResult,
  CliLayersResult,
  CliRenderResult,
  CliSheetsResult,
} from "../shared/cli-types.ts";
import type {
  PreviewArtifact,
  PreviewDrawingInput,
  RenderThemeMode,
} from "../shared/types.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { RenderSessionPool } from "./render-session.ts";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  isCadDrawingPath,
  parseDshFileResourceAddress,
} from "../shared/file-resource.ts";
import { toLosslessJson } from "../shared/lossless-json.ts";
import { MiaotuPluginError } from "../shared/types.ts";
import { PreviewDrawingInputSchema } from "../typert/contract.ts";
import { resolvePathWithCwd } from "./session-cwd.ts";
import { extractWarning, renderArtifact } from "./tools/presentation.ts";
import { parseToolInput } from "./tools/schemas-read.ts";
import { sourceOptions, viewOptions, withViewFlags } from "./viewer-options.ts";

const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const pending = new Set<string>();

export function readPngDataUrl(
  filePath: string,
  maxBytes = 12 * 1024 * 1024,
): string | undefined {
  try {
    const fd = fs.openSync(
      filePath,
      fs.constants.O_RDONLY | fs.constants.O_NONBLOCK,
    );
    try {
      const info = fs.fstatSync(fd);
      if (
        !info.isFile() ||
        info.size < PNG_SIGNATURE.length ||
        info.size > maxBytes
      )
        return undefined;
      const data = Buffer.alloc(info.size);
      let offset = 0;
      while (offset < data.length) {
        const count = fs.readSync(
          fd,
          data,
          offset,
          data.length - offset,
          offset,
        );
        if (!count) return undefined;
        offset += count;
      }
      if (data.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
        return `data:image/png;base64,${data.toString("base64")}`;
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

export function hydratePreview(
  artifact: PreviewArtifact | null,
): PreviewArtifact | null {
  if (!artifact || artifact.kind === "pdf" || artifact.imageDataUrl)
    return artifact;
  const imageDataUrl = readPngDataUrl(artifact.filePath);
  return imageDataUrl ? { ...artifact, imageDataUrl } : artifact;
}

export function drawingPath(value: string, sessionCwd?: string): string {
  let file = value;
  if (value.startsWith("dsh-resource://file/")) {
    const resource = parseDshFileResourceAddress(value);
    if (!resource)
      throw new MiaotuPluginError("INVALID_ARGS", "Invalid DSH file address.");
    if (resource.isRemoteHost)
      throw new MiaotuPluginError(
        "INVALID_ARGS",
        "Remote host drawings cannot be opened. Choose a local CAD file.",
      );
    file = resource.path;
  }
  if (!isCadDrawingPath(file) || file.includes("\0") || file.includes("://")) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "Expected a local DWG, DXF or NCAD drawing.",
    );
  }
  return resolvePathWithCwd(file, sessionCwd);
}

function pruneCache(directory: string, keep: string) {
  const previous = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.png$/i.test(entry.name))
    .map((entry) => path.join(directory, entry.name))
    .filter((file) => file !== keep && !pending.has(file))
    .map((file) => ({
      file,
      time: fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0,
    }))
    .sort((a, b) => b.time - a.time);
  for (const { file } of previous.slice(7)) fs.rmSync(file, { force: true });
}

interface OpenResult extends CliBaseEnvelope {
  inspect: Omit<CliInspectResult, keyof CliBaseEnvelope>;
  sheets: Omit<CliSheetsResult, keyof CliBaseEnvelope>;
  layers: Omit<CliLayersResult, keyof CliBaseEnvelope>;
}

function metadata(
  info?: OpenResult["inspect"],
  sheets?: OpenResult["sheets"],
  layers?: OpenResult["layers"],
): Partial<PreviewArtifact> {
  return {
    units: info?.units ?? layers?.units,
    layerCount: info?.layer_count ?? layers?.layers.length,
    sheets: sheets?.sheets.map(
      ({ index, title, width, height, entity_count }) => ({
        index,
        title,
        width,
        height,
        entityCount: entity_count,
      }),
    ),
    layers: layers?.layers
      .sort((a, b) => b.entity_count - a.entity_count)
      .map(({ name, visible, entity_count }) => ({
        name,
        visible,
        entityCount: entity_count,
      })),
    ...(info
      ? {
          entityCount: info.entity_count,
          warning: extractWarning(info.diagnostics),
        }
      : {}),
  };
}

export async function renderPreview(
  raw: PreviewDrawingInput,
  cli: CliRunner,
  dshHome: string,
  defaultTheme: RenderThemeMode,
  signal: AbortSignal = new AbortController().signal,
  pool?: RenderSessionPool,
): Promise<PreviewArtifact> {
  const input = parseToolInput(PreviewDrawingInputSchema, raw);
  const file = drawingPath(input.path);
  const { bbox, sheet, layout, hideLayers = [] } = input;
  if (bbox && (bbox[0] >= bbox[2] || bbox[1] >= bbox[3])) {
    throw new MiaotuPluginError("INVALID_ARGS", "Empty drawing bounds.");
  }
  const session = await pool?.acquire(signal);
  signal.throwIfAborted();
  const inline = Boolean(session && input.viewportOnly);
  const withMetadata = !input.viewportOnly && input.includeMetadata !== false;
  const directory = path.join(dshHome, "cache", "miaotu-preview");
  if (!inline) fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const out = path.join(directory, `${randomUUID()}.png`);
  const layoutArgs = layout ? ["--layout", layout] : [];
  const args = [
    "render",
    file,
    "--out",
    out,
    "--theme",
    input.theme ?? defaultTheme,
    "--width",
    String(input.width ?? 2048),
    "--height",
    String(input.height ?? 1536),
  ];
  if (input.highlightHandle) args.push("--handle", input.highlightHandle);
  if (!inline) pending.add(out);
  try {
    let meta: Partial<PreviewArtifact> = {};
    let rendered: CliRenderResult;
    let imageDataUrl: string | undefined;
    if (session) {
      const source = sourceOptions(cli, file, layout);
      if (withMetadata) {
        const result = await session.request<OpenResult>(
          { method: "open", ...source },
          signal,
        );
        meta = metadata(result.inspect, result.sheets, result.layers);
      }
      const binaryPng = inline && session.capabilities.vector > 0;
      const exchange = async (request: Record<string, unknown>) => {
        if (!binaryPng)
          return session.request<CliRenderResult & { png_base64?: string }>(
            request,
            signal,
          );
        const { header, binary } = await session.requestBinary<
          CliRenderResult & { png_base64?: string }
        >(request, signal);
        return { ...header, png_base64: binary.toString("base64") };
      };
      const result = await exchange({
        method: "render",
        ...source,
        sheet,
        ...viewOptions(input),
        handle: input.highlightHandle,
        theme: input.theme ?? defaultTheme,
        width: input.width ?? 2048,
        height: input.height ?? 1536,
        out: inline ? undefined : out,
        inline_base64: inline,
        binary_png: binaryPng || undefined,
        fast_png: true,
      });
      rendered = { ...result, out_path: inline ? file : out };
      if (inline) {
        const data = result.png_base64;
        if (
          data &&
          data.length <= 16 * 1024 * 1024 &&
          Buffer.from(data.slice(0, 12), "base64")
            .subarray(0, 8)
            .equals(PNG_SIGNATURE)
        ) {
          imageDataUrl = `data:image/png;base64,${data}`;
        }
      }
    } else {
      rendered = await withViewFlags(input, (flags) =>
        cli.runJson<CliRenderResult>([...args, ...flags], { signal }),
      );
      if (withMetadata) {
        const common = [file, ...layoutArgs];
        const results = await Promise.all([
          cli
            .runJson<CliInspectResult>(["inspect", ...common], { signal })
            .catch(() => undefined),
          cli
            .runJson<CliSheetsResult>(["sheets", ...common], { signal })
            .catch(() => undefined),
          cli
            .runJson<CliLayersResult>(["layers", ...common], { signal })
            .catch(() => undefined),
        ]);
        meta = metadata(...results);
      }
    }
    signal.throwIfAborted();
    if (!inline) imageDataUrl = readPngDataUrl(out);
    if (!imageDataUrl)
      throw new MiaotuPluginError(
        "CLI_ERROR",
        "Missing, invalid or oversized preview PNG (12 MiB limit).",
      );
    if (!input.viewportOnly) pruneCache(directory, out);
    const artifact = renderArtifact(
      { ...input, file, hideLayers, handle: input.highlightHandle },
      rendered,
    );
    const mergedWarning = artifact.warning ?? meta.warning;
    return toLosslessJson({
      ...artifact,
      ...meta,
      dimmedLayers: input.dimLayers ?? [],
      ...(input.marks ? { marks: input.marks } : {}),
      snapSupported: Boolean(session),
      title: file.split(/[\\/]/).at(-1) ?? file,
      filePath: inline ? file : out,
      imageDataUrl,
      entityCount: meta.entityCount ?? artifact.entityCount,
      ...(mergedWarning ? { warning: mergedWarning } : {}),
    });
  } catch (err) {
    if (!input.viewportOnly) fs.rmSync(out, { force: true });
    throw err;
  } finally {
    if (input.viewportOnly && !inline) fs.rmSync(out, { force: true });
    pending.delete(out);
  }
}
