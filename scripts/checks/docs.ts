import { existsSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import GithubSlugger from "github-slugger";
import { fromMarkdown } from "mdast-util-from-markdown";
import { CAD_TOOL_NAMES, SKILL_NAME } from "../../src/shared/types.ts";
import { readSource, root, walk } from "./files.ts";
import { report } from "./report.ts";

export const SKILL_DOC_REL_PATH = "docs/SKILL.md";
export const SKILL_DOC_MAX_BYTES = 8000;
export const AGENT_FORBIDDEN_METAPHOR_RE =
  /\b(?:echo|sonar|sounding|ping)\b|鲸呐|回声|声呐|航标|深海|秒图/iu;
export const SKILL_FORBIDDEN_BRAND_RE = /\bmiaotu\b|秒图/iu;

interface MarkdownNode {
  type: string;
  value?: string;
  alt?: string | null;
  url?: string;
  identifier?: string;
  position?: { start?: { offset?: number } };
  children?: MarkdownNode[];
}

interface ParsedMarkdown {
  source: string;
  tree: MarkdownNode;
  headings: Set<string>;
  definitions: Map<string, string>;
}

const cache = new Map<string, ParsedMarkdown>();

function descendants(
  node: MarkdownNode,
  visit: (item: MarkdownNode) => void,
): void {
  visit(node);
  for (const child of node.children ?? []) descendants(child, visit);
}

function isMarkdownNode(value: unknown): value is MarkdownNode {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string"
  );
}

function readMarkdown(relPath: string): ParsedMarkdown {
  const existing = cache.get(relPath);
  if (existing) return existing;
  const source = readSource(relPath);
  const raw: unknown = fromMarkdown(source);
  if (!isMarkdownNode(raw)) {
    throw new Error(`Invalid Markdown AST for ${relPath}`);
  }
  const headings = new Set<string>();
  const slugger = new GithubSlugger();
  const definitions = new Map<string, string>();
  descendants(raw, (node) => {
    if (node.type === "definition" && node.identifier && node.url) {
      definitions.set(node.identifier, node.url);
    }
    if (node.type !== "heading") return;
    const parts: string[] = [];
    descendants(node, (child) => {
      if (
        (child.type === "text" || child.type === "inlineCode") &&
        child.value
      ) {
        parts.push(child.value);
      }
      if (child.type === "image" && child.alt) parts.push(child.alt);
    });
    headings.add(slugger.slug(parts.join("")));
  });
  const doc = { source, tree: raw, headings, definitions };
  cache.set(relPath, doc);
  return doc;
}

export function checkMarkdownLink(
  relPath: string,
  source: string,
  offset: number,
  link: string,
): void {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(link)) return;
  if (
    relPath === "AGENTS.md" &&
    decodeURIComponent(link).startsWith("dev-data/")
  ) {
    return;
  }
  try {
    const [location = "", fragment] = link.split("#", 2);
    const pathname = decodeURIComponent(location.split("?", 1)[0] ?? "");
    let target = pathname
      ? resolve(root, dirname(relPath), pathname)
      : join(root, relPath);
    if (!existsSync(target)) throw new Error("target does not exist");
    const within = relative(realpathSync(root), realpathSync(target));
    if (
      isAbsolute(within) ||
      within === ".." ||
      within.startsWith(`..${sep}`)
    ) {
      throw new Error("target outside repository");
    }
    if (fragment && statSync(target).isDirectory()) {
      target = join(target, "README.md");
    }
    if (
      fragment &&
      /\.md$/i.test(target) &&
      !readMarkdown(relative(root, target)).headings.has(
        decodeURIComponent(fragment),
      )
    ) {
      throw new Error("heading anchor does not exist");
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    report(
      relPath,
      source,
      offset,
      `Broken relative Markdown link "${link}" (${detail}).`,
    );
  }
}

export function exceedsDocsDepth(relPath: string): boolean {
  return relPath.split("/").length > 3;
}

