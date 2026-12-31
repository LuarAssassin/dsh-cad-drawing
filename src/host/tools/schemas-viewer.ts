import type { Bounds } from "../../shared/cli-types.ts";
import type {
  ActiveViewerState,
  PreviewArtifact,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import { z } from "zod";
import { ToolMarksArrayZod, ToolMarksJsonSchema } from "../markup-input.ts";
import {
  bboxTupleSchema,
  hexHandleSchema,
  nonEmptyString,
  nonNegativeInt,
} from "./schemas-read.ts";

export const ViewerInputZod = z.strictObject({
  file: nonEmptyString.optional(),
  layout: nonEmptyString.optional(),
  sheet: nonNegativeInt.optional(),
  bbox: bboxTupleSchema.optional(),
  handle: hexHandleSchema.optional(),
  theme: z.enum(["dark", "light"]).optional(),
  hideLayers: z.array(nonEmptyString).optional(),
  dimLayers: z.array(nonEmptyString).optional(),
  marks: ToolMarksArrayZod.optional(),
  markupJson: nonEmptyString.optional(),
  clearMarks: z.boolean().optional(),
  appendMarks: z.boolean().optional(),
});

export type ViewerToolInput = z.infer<typeof ViewerInputZod>;

export interface ViewerToolOutput {
  action: "status" | "open";
  open: boolean;
  file: string | null;
  preview_png?: string;
  title?: string | null;
  layout: string | null;
  active_sheet: number | null;
  sheet_title: string | null;
  units: string | null;
  theme: "dark" | "light" | null;
  entity_count: number | null;
  layer_count: number | null;
  sheet_count: number | null;
  hidden_layers: string[];
  dimmed_layers: string[];
  visible_bbox: [number, number, number, number] | null;
  highlighted_handle: string | null;
  highlighted_bounds: Bounds | null;
  marks_count: number;
  marks: ViewerMarkup[];
  measurements: ViewerSyncedMeasurement[];
  artifact_meta?: Omit<PreviewArtifact, "imageDataUrl">;
}

export function toViewerOutput(
  action: "status" | "open",
  state: ActiveViewerState | null,
  artifact?: PreviewArtifact,
): ViewerToolOutput {
  const open = Boolean(state?.open && state.filePath);
  const strippedArtifact = artifact
    ? (() => {
        const { imageDataUrl: _omitted, ...rest } = artifact;
        return rest;
      })()
    : undefined;
  return {
    action,
    open,
    file: open ? (state?.filePath ?? null) : null,
    ...(artifact?.filePath ? { preview_png: artifact.filePath } : {}),
    ...(state?.title ? { title: state.title } : {}),
    layout: open ? (state?.layout ?? null) : null,
    active_sheet: open ? (state?.activeSheet ?? null) : null,
    sheet_title: open ? (state?.sheetTitle ?? null) : null,
    units: open ? (state?.units ?? null) : null,
    theme: open ? (state?.theme ?? null) : null,
    entity_count: open ? (state?.entityCount ?? null) : null,
    layer_count: open ? (state?.layerCount ?? null) : null,
    sheet_count: open ? (state?.sheetCount ?? null) : null,
    hidden_layers: open ? (state?.hiddenLayers ?? []) : [],
    dimmed_layers: open ? (state?.dimmedLayers ?? []) : [],
    visible_bbox: open ? (state?.visibleBbox ?? null) : null,
    highlighted_handle: open
      ? (state?.highlightHandle ?? artifact?.highlightHandle ?? null)
      : null,
    highlighted_bounds: open
      ? (state?.highlightBounds ?? artifact?.highlightBounds ?? null)
      : null,
    marks_count: open ? (state?.marksCount ?? state?.marks?.length ?? 0) : 0,
    marks: open ? (state?.marks ?? []) : [],
    measurements: open ? (state?.measurements ?? []) : [],
    ...(strippedArtifact ? { artifact_meta: strippedArtifact } : {}),
  };
}

export function stateFromViewerOutput(
  out: ViewerToolOutput,
): ActiveViewerState | null {
  if (!out.open || !out.file) return null;
  return {
    open: true,
    filePath: out.file,
    ...(out.title ? { title: out.title } : {}),
    ...(out.layout ? { layout: out.layout } : {}),
    activeSheet: out.active_sheet,
    sheetTitle: out.sheet_title,
    ...(out.units ? { units: out.units } : {}),
    ...(out.theme ? { theme: out.theme } : {}),
    ...(out.entity_count !== null ? { entityCount: out.entity_count } : {}),
    ...(out.layer_count !== null ? { layerCount: out.layer_count } : {}),
    ...(out.sheet_count !== null ? { sheetCount: out.sheet_count } : {}),
    hiddenLayers: out.hidden_layers,
    dimmedLayers: out.dimmed_layers,
    visibleBbox: out.visible_bbox,
    ...(out.highlighted_handle
      ? { highlightHandle: out.highlighted_handle }
      : {}),
    ...(out.highlighted_bounds
      ? { highlightBounds: out.highlighted_bounds }
      : {}),
    marksCount: out.marks_count,
    ...(out.marks.length ? { marks: out.marks } : {}),
    ...(out.measurements.length ? { measurements: out.measurements } : {}),
    updatedAt: new Date().toISOString(),
  };
}

export function hasViewFocusOptions(input: ViewerToolInput): boolean {
  return (
    input.layout !== undefined ||
    input.sheet !== undefined ||
    input.bbox !== undefined ||
    input.handle !== undefined ||
    input.theme !== undefined ||
    input.hideLayers !== undefined ||
    input.dimLayers !== undefined ||
    input.marks !== undefined ||
    input.markupJson !== undefined ||
    input.clearMarks !== undefined ||
    input.appendMarks !== undefined
  );
}

export const ViewerParamsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    file: {
      type: "string",
      description:
        "Optional path to a local DWG or DXF drawing to open or focus in the DSH right-sidebar viewer. Omit to read or update the currently open drawing.",
    },
    layout: {
      type: "string",
      description: "Optional layout name to display.",
    },
    sheet: {
      type: "integer",
      description: "Optional 0-based sheet index to focus.",
    },
    bbox: {
      type: "array",
      items: { type: "number" },
      description:
        "Optional world coordinate box [min_x, min_y, max_x, max_y] to frame.",
    },
    handle: {
      type: "string",
      description:
        "Optional hex entity handle to highlight and confirm on the sidebar canvas.",
    },
    theme: {
      type: "string",
      enum: ["dark", "light"],
      description: "Optional viewer rendering theme.",
    },
    hideLayers: {
      type: "array",
      items: { type: "string" },
      description: "Optional layer names to hide in the viewer.",
    },
    dimLayers: {
      type: "array",
      items: { type: "string" },
      description: "Optional layer names to dim in the viewer.",
    },
    marks: ToolMarksJsonSchema,
    markupJson: {
      type: "string",
      description:
        "Optional JSON file path or JSON string containing world-coordinate markups to project onto the sidebar canvas (prefer inline 'marks' array).",
    },
    clearMarks: {
      type: "boolean",
      description:
        "When true, clear all existing redline markups from the active sidebar canvas (before applying any new 'marks').",
      default: false,
    },
    appendMarks: {
      type: "boolean",
      description:
        "When true, append 'marks' to existing markups on the same open drawing instead of replacing them.",
      default: false,
    },
  },
};

const BoundsSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["min_x", "min_y", "max_x", "max_y"],
  properties: {
    min_x: { type: "number" },
    min_y: { type: "number" },
    max_x: { type: "number" },
    max_y: { type: "number" },
  },
};

const NullableString: Record<string, unknown> = {
  oneOf: [{ type: "string" }, { type: "null" }],
};

const NullableInt: Record<string, unknown> = {
  oneOf: [{ type: "integer" }, { type: "null" }],
};

export const ViewerOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: [
    "action",
    "open",
    "file",
    "layout",
    "active_sheet",
    "hidden_layers",
    "dimmed_layers",
    "visible_bbox",
    "highlighted_handle",
  ],
  properties: {
    action: { type: "string", enum: ["status", "open"] },
    open: { type: "boolean" },
    file: NullableString,
    preview_png: { type: "string" },
    layout: NullableString,
    active_sheet: NullableInt,
    sheet_title: NullableString,
    units: NullableString,
    theme: {
      oneOf: [{ type: "string", enum: ["dark", "light"] }, { type: "null" }],
    },
    entity_count: NullableInt,
    layer_count: NullableInt,
    sheet_count: NullableInt,
    hidden_layers: { type: "array", items: { type: "string" } },
    dimmed_layers: { type: "array", items: { type: "string" } },
    visible_bbox: {
      oneOf: [{ type: "array", items: { type: "number" } }, { type: "null" }],
    },
    highlighted_handle: NullableString,
    highlighted_bounds: {
      oneOf: [BoundsSchema, { type: "null" }],
    },
    marks_count: { type: "integer" },
    marks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: ["kind", "a"],
        properties: {
          kind: { type: "string", enum: ["cloud", "arrow", "text"] },
          a: { type: "array", items: { type: "number" } },
          b: { type: "array", items: { type: "number" } },
          height: { type: "number" },
          text: { type: "string" },
        },
      },
    },
    measurements: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: ["category", "kind", "value", "segments"],
        properties: {
          category: { type: "string" },
          kind: {
            type: "string",
            enum: ["distance", "polyline", "area", "arc", "angle"],
          },
          value: { type: "number" },
          segments: { type: "array", items: { type: "number" } },
          points: {
            type: "array",
            items: { type: "array", items: { type: "number" } },
          },
          active: { type: "boolean" },
        },
      },
    },
  },
};
