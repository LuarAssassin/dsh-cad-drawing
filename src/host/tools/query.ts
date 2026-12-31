import type {
  CliBlocksResult,
  CliLayersResult,
  CliQueryResult,
  CliSheetsResult,
} from "../../shared/cli-types.ts";
import type {
  DshToolDefinition,
  ToolPresentationMeta,
} from "../../shared/types.ts";
import type { SearchWithNextOffset } from "../kernel/search-rank.ts";
import type { CadToolDeps } from "./shared.ts";
import * as path from "node:path";
import { z } from "zod";
import { MiaotuPluginError } from "../../shared/types.ts";
import { executeRankedCadSearch } from "../kernel/search-rank.ts";
import {
  arrSchema,
  BBOX_PARAM_SCHEMA,
  BOOL_S,
  BOUNDS_OUTPUT_SCHEMA,
  buildSafeDeepLink,
  DIAGNOSTICS_OUTPUT_SCHEMA,
  enforceLosslessToolBoundary,
  FILE_PARAM_SCHEMA,
  fmtN,
  formatBoundsText,
  formatDiagnosticsLine,
  HexHandleZod,
  INT_S,
  LayerNamesZod,
  LAYOUT_PARAM_SCHEMA,
  nullableSchema,
  NUM_S,
  objSchema,
  parseToolInput,
  resolveToolDrawing,
  STR_S,
  toMetaRecord,
  toPresentationWarning,
  WorldBboxZod,
} from "./shared.ts";

const QueryInputZod = z.strictObject({
  file: z.string().trim().min(1).optional(),
  layout: z.string().trim().min(1).optional(),
  select: z
    .enum(["entities", "sheets", "layers", "blocks", "texts"])
    .optional(),
  onlyVisible: z.boolean().optional(),
  query: z.string().trim().min(1).optional(),
  regex: z.boolean().optional(),
  name: z.string().trim().min(1).optional(),
  includeInstances: z.boolean().optional(),
  handles: z.array(HexHandleZod).max(1000).optional(),
  bbox: WorldBboxZod.optional(),
  layers: LayerNamesZod.optional(),
  kinds: z.array(z.string().trim().min(1)).max(64).optional(),
  sheet: z.number().int().min(0).optional(),
  nearTextRadius: z.number().finite().min(0).max(1_000_000).optional(),
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
});

type QueryInput = z.infer<typeof QueryInputZod>;

type CadQueryOutput =
  | ({ select: "sheets"; source_file: string } & CliSheetsResult)
  | ({ select: "layers"; source_file: string } & CliLayersResult)
  | ({ select: "blocks"; source_file: string } & CliBlocksResult)
  | ({ select: "texts" } & SearchWithNextOffset)
  | ({ select: "entities"; source_file: string } & CliQueryResult);

const BASE_PROPS: Record<string, unknown> = {
  ok: BOOL_S,
  schema_version: INT_S,
  elapsed_ms: NUM_S,
  id: { oneOf: [INT_S, STR_S] },
  doc_rev: INT_S,
  source_file: STR_S,
  diagnostics: DIAGNOSTICS_OUTPUT_SCHEMA,
};

const BASE_REQ = [
  "select",
  "source_file",
  "ok",
  "schema_version",
  "elapsed_ms",
  "diagnostics",
];

