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

export const SKILL_DESCRIPTION =
  "Use when the user works with CAD drawings, DWG/DXF blueprints, or the DSH sidebar CAD viewer (图纸、CAD、看图、施工图、图层、图框、算量、审图、图纸对比、导PDF/表格). Guides all 13 deterministic cad_* tools for structured CAD inspection, takeoff, diff, cropped rendering, and PDF/XLSX export. Do not use cua/screenshots for CAD drawings.";

const SKILL_INVOCATION = {
  modelInvocable: true,
  userInvocable: true,
} as const;

const FALLBACK_SKILL_CONTENT = [
  "# CAD Drawing Engineering Workflow (`cad-drawing`)",
  "",
  "1. Check the active CAD runtime context or call `cad_viewer` (`{}`) to see what drawing the user currently has open in the DSH right-sidebar viewer. Never use `cua` / desktop screenshots for CAD drawings.",
  "2. Always run `cad_inspect` first (omit `file` to target the active sidebar drawing) to verify units, layouts, missing Xrefs, missing fonts, and truncation.",
  "3. Extract exact engineering facts with `cad_sheets`, `cad_layers`, `cad_blocks`, `cad_search`, `cad_query`, and `cad_diff`. Never guess counts, lengths, or areas by eyeballing an image.",
  "4. Use `cad_render` cropped to a sheet, bbox, or handle with `read_image` only for local visual confirmation, and deliver verifiable files via `cad_export_pdf`, `cad_export_table`, or `cad_open_desktop`.",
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
