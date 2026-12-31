import type { Bounds } from "../shared/cli-types.ts";
import type { ViewerMarkup } from "../shared/types.ts";
import * as fs from "node:fs";
import { z } from "zod";
import { MiaotuPluginError } from "../shared/types.ts";
import { resolvePathWithCwd } from "./session-cwd.ts";
import { withJsonFile } from "./viewer-options.ts";

const finiteCoord = z.number().finite();
const worldPointSchema = z.tuple([finiteCoord, finiteCoord]);

export const ToolMarkInputZod = z.discriminatedUnion("kind", [
  z
    .strictObject({
      kind: z.literal("cloud"),
      a: worldPointSchema,
      b: worldPointSchema,
    })
    .refine(
      (m) => m.a[0] !== m.b[0] && m.a[1] !== m.b[1],
      "cloud mark requires non-zero area (a[0] !== b[0] and a[1] !== b[1])",
    ),
  z
    .strictObject({
      kind: z.literal("arrow"),
      a: worldPointSchema,
      b: worldPointSchema,
    })
    .refine(
      (m) => m.a[0] !== m.b[0] || m.a[1] !== m.b[1],
      "arrow mark requires distinct start and end points",
    ),
  z.strictObject({
    kind: z.literal("text"),
    a: worldPointSchema,
    text: z.string().trim().min(1).max(256),
    height: z.number().finite().positive().optional(),
  }),
]);

export type ToolMarkInput = z.infer<typeof ToolMarkInputZod>;

export const ToolMarksArrayZod = z.array(ToolMarkInputZod).max(2000);

export const ToolMarksJsonSchema: Record<string, unknown> = {
  type: "array",
  description:
    "Optional world-coordinate redline markups: cloud { kind: 'cloud', a: [x1, y1], b: [x2, y2] }, arrow { kind: 'arrow', a: [x1, y1], b: [x2, y2] }, or text { kind: 'text', a: [x, y], text: '...', height?: number }.",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["kind", "a"],
    properties: {
      kind: { type: "string", enum: ["cloud", "arrow", "text"] },
      a: {
        type: "array",
        items: { type: "number" },
        description: "Start or anchor world point [x, y].",
      },
      b: {
        type: "array",
        items: { type: "number" },
        description:
          "Opposite corner or arrow tip world point [x, y] (required for cloud and arrow).",
      },
      text: {
        type: "string",
        description: "Annotation string (required for kind='text').",
      },
      height: {
        type: "number",
        description:
          "Optional positive text height in drawing units (auto-scaled when omitted).",
      },
    },
  },
};

function scaleFromSpan(span: number, ratio: number): number {
  const scaled = Number((span * ratio).toFixed(3));
  return scaled > 0 ? scaled : 0.25;
}

function inferDefaultTextHeight(
  marks: readonly ToolMarkInput[],
  bbox?: readonly [number, number, number, number],
  fallbackBounds?: Bounds | null,
): number {
  if (bbox) {
    const span = Math.max(bbox[2] - bbox[0], bbox[3] - bbox[1]);
    if (span > 0) return scaleFromSpan(span, 0.03);
  }
  let maxSpan = 0;
  for (const m of marks) {
    if (m.kind !== "text") {
      const span = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
      if (span > maxSpan) maxSpan = span;
    }
  }
  if (maxSpan > 0) {
    return scaleFromSpan(maxSpan, 0.08);
  }
  if (fallbackBounds) {
    const span = Math.max(
      fallbackBounds.max_x - fallbackBounds.min_x,
      fallbackBounds.max_y - fallbackBounds.min_y,
    );
    if (span > 0) return scaleFromSpan(span, 0.022);
  }
  return 60;
}

function parseRawMarkupText(rawText: string, sourceLabel: string): unknown[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      `Invalid markupJson (${sourceLabel}): malformed JSON (${detail})`,
    );
  }
  if (Array.isArray(parsed)) return parsed;
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "marks" in parsed &&
    Array.isArray((parsed as { marks: unknown }).marks)
  ) {
    return (parsed as { marks: unknown[] }).marks;
  }
  throw new MiaotuPluginError(
    "INVALID_ARGS",
    `Invalid markupJson (${sourceLabel}): expected a JSON array of marks or { "marks": [...] }`,
  );
}

export function normalizeMarksInput(options: {
  marks?: readonly ToolMarkInput[];
  markupJson?: string;
  sessionCwd?: string;
  bbox?: readonly [number, number, number, number];
  fallbackBounds?: Bounds | null;
}): ViewerMarkup[] {
  const combinedRaw: ToolMarkInput[] = [];

  if (options.markupJson) {
    const trimmed = options.markupJson.trim();
    let rawItems: unknown[];
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      rawItems = parseRawMarkupText(trimmed, "inline");
    } else {
      const filePath = resolvePathWithCwd(trimmed, options.sessionCwd);
      if (!fs.existsSync(filePath)) {
        throw new MiaotuPluginError(
          "FILE_NOT_FOUND",
          `Markup JSON file not found: ${filePath}`,
        );
      }
      rawItems = parseRawMarkupText(
        fs.readFileSync(filePath, "utf8"),
        filePath,
      );
    }
    const validated = ToolMarksArrayZod.safeParse(rawItems);
    if (!validated.success) {
      const issue = validated.error.issues[0];
      const loc = issue?.path.length ? `${issue.path.join(".")}: ` : "";
      throw new MiaotuPluginError(
        "INVALID_ARGS",
        `Invalid markupJson: ${loc}${issue?.message ?? "validation failed"}`,
      );
    }
    combinedRaw.push(...validated.data);
  }

  if (options.marks?.length) {
    combinedRaw.push(...options.marks);
  }

  if (combinedRaw.length === 0) return [];
  if (combinedRaw.length > 2000) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "Invalid marks: maximum 2000 markups allowed",
    );
  }

  const defaultHeight = inferDefaultTextHeight(
    combinedRaw,
    options.bbox,
    options.fallbackBounds,
  );
  let totalChars = 0;
  const normalized: ViewerMarkup[] = combinedRaw.map((item) => {
    if (item.kind === "text") {
      totalChars += Array.from(item.text).length;
      return {
        kind: "text",
        a: item.a,
        height: item.height ?? defaultHeight,
        text: item.text,
      };
    }
    return item;
  });

  if (totalChars > 8192) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      "Invalid marks: total annotation text exceeds 8192 characters",
    );
  }

  return normalized;
}

export async function withNormalizedMarkupFile<T>(
  options: {
    marks?: readonly ToolMarkInput[];
    markupJson?: string;
    sessionCwd?: string;
    bbox?: readonly [number, number, number, number];
    fallbackBounds?: Bounds | null;
  },
  run: (markupPath?: string) => Promise<T>,
): Promise<T> {
  const normalized = normalizeMarksInput(options);
  if (normalized.length === 0) {
    return run(undefined);
  }
  return withJsonFile("markup.json", JSON.stringify(normalized), (tempFile) =>
    run(tempFile),
  );
}
