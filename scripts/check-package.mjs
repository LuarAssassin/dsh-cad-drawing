import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const rootArg = process.argv[2];
assert.ok(rootArg, "Usage: node scripts/check-package.mjs <unpacked-dir>");

const root = resolve(rootArg);
const read = (file) => readFileSync(resolve(root, file), "utf8");

const pkg = JSON.parse(read("package.json"));
assert.equal(pkg.name, "dsh-cad-drawing");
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
assert.match(patchText, /id:\s*dsh-cad-drawing/);
assert.match(patchText, /name:\s*['"]dsh-cad-drawing['"]/);

const clientJs = read(pkg.exports["./client"]);
assert.match(clientJs, /window\.__ModuleLoader__\.load\(/);
assert.match(clientJs, /id:\s*"dsh-cad-drawing"/);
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
    assert.equal(mod.PLUGIN_VERSION, pkg.version);
    assert.equal(mod.DEFAULT_CLI_VERSION, "1.0.5");
    assert.equal(typeof mod.apply, "function");
    assert.equal(mod.name, "dsh-cad-drawing");
    assert.equal(
      Array.isArray(mod.inject),
      true,
      "Host plugin inject export must be a string array for Cordis",
    );
    assert.equal(
      mod.inject.every((dep) => typeof dep === "string" && dep !== "optional"),
      true,
      "Host plugin inject array must contain valid Cordis service names",
    );
  }
  if (entry === "./typert") {
    assert.equal(mod.TYPERT?.package, "dsh-cad-drawing");
    assert.equal(mod.TYPERT?.face, "host");
    assert.equal(Array.isArray(mod.TYPERT?.schemas), true);
    assert.equal(Array.isArray(mod.TYPERT?.invocations), true);
    assert.equal(mod.TYPERT.invocations.length, 20);
    assert.equal(Array.isArray(mod.TYPERT?.model?.services), true);
    assert.equal(Array.isArray(mod.TYPERT?.model?.events), true);
    assert.equal(Array.isArray(mod.TYPERT?.model?.objects), true);
    for (const inv of mod.TYPERT.invocations) {
      assert.equal(typeof inv.id, "string");
      assert.equal(inv.service, "miaotu");
      assert.equal(inv.namespace, "miaotu");
      assert.equal(inv.invocation?.kind, "direct");
      assert.equal(typeof inv.result?.create, "function");
    }
  }
  if (entry === "./remote") {
    assert.equal(mod.TYPERT_REMOTE?.package, "dsh-cad-drawing");
    assert.equal(Array.isArray(mod.TYPERT_REMOTE?.descriptors), true);
  }
}

for (const lang of ["en", "zh"]) {
  const locale = JSON.parse(
    read(pkg.exports["./locale/*.json"].replace("*", lang)),
  );
  assert.ok(locale.meta?.name);
  assert.equal(locale.meta.title, lang === "zh" ? "CAD 图纸" : "CAD Drawings");
  assert.equal(
    locale.meta.detail,
    lang === "zh" ? "docs/DETAIL.zh.md" : "docs/DETAIL.md",
  );
  assert.ok(locale.settings?.title);
  assert.ok(locale.card?.previewAction);
  assert.ok(locale.sidebar?.tabTitle);
  assert.ok(locale.sidebar?.sharpening);
}

const iconSvg = read(pkg.icon);
assert.match(iconSvg, /<svg\b/);
assert.doesNotMatch(iconSvg, /<(script|style|text|foreignObject)\b/i);

const skillMd = read("docs/SKILL.md");
assert.match(skillMd, /cad_viewer/);
assert.match(skillMd, /cad_inspect/);
const detailEn = read("docs/DETAIL.md");
const detailZh = read("docs/DETAIL.zh.md");
assert.match(detailEn, /preview\.svg/);
assert.match(detailZh, /preview\.zh\.svg/);
assert.ok(detailEn.length > 1000, "Expected substantive English DETAIL.md");
assert.ok(detailZh.length > 800, "Expected substantive Chinese DETAIL.zh.md");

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
  `[check-package] Verified unpacked dsh-cad-drawing at ${root} (previews: ${combinedBytes} bytes)`,
);