const QUERY_OUTPUT_SCHEMA: Record<string, unknown> = {
  oneOf: [
    objSchema([...BASE_REQ, "active_layout", "sheets"], {
      ...BASE_PROPS,
      select: { type: "string", const: "sheets" },
      active_layout: STR_S,
      sheets: arrSchema(
        objSchema(
          [
            "index",
            "title",
            "bounds",
            "width",
            "height",
            "aspect_ratio",
            "entity_count",
          ],
          {
            index: INT_S,
            title: nullableSchema(STR_S),
            bounds: BOUNDS_OUTPUT_SCHEMA,
            width: NUM_S,
            height: NUM_S,
            aspect_ratio: NUM_S,
            entity_count: INT_S,
          },
        ),
      ),
    }),
    objSchema([...BASE_REQ, "active_layout", "units", "layers"], {
      ...BASE_PROPS,
      select: { type: "string", const: "layers" },
      active_layout: STR_S,
      units: STR_S,
      layers: arrSchema(
        objSchema(["name", "visible", "entity_count"], {
          index: INT_S,
          name: STR_S,
          visible: BOOL_S,
          color_rgb: arrSchema(INT_S),
          entity_count: INT_S,
          segment_count: INT_S,
          total_length: NUM_S,
          closed_area: NUM_S,
        }),
      ),
    }),
    objSchema(
      [...BASE_REQ, "total_definitions", "total_references", "summary"],
      {
        ...BASE_PROPS,
        select: { type: "string", const: "blocks" },
        total_definitions: INT_S,
        total_references: INT_S,
        summary: arrSchema(
          objSchema(["name", "count", "layers", "attribute_tags"], {
            name: STR_S,
            count: INT_S,
            layers: arrSchema(STR_S),
            attribute_tags: arrSchema(STR_S),
          }),
        ),
        instances: arrSchema(
          objSchema(
            [
              "handle",
              "name",
              "layer",
              "position",
              "rotation_deg",
              "scale",
              "sheet_index",
              "attributes",
            ],
            {
              handle: STR_S,
              name: STR_S,
              layer: STR_S,
              position: arrSchema(NUM_S),
              rotation_deg: NUM_S,
              scale: arrSchema(NUM_S),
              sheet_index: nullableSchema(INT_S),
              attributes: arrSchema(
                objSchema(["tag", "value"], { tag: STR_S, value: STR_S }),
              ),
            },
          ),
        ),
      },
    ),
    objSchema(
      [
        ...BASE_REQ,
        "query",
        "total_matches",
        "offset",
        "limit",
        "next_offset",
        "matches",
      ],
      {
        ...BASE_PROPS,
        select: { type: "string", const: "texts" },
        query: STR_S,
        total_matches: INT_S,
        offset: INT_S,
        limit: INT_S,
        next_offset: nullableSchema(INT_S),
        matches: arrSchema(
          objSchema(["handle", "text", "layer", "bounds", "sheet_index"], {
            handle: STR_S,
            text: STR_S,
            layer: STR_S,
            bounds: BOUNDS_OUTPUT_SCHEMA,
            sheet_index: nullableSchema(INT_S),
          }),
        ),
      },
    ),
    objSchema(
      [
        ...BASE_REQ,
        "total_matched",
        "total_length",
        "total_closed_area",
        "aggregate_bounds",
        "entities",
      ],
      {
        ...BASE_PROPS,
        select: { type: "string", const: "entities" },
        total_matched: INT_S,
        total_length: NUM_S,
        total_closed_area: NUM_S,
        aggregate_bounds: nullableSchema(BOUNDS_OUTPUT_SCHEMA),
        entities: arrSchema(
          objSchema(
            [
              "handle",
              "kind",
              "layer",
              "bounds",
              "width",
              "height",
              "segment_count",
              "length",
              "closed_area",
              "nearby_texts",
            ],
            {
              handle: STR_S,
              kind: STR_S,
              layer: STR_S,
              bounds: BOUNDS_OUTPUT_SCHEMA,
              width: NUM_S,
              height: NUM_S,
              segment_count: INT_S,
              length: NUM_S,
              closed_area: NUM_S,
              nearby_texts: arrSchema(STR_S),
            },
          ),
        ),
      },
    ),
  ],
};

