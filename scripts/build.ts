import * as fs from "node:fs";
import * as path from "node:path";

const PKG_DIR = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(PKG_DIR, "dist");
const PLUGIN_ID = "dsh-cad-drawing";

const ALLOWED_CLIENT_EXTERNALS = new Set<string>([
  "react",
  "@deepseek-ai/dsh-client-ui-primitives/client",
]);

async function main(): Promise<void> {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  const hostResult = await Bun.build({
    entrypoints: [
      path.join(PKG_DIR, "src/index.ts"),
      path.join(PKG_DIR, "src/remote.ts"),
      path.join(PKG_DIR, "src/typert.host.ts"),
    ],
    outdir: DIST_DIR,
    target: "node",
    format: "esm",
    splitting: false,
    minify: true,
  });

  if (!hostResult.success) {
    for (const log of hostResult.logs) {
      console.error(log);
    }
    process.exit(1);
  }

  const clientResult = await Bun.build({
    entrypoints: [path.join(PKG_DIR, "src/client/index.tsx")],
    target: "browser",
    format: "cjs",
    external: [...ALLOWED_CLIENT_EXTERNALS],
    minify: true,
  });

  if (!clientResult.success || clientResult.outputs.length === 0) {
    for (const log of clientResult.logs) {
      console.error(log);
    }
    process.exit(1);
  }

  const rawClientCjs = await clientResult.outputs[0]!.text();
  const requireMatches = [
    ...rawClientCjs.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g),
  ];
  const specifiers = requireMatches
    .map((m) => m[1] ?? "")
    .filter((s) => s.length > 0);
  const disallowed = specifiers.filter((s) => !ALLOWED_CLIENT_EXTERNALS.has(s));

  if (disallowed.length > 0) {
    throw new Error(
      `Disallowed require() specifiers in dist/client.js: ${[...new Set(disallowed)].join(", ")}. Only ${[...ALLOWED_CLIENT_EXTERNALS].join(", ")} are allowed.`,
    );
  }

  const wrappedClient = [
    "window.__ModuleLoader__.load({",
    `  id: ${JSON.stringify(PLUGIN_ID)},`,
    "  factory(require) {",
    "    const module = { exports: {} };",
    "    const exports = module.exports;",
    rawClientCjs,
    "    return module.exports;",
    "  }",
    "});",
    "",
  ].join("\n");

  fs.writeFileSync(path.join(DIST_DIR, "client.js"), wrappedClient, "utf8");
  console.log(
    `[dsh-cad-drawing] Built dist/index.js, dist/remote.js, dist/typert.host.js, dist/client.js (externals: ${[...new Set(specifiers)].join(", ") || "none"})`,
  );
}

await main();
