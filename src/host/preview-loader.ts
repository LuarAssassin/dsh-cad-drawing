import type {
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
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  isCadDrawingPath,
  parseDshFileResourceAddress,
} from "../shared/file-resource.ts";
import { MiaotuPluginError } from "../shared/types.ts";
import { PreviewDrawingInputSchema } from "../typert/contract.ts";
import { extractWarning, renderArtifact } from "./tools/presentation.ts";
import { formatBboxFlag, parseToolInput } from "./tools/schemas-read.ts";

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

function drawingPath(value: string): string {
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
  return path.isAbsolute(file) || path.win32.isAbsolute(file)
    ? file
    : path.resolve(file);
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

async function readMetadata(
  cli: CliRunner,
  args: string[],
): Promise<Partial<PreviewArtifact>> {
  const [info, sheets, layers] = await Promise.all([
    cli.runJson<CliInspectResult>(["inspect", ...args]).catch(() => undefined),
    cli.runJson<CliSheetsResult>(["sheets", ...args]).catch(() => undefined),
    cli.runJson<CliLayersResult>(["layers", ...args]).catch(() => undefined),
  ]);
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
      .slice(0, 60)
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
): Promise<PreviewArtifact> {
  const input = parseToolInput(PreviewDrawingInputSchema, raw);
  const file = drawingPath(input.path);
  const { bbox, sheet, layout, hideLayers = [] } = input;
  if (bbox && (bbox[0] >= bbox[2] || bbox[1] >= bbox[3])) {
    throw new MiaotuPluginError("INVALID_ARGS", "Empty drawing bounds.");
  }
  const directory = path.join(dshHome, "cache", "miaotu-preview");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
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
    ...layoutArgs,
  ];
  if (sheet !== undefined) args.push("--sheet", String(sheet));
  if (bbox) args.push("--bbox", formatBboxFlag(bbox));
  for (const layer of hideLayers) args.push("--hide-layer", layer);
  pending.add(out);
  try {
    const rendered = await cli.runJson<CliRenderResult>(args);
    const imageDataUrl = readPngDataUrl(out);
    if (!imageDataUrl)
      throw new MiaotuPluginError(
        "CLI_ERROR",
        "Missing, invalid or oversized preview PNG (12 MiB limit).",
      );
    const meta =
      input.includeMetadata === false
        ? {}
        : await readMetadata(cli, [file, ...layoutArgs]);
    pruneCache(directory, out);
    const artifact = renderArtifact({ ...input, file, hideLayers }, rendered);
    return {
      ...artifact,
      ...meta,
      title: file.split(/[\\/]/).at(-1) ?? file,
      filePath: out,
      imageDataUrl,
      entityCount: meta.entityCount ?? artifact.entityCount,
      warning: artifact.warning ?? meta.warning,
    };
  } catch (err) {
    fs.rmSync(out, { force: true });
    throw err;
  } finally {
    pending.delete(out);
  }
}
