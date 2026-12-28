import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const rootArg = process.argv[2];
assert.ok(rootArg, "Usage: node scripts/check-package.mjs <unpacked-dir>");

const root = resolve(rootArg);
const read = (file) => readFileSync(resolve(root, file), "utf8");

const pkg = JSON.parse(read("package.json"));
assert.equal(pkg.name, "dsh-miaotu");
assert.equal(pkg.main, pkg.exports["."]);
assert.equal(pkg.icon, "./icon.svg");
assert.equal(pkg.dsh?.bundle?.patch, "./cordis.patch.yml");

const runtimeDeps = Object.keys(pkg.dependencies ?? {});
const peerDeps = Object.keys(pkg.peerDependencies ?? {});
assert.equal(
  runtimeDeps.some((dep) => dep.startsWith("@deepseek-ai/")),
  false,
  "Runtime dependencies must not include @deepseek-ai/*",
);
assert.equal(
  peerDeps.some((dep) => dep.startsWith("@deepseek-ai/")),
  false,
  "Peer dependencies must not include @deepseek-ai/*",
);

const patchText = read(pkg.dsh.bundle.patch);
assert.match(patchText, /id:\s*dsh-miaotu/);
assert.match(patchText, /name:\s*['"]dsh-miaotu['"]/);

const clientJs = read(pkg.exports["./client"]);
assert.match(clientJs, /window\.__ModuleLoader__\.load\(/);
assert.match(clientJs, /id:\s*"dsh-miaotu"/);
const allowedExternals = new Set([
  "react",
  "@deepseek-ai/dsh-client-ui-primitives/client",
]);
for (const match of clientJs.matchAll(
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
)) {
  assert.equal(
    allowedExternals.has(match[1]),
    true,
    `Unexpected external require("${match[1]}") in dist/client.js`,
  );
}

for (const entry of [".", "./remote", "./typert"]) {
  const mod = await import(
    pathToFileURL(resolve(root, pkg.exports[entry])).href
  );
  if (entry === ".") {
    assert.equal(typeof mod.apply, "function");
    assert.equal(mod.name, "dsh-miaotu");
  }
}

for (const lang of ["en", "zh"]) {
  const locale = JSON.parse(
    read(pkg.exports["./locale/*.json"].replace("*", lang)),
  );
  assert.ok(locale.meta?.name);
  assert.ok(locale.settings?.title);
  assert.ok(locale.card?.previewAction);
  assert.ok(locale.sidebar?.tabTitle);
}

const iconSvg = read(pkg.icon);
assert.match(iconSvg, /<svg\b/);
assert.doesNotMatch(iconSvg, /<(script|style|text|foreignObject)\b/i);

const skillMd = read("docs/SKILL.md");
assert.match(skillMd, /miaotu_inspect/);
assert.match(read("docs/DETAIL.md"), /preview\.svg/);
assert.match(read("docs/DETAIL.zh.md"), /preview\.zh\.svg/);

const previewEn = read("docs/preview.svg");
const previewZh = read("docs/preview.zh.svg");
assert.notEqual(previewEn, previewZh);
for (const svg of [previewEn, previewZh]) {
  assert.match(svg, /width="640"/);
  assert.match(svg, /height="360"/);
  assert.match(svg, /viewBox="0 0 640 360"/);
  assert.doesNotMatch(svg, /<(script|style|text|foreignObject|animate)\b/i);
  assert.doesNotMatch(svg, /\bhttps?:\/\/(?!www\.w3\.org\/2000\/svg)/i);
}
const combinedBytes =
  Buffer.byteLength(previewEn, "utf8") + Buffer.byteLength(previewZh, "utf8");
assert.ok(
  combinedBytes < 1024 * 1024,
  `Preview SVGs exceed 1 MiB (${combinedBytes} bytes)`,
);

console.log(
  `[check-package] Verified unpacked dsh-miaotu at ${root} (previews: ${combinedBytes} bytes)`,
);
