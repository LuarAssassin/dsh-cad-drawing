import * as fs from "node:fs";
import * as path from "node:path";

export const root = path.resolve(import.meta.dirname, "../..");

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "target",
  ".cache",
  "dev-data",
]);

export function readSource(relPath: string): string {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

export function walk(
  startRel: string,
  onFile: (relPath: string) => void,
  onDir?: (relPath: string) => void,
): void {
  const startAbs = path.join(root, startRel);
  if (!fs.existsSync(startAbs)) return;

  function visit(absDir: string, relDir: string): void {
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === ".DS_Store") continue;
      if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
      const nextAbs = path.join(absDir, entry.name);
      const nextRel = relDir === "." ? entry.name : `${relDir}/${entry.name}`;
      if (entry.isDirectory()) {
        onDir?.(nextRel);
        visit(nextAbs, nextRel);
      } else if (entry.isFile()) {
        onFile(nextRel);
      }
    }
  }

  visit(startAbs, startRel);
}
