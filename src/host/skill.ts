import type {
  DshPluginContext,
  DshSkillCandidate,
  DshSkillDefinition,
  DshSkillProvider,
  DshSkillResourceBase,
} from "../shared/types.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import {
  PLUGIN_ID,
  readCtxService,
  SKILL_NAME,
  SKILL_RANK,
} from "../shared/types.ts";

const SKILL_DESCRIPTION =
  "Deterministic 100% offline DWG/DXF engineering workflow: inspect risk gate, sheets, layers, text/block BOM, geometry query, f64 diff, cropped PNG microscope, vector PDF/XLSX delivery, and Miaotu desktop deep link.";

const SKILL_INVOCATION = {
  modelInvocable: true,
  userInvocable: true,
} as const;

const FALLBACK_SKILL_CONTENT = [
  "# Miaotu CAD Engineering SOP (`miaotu-cad`)",
  "",
  "1. Always run `miaotu_inspect` first to check units, missing Xrefs, missing fonts, and truncation.",
  "2. Extract deterministic facts with `miaotu_sheets`, `miaotu_layers`, `miaotu_blocks`, `miaotu_search`, `miaotu_query`, and `miaotu_diff`.",
  "3. Use `miaotu_render` cropped to a sheet, bbox, or handle with `read_image` only for local visual confirmation; never eyeball counts or dimensions.",
  "4. Deliver verifiable artifacts via `miaotu_export_pdf`, `miaotu_export_table`, or `miaotu_open`. Never upload drawings externally.",
].join("\n");

function resolveBuiltinSkillLocation(): {
  filePath: string | null;
  docsDir: string | null;
} {
  const candidates = [
    path.resolve(import.meta.dirname, "../../docs/SKILL.md"),
    path.resolve(import.meta.dirname, "../docs/SKILL.md"),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return { filePath: candidate, docsDir: path.dirname(candidate) };
      }
    } catch {
      continue;
    }
  }
  return { filePath: null, docsDir: null };
}

export function loadBuiltinSkillMarkdown(): string {
  const { filePath } = resolveBuiltinSkillLocation();
  if (filePath) {
    try {
      return fs
        .readFileSync(filePath, "utf8")
        .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, "");
    } catch {
      return FALLBACK_SKILL_CONTENT;
    }
  }
  return FALLBACK_SKILL_CONTENT;
}

export function createMiaotuSkillProvider(): DshSkillProvider {
  const { filePath, docsDir } = resolveBuiltinSkillLocation();
  const resourceBase: DshSkillResourceBase | undefined = docsDir
    ? { kind: "directory", path: docsDir }
    : undefined;
  const locator = filePath
    ? pathToFileURL(filePath).href
    : `bundled:${PLUGIN_ID}/SKILL.md`;

  const candidate: DshSkillCandidate = {
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    invocation: SKILL_INVOCATION,
    provider: PLUGIN_ID,
    source: "bundled",
    rank: SKILL_RANK,
    locator,
    ...(resourceBase ? { resourceBase } : {}),
  };

  return {
    name: PLUGIN_ID,
    list: () => Promise.resolve([candidate]),
    async get(): Promise<DshSkillDefinition> {
      return {
        name: candidate.name,
        description: candidate.description,
        invocation: SKILL_INVOCATION,
        provider: PLUGIN_ID,
        source: "bundled",
        ...(resourceBase ? { resourceBase } : {}),
        content: loadBuiltinSkillMarkdown(),
      };
    },
  };
}

export function registerMiaotuSkill(ctx: DshPluginContext): () => void {
  const skillsSvc = readCtxService(ctx, "skills");
  if (typeof skillsSvc?.registerProvider !== "function") {
    return () => {};
  }
  const dispose = skillsSvc.registerProvider(() => createMiaotuSkillProvider());
  return typeof dispose === "function" ? dispose : () => {};
}