function checkMarkdownFile(relPath: string): void {
  if (!existsSync(join(root, relPath))) return;
  const { source, tree, definitions } = readMarkdown(relPath);
  descendants(tree, (node) => {
    const link =
      node.type === "link" || node.type === "image"
        ? node.url
        : node.identifier
          ? definitions.get(node.identifier)
          : undefined;
    if (link !== undefined) {
      checkMarkdownLink(
        relPath,
        source,
        node.position?.start?.offset ?? 0,
        link,
      );
    }
  });
}

export function inspectSkillDoc(
  content: string,
  expectedSkillName: string = SKILL_NAME,
  registeredTools: readonly string[] = CAD_TOOL_NAMES,
): string[] {
  const errors: string[] = [];
  const frontMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(content);
  if (!frontMatch) {
    errors.push("SKILL.md must begin with YAML frontmatter (--- ... ---).");
  } else {
    const front = frontMatch[1] ?? "";
    if (!new RegExp(`^name:\\s*${expectedSkillName}\\s*$`, "m").test(front)) {
      errors.push(
        `SKILL.md frontmatter must declare "name: ${expectedSkillName}".`,
      );
    }
    if (!/^description:\s*.{40,}/m.test(front)) {
      errors.push(
        "SKILL.md frontmatter description must be at least 40 characters.",
      );
    }
  }

  const byteLength = Buffer.byteLength(content, "utf8");
  if (byteLength >= SKILL_DOC_MAX_BYTES) {
    errors.push(
      `SKILL.md is ${byteLength} bytes (limit: < ${SKILL_DOC_MAX_BYTES} bytes); move detailed domain specs to docs/references/.`,
    );
  }

  const allowed = new Set(registeredTools);
  const mentioned = new Set<string>();
  for (const match of content.matchAll(/\bcad_[a-z0-9_]+\b/g)) {
    const name = match[0];
    mentioned.add(name);
    if (!allowed.has(name)) {
      errors.push(
        `SKILL.md references unknown tool "${name}" not in CAD_TOOL_NAMES.`,
      );
    }
  }
  for (const toolName of registeredTools) {
    if (!mentioned.has(toolName)) {
      errors.push(
        `SKILL.md omits registered tool "${toolName}" from CAD_TOOL_NAMES.`,
      );
    }
  }

  const metaphorHit = AGENT_FORBIDDEN_METAPHOR_RE.exec(content);
  if (metaphorHit) {
    errors.push(
      `SKILL.md contains human-UI metaphor term "${metaphorHit[0]}" (violates Agent discourse isolation).`,
    );
  }
  const brandHit = SKILL_FORBIDDEN_BRAND_RE.exec(content);
  if (brandHit) {
    errors.push(
      `SKILL.md contains brand term "${brandHit[0]}" (violates Agent discourse isolation).`,
    );
  }

  return errors;
}

export function checkAgentDiscourseIsolation(): void {
  for (const dir of ["src/host", "src/shared", "src/typert"]) {
    walk(dir, (relPath) => {
      if (!/\.(?:ts|tsx|js|mjs|cjs)$/.test(relPath)) return;
      const source = readSource(relPath);
      const hit = AGENT_FORBIDDEN_METAPHOR_RE.exec(source);
      if (hit) {
        report(
          relPath,
          source,
          hit.index,
          `Forbidden UI metaphor term "${hit[0]}" in non-client module (must stay isolated in src/client/ and locale/*.json).`,
        );
      }
    });
  }
}

export function checkDocs(): void {
  cache.clear();
  for (const topDoc of ["AGENTS.md", "README.md"]) {
    checkMarkdownFile(topDoc);
  }
  walk(
    "docs",
    (relPath) => {
      if (/\.md$/i.test(relPath)) checkMarkdownFile(relPath);
    },
    (relPath) => {
      if (exceedsDocsDepth(relPath)) {
        report(
          relPath,
          "",
          0,
          "Move directory within the three-level docs/ limit.",
        );
      }
    },
  );
  if (existsSync(join(root, SKILL_DOC_REL_PATH))) {
    const skillSource = readSource(SKILL_DOC_REL_PATH);
    for (const err of inspectSkillDoc(skillSource)) {
      report(SKILL_DOC_REL_PATH, skillSource, 0, err);
    }
  } else {
    report(SKILL_DOC_REL_PATH, "", 0, "Missing required docs/SKILL.md.");
  }
  checkAgentDiscourseIsolation();
}
