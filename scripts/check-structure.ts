import { checkDocs } from "./checks/docs.ts";
import { readSource, walk } from "./checks/files.ts";
import { getReportedErrors, report } from "./checks/report.ts";
import { checkSource } from "./checks/source.ts";

function checkPackageManifest(): void {
  const source = readSource("package.json");
  const pkg = JSON.parse(source) as {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    if (dep.startsWith("@deepseek-ai/")) {
      report(
        "package.json",
        source,
        0,
        `Runtime dependency "${dep}" violates zero-@deepseek-ai/* rule.`,
      );
    }
  }
  for (const dep of Object.keys(pkg.peerDependencies ?? {})) {
    if (dep.startsWith("@deepseek-ai/")) {
      report(
        "package.json",
        source,
        0,
        `Peer dependency "${dep}" violates zero-@deepseek-ai/* rule.`,
      );
    }
  }
}

walk(".", checkSource);
checkDocs();
checkPackageManifest();

const violations = getReportedErrors();
if (violations.length > 0) {
  for (const item of violations) {
    console.error(`${item.file}:${item.line}:${item.column} ${item.message}`);
  }
  process.exit(1);
}
console.log(
  "[structure] All structural, comment, size, layer, and docs checks passed.",
);
