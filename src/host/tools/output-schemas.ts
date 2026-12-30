export const BoundsOutputSchema: Record<string, unknown> = {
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

const NullableBoundsOutputSchema: Record<string, unknown> = {
  oneOf: [BoundsOutputSchema, { type: "null" }],
};

const NullableStringSchema: Record<string, unknown> = {
  oneOf: [{ type: "string" }, { type: "null" }],
};

const NullableIntSchema: Record<string, unknown> = {
  oneOf: [{ type: "integer" }, { type: "null" }],
};

export const DiagnosticsOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  properties: {
    truncated: { type: "boolean" },
    entity_limit_hit: { type: "boolean" },
    segment_budget_hit: { type: "boolean" },
    triangle_budget_hit: { type: "boolean" },
    missing_xrefs: { type: "array", items: { type: "string" } },
    missing_font_count: { type: "integer" },
    recovery_warnings: { type: "integer" },
  },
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
  ],
  properties: {
    action: { type: "string", enum: ["status", "open"] },
    open: { type: "boolean" },
    file: NullableStringSchema,
    preview_png: { type: "string" },
    layout: NullableStringSchema,
    active_sheet: NullableIntSchema,
    sheet_title: NullableStringSchema,
    units: NullableStringSchema,
    theme: {
      oneOf: [{ type: "string", enum: ["dark", "light"] }, { type: "null" }],
    },
    entity_count: NullableIntSchema,
    layer_count: NullableIntSchema,
    sheet_count: NullableIntSchema,
    hidden_layers: { type: "array", items: { type: "string" } },
    dimmed_layers: { type: "array", items: { type: "string" } },
    visible_bbox: {
      oneOf: [{ type: "array", items: { type: "number" } }, { type: "null" }],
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

export const InspectOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: [
    "file",
    "format",
    "dwg_version",
    "units",
    "active_layout",
    "layouts",
    "bounds",
    "entity_count",
    "layer_count",
    "sheet_count",
    "block_ref_count",
    "diagnostics",
  ],
  properties: {
    file: { type: "string" },
    sha256: { type: "string" },
    format: { type: "string", enum: ["dwg", "dxf", "ncad"] },
    dwg_version: NullableStringSchema,
    units: { type: "string" },
    active_layout: { type: "string" },
    layouts: { type: "array", items: { type: "string" } },
    bounds: BoundsOutputSchema,
    entity_count: { type: "integer" },
    segment_count: { type: "integer" },
    triangle_count: { type: "integer" },
    layer_count: { type: "integer" },
    text_count: { type: "integer" },
    sheet_count: { type: "integer" },
    block_ref_count: { type: "integer" },
    diagnostics: DiagnosticsOutputSchema,
  },
};

export const SheetsOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["active_layout", "sheets", "diagnostics"],
  properties: {
    source_file: { type: "string" },
    active_layout: { type: "string" },
    sheets: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: [
          "index",
          "title",
          "bounds",
          "width",
          "height",
          "entity_count",
        ],
        properties: {
          index: { type: "integer" },
          title: NullableStringSchema,
          bounds: BoundsOutputSchema,
          width: { type: "number" },
          height: { type: "number" },
          aspect_ratio: { type: "number" },
          entity_count: { type: "integer" },
        },
      },
    },
    diagnostics: DiagnosticsOutputSchema,
  },
};

export const LayersOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["active_layout", "units", "layers", "diagnostics"],
  properties: {
    source_file: { type: "string" },
    active_layout: { type: "string" },
    units: { type: "string" },
    layers: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: [
          "name",
          "visible",
          "entity_count",
          "total_length",
          "closed_area",
        ],
        properties: {
          index: { type: "integer" },
          name: { type: "string" },
          visible: { type: "boolean" },
          entity_count: { type: "integer" },
          segment_count: { type: "integer" },
          total_length: { type: "number" },
          closed_area: { type: "number" },
        },
      },
    },
    diagnostics: DiagnosticsOutputSchema,
  },
};

export const SearchOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["query", "total_matches", "matches", "diagnostics"],
  properties: {
    source_file: { type: "string" },
    query: { type: "string" },
    total_matches: { type: "integer" },
    offset: { type: "integer" },
    limit: { type: "integer" },
    matches: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: ["handle", "text", "layer", "bounds", "sheet_index"],
        properties: {
          handle: { type: "string" },
          text: { type: "string" },
          layer: { type: "string" },
          bounds: BoundsOutputSchema,
          sheet_index: NullableIntSchema,
        },
      },
    },
    diagnostics: DiagnosticsOutputSchema,
  },
};

export const BlocksOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: ["total_definitions", "total_references", "summary", "diagnostics"],
  properties: {
    source_file: { type: "string" },
    total_definitions: { type: "integer" },
    total_references: { type: "integer" },
    summary: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: ["name", "count", "layers", "attribute_tags"],
        properties: {
          name: { type: "string" },
          count: { type: "integer" },
          layers: { type: "array", items: { type: "string" } },
          attribute_tags: { type: "array", items: { type: "string" } },
        },
      },
    },
    instances: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: ["handle", "name", "layer", "position", "attributes"],
        properties: {
          handle: { type: "string" },
          name: { type: "string" },
          layer: { type: "string" },
          position: { type: "array", items: { type: "number" } },
          rotation_deg: { type: "number" },
          sheet_index: NullableIntSchema,
          attributes: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: true,
              required: ["tag", "value"],
              properties: {
                tag: { type: "string" },
                value: { type: "string" },
              },
            },
          },
        },
      },
    },
    diagnostics: DiagnosticsOutputSchema,
  },
};

export const QueryOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: [
    "total_matched",
    "total_length",
    "total_closed_area",
    "entities",
    "diagnostics",
  ],
  properties: {
    source_file: { type: "string" },
    total_matched: { type: "integer" },
    total_length: { type: "number" },
    total_closed_area: { type: "number" },
    aggregate_bounds: NullableBoundsOutputSchema,
    entities: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: [
          "handle",
          "kind",
          "layer",
          "bounds",
          "length",
          "closed_area",
          "nearby_texts",
        ],
        properties: {
          handle: { type: "string" },
          kind: { type: "string" },
          layer: { type: "string" },
          bounds: BoundsOutputSchema,
          width: { type: "number" },
          height: { type: "number" },
          length: { type: "number" },
          closed_area: { type: "number" },
          nearby_texts: { type: "array", items: { type: "string" } },
        },
      },
    },
    diagnostics: DiagnosticsOutputSchema,
  },
};

export const DiffOutputSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  required: [
    "base_file",
    "revised_file",
    "common_segments",
    "removed_segments",
    "added_segments",
    "hotspots",
    "render_path",
  ],
  properties: {
    base_file: { type: "string" },
    revised_file: { type: "string" },
    tolerance: { type: "number" },
    common_segments: { type: "integer" },
    removed_segments: { type: "integer" },
    added_segments: { type: "integer" },
    diff_bounds: NullableBoundsOutputSchema,
    aligned_sheets: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: ["title", "dx", "dy"],
        properties: {
          title: { type: "string" },
          dx: { type: "number" },
          dy: { type: "number" },
        },
      },
    },
    hotspots: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: true,
        required: ["index", "bounds", "changed_segments"],
        properties: {
          index: { type: "integer" },
          bounds: BoundsOutputSchema,
          changed_segments: { type: "integer" },
        },
      },
    },
    render_path: NullableStringSchema,
    diagnostics: DiagnosticsOutputSchema,
  },
};