function renderQueryOutput(out: CadQueryOutput): string {
  const lines: string[] = [];
  switch (out.select) {
    case "sheets":
      lines.push(
        `CAD Sheets (${out.sheets.length}) in ${out.source_file} (layout ${out.active_layout}):`,
      );
      for (const s of out.sheets.slice(0, 30)) {
        lines.push(
          `#${s.index} | title=${s.title ?? "untitled"} | size=${fmtN(s.width)}×${fmtN(s.height)} | bounds=${formatBoundsText(s.bounds)} | entities=${s.entity_count}`,
        );
      }
      break;
    case "layers":
      lines.push(
        `CAD Layers (${out.layers.length}, units=${out.units}) in ${out.source_file}:`,
      );
      for (const l of out.layers.slice(0, 45)) {
        const lenPart =
          typeof l.total_length === "number"
            ? ` | length=${fmtN(l.total_length)}`
            : "";
        const areaPart =
          typeof l.closed_area === "number" && l.closed_area > 0
            ? ` | area=${fmtN(l.closed_area)}`
            : "";
        lines.push(
          `${l.name} (${l.visible ? "visible" : "hidden"}) | entities=${l.entity_count}${lenPart}${areaPart}`,
        );
      }
      break;
    case "blocks":
      lines.push(
        `CAD Blocks (${out.total_definitions} defs, ${out.total_references} refs) in ${out.source_file}:`,
      );
      for (const b of out.summary.slice(0, 35)) {
        const attrs = b.attribute_tags.length
          ? ` | tags=[${b.attribute_tags.join(", ")}]`
          : "";
        lines.push(
          `${b.name} × ${b.count} | layers=[${b.layers.join(", ")}]${attrs}`,
        );
      }
      if (out.instances) {
        lines.push(`Instances (${out.instances.length} returned):`);
        for (const inst of out.instances.slice(0, 25)) {
          const kv = inst.attributes
            .map((a) => `${a.tag}=${a.value}`)
            .join(", ");
          lines.push(
            `  handle=${inst.handle} | ${inst.name} @ [${fmtN(inst.position[0])}, ${fmtN(inst.position[1])}] | layer=${inst.layer}${kv ? ` | ${kv}` : ""}`,
          );
        }
      }
      break;
    case "texts": {
      const shown = out.matches.slice(0, 50);
      const effectiveNext =
        shown.length < out.matches.length
          ? out.offset + shown.length
          : out.next_offset;
      lines.push(
        `CAD Text Search "${out.query}" in ${out.source_file}: ${out.total_matches} total (showing ${shown.length}, offset=${out.offset}, next_offset=${effectiveNext ?? "none"})`,
      );
      for (const m of shown) {
        lines.push(
          `handle=${m.handle} | layer=${m.layer}${m.sheet_index !== null ? ` | sheet=#${m.sheet_index}` : ""} | bounds=${formatBoundsText(m.bounds)} | "${m.text}"`,
        );
      }
      break;
    }
    case "entities":
      lines.push(
        `CAD Entities in ${out.source_file}: ${out.total_matched} matched (returned ${out.entities.length}) | total_length=${fmtN(out.total_length)} | total_closed_area=${fmtN(out.total_closed_area)} | aggregate_bounds=${formatBoundsText(out.aggregate_bounds)}`,
      );
      for (const e of out.entities.slice(0, 30)) {
        const near = e.nearby_texts.length
          ? ` | near=[${e.nearby_texts.slice(0, 4).join(", ")}]`
          : "";
        lines.push(
          `handle=${e.handle} | kind=${e.kind} | layer=${e.layer} | size=${fmtN(e.width)}×${fmtN(e.height)} | len=${fmtN(e.length)} | area=${fmtN(e.closed_area)} | bounds=${formatBoundsText(e.bounds)}${near}`,
        );
      }
      break;
  }
  const warn = formatDiagnosticsLine(out.diagnostics);
  if (warn) lines.push(warn);
  return lines.join("\n");
}

