import type { PreviewDrawingInput } from "../shared/types.ts";
import type { CliRunner } from "./cli-runner.ts";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatBboxFlag } from "./tools/schemas-read.ts";

export function sourceOptions(cli: CliRunner, file: string, layout?: string) {
  return {
    file,
    layout,
    font_dirs: cli
      .getFontDirs()
      .map((dir) => dir.trim())
      .filter(Boolean),
  };
}

export function viewOptions(input: PreviewDrawingInput) {
  return {
    hide_layers: input.hideLayers ?? [],
    dim_layers: input.dimLayers ?? [],
    bbox: input.bbox,
    markup_json: input.marks?.length ? JSON.stringify(input.marks) : undefined,
  };
}

export async function withJsonFile<T>(
  name: string,
  data: string,
  run: (file: string) => Promise<T>,
) {
  const dir = await mkdtemp(join(tmpdir(), "miaotu-"));
  try {
    const file = join(dir, name);
    await writeFile(file, data, { mode: 0o600 });
    return await run(file);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

export function withViewFlags<T>(
  input: PreviewDrawingInput,
  run: (flags: string[]) => Promise<T>,
) {
  const { hide_layers, dim_layers, bbox, markup_json } = viewOptions(input);
  const flags: string[] = [];
  if (input.layout) flags.push("--layout", input.layout);
  if (input.sheet !== undefined) flags.push("--sheet", String(input.sheet));
  if (bbox) flags.push("--bbox", formatBboxFlag(bbox));
  for (const layer of hide_layers) flags.push("--hide-layer", layer);
  for (const layer of dim_layers) flags.push("--dim-layer", layer);
  if (!markup_json) return run(flags);
  return withJsonFile("markup.json", markup_json, (file) =>
    run([...flags, "--markup-json", file]),
  );
}
