import { existsSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import GithubSlugger from "github-slugger";
import { fromMarkdown } from "mdast-util-from-markdown";
import { readSource, root, walk } from "./files.ts";
import { report } from "./report.ts";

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
}