export function createCadQueryTool(deps: CadToolDeps): DshToolDefinition {
  return enforceLosslessToolBoundary<QueryInput, CadQueryOutput>({
    name: "cad_query",
    description:
      "Deterministic CAD query over the hot in-memory drawing session. Set `select` to `'sheets'` (title-block frames), `'layers'` (layer lengths/areas), `'blocks'` (INSERT counts, attributes, instances), `'texts'` (literal/regex engineering text & dimension search), or `'entities'` (exact handle/bbox/layer/kind geometry & nearby text lookup).",
    parameters: objSchema([], {
      file: FILE_PARAM_SCHEMA,
      layout: LAYOUT_PARAM_SCHEMA,
      select: {
        type: "string",
        enum: ["entities", "sheets", "layers", "blocks", "texts"],
        description:
          "Domain slice ('entities', 'sheets', 'layers', 'blocks', or 'texts'). Defaults to 'texts' when `query` is provided, otherwise 'entities'.",
      },
      onlyVisible: BOOL_S,
      query: { type: "string", description: "Literal text or regex to match." },
      regex: BOOL_S,
      name: {
        type: "string",
        description: "Filter block definitions by name.",
      },
      includeInstances: BOOL_S,
      handles: arrSchema(STR_S, "Hexadecimal entity handles to query."),
      bbox: BBOX_PARAM_SCHEMA,
      layers: arrSchema(STR_S, "Filter to specific CAD layer names."),
      kinds: arrSchema(
        STR_S,
        "Filter by entity type (LINE, CIRCLE, INSERT...).",
      ),
      sheet: { type: "integer", description: "Zero-based sheet index filter." },
      nearTextRadius: NUM_S,
      offset: INT_S,
      limit: INT_S,
    }),
    output: {
      schema: QUERY_OUTPUT_SCHEMA,
      render: (_args, out) => [{ type: "text", text: renderQueryOutput(out) }],
      presentationMeta: (_args, out): Record<string, unknown> => {
        const warning = toPresentationWarning(out.diagnostics);
        const kpi =
          out.select === "sheets"
            ? `${out.sheets.length} sheet(s) · layout ${out.active_layout}`
            : out.select === "layers"
              ? `${out.layers.length} layer(s) · units ${out.units}`
              : out.select === "blocks"
                ? `${out.total_definitions} block defs · ${out.total_references} refs`
                : out.select === "texts"
                  ? `"${out.query}" · ${out.total_matches} match(es)`
                  : `${out.total_matched} entities · len ${fmtN(out.total_length)} · area ${fmtN(out.total_closed_area)}`;
        const meta: ToolPresentationMeta = {
          tool: "cad_query",
          title: `Query (${out.select}) · ${path.basename(out.source_file)}`,
          kpiLine: kpi,
          elapsedMs: out.elapsed_ms,
          ...(warning ? { warning } : {}),
          details: [
            { label: "File", value: out.source_file },
            { label: "Select", value: out.select },
          ],
          sourcePath: out.source_file,
          deepLinkUri: buildSafeDeepLink({ path: out.source_file }),
        };
        return toMetaRecord(meta);
      },
    },
    isConcurrencySafe: () => true,
    execute: async (rawInput, exec) => {
      const input = parseToolInput(QueryInputZod, rawInput);
      const { filePath, sessionCwd } = await resolveToolDrawing(
        input.file,
        exec,
        deps,
      );
      const mode = input.select ?? (input.query ? "texts" : "entities");
      if (mode === "sheets") {
        const res = await deps.kernel.sheets(filePath, {
          layout: input.layout,
          cwd: sessionCwd,
          signal: exec?.signal,
        });
        return { select: "sheets", source_file: filePath, ...res };
      }
      if (mode === "layers") {
        const res = await deps.kernel.layers(filePath, {
          layout: input.layout,
          onlyVisible: input.onlyVisible,
          cwd: sessionCwd,
          signal: exec?.signal,
        });
        return { select: "layers", source_file: filePath, ...res };
      }
      if (mode === "blocks") {
        const res = await deps.kernel.blocks(filePath, {
          layout: input.layout,
          name: input.name,
          layers: input.layers,
          sheet: input.sheet,
          includeInstances: input.includeInstances,
          offset: input.offset,
          limit: input.limit,
          cwd: sessionCwd,
          signal: exec?.signal,
        });
        return { select: "blocks", source_file: filePath, ...res };
      }
      if (mode === "texts") {
        if (!input.query) {
          throw new MiaotuPluginError(
            "INVALID_ARGS",
            "Invalid tool arguments: query: `query` string is required when `select` is 'texts'.",
          );
        }
        const res = await executeRankedCadSearch(
          deps.kernel,
          filePath,
          {
            query: input.query,
            regex: input.regex,
            layers: input.layers,
            sheet: input.sheet,
            offset: input.offset,
            limit: input.limit,
            layout: input.layout,
          },
          { signal: exec?.signal },
        );
        return { select: "texts", ...res };
      }
      const res = await deps.kernel.query(filePath, {
        layout: input.layout,
        handles: input.handles,
        bbox: input.bbox,
        layers: input.layers,
        kinds: input.kinds,
        nearTextRadius: input.nearTextRadius,
        offset: input.offset,
        limit: input.limit,
        cwd: sessionCwd,
        signal: exec?.signal,
      });
      return { select: "entities", source_file: filePath, ...res };
    },
  });
}
