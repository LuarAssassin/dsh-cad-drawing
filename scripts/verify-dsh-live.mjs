import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const EXPECTED_TOOLS = [
  "miaotu_inspect",
  "miaotu_sheets",
  "miaotu_layers",
  "miaotu_search",
  "miaotu_blocks",
  "miaotu_query",
  "miaotu_diff",
  "miaotu_render",
  "miaotu_export_pdf",
  "miaotu_export_table",
  "miaotu_batch",
  "miaotu_open",
];

function resolveDshRoot(arg) {
  if (arg) return path.resolve(arg);
  const whichCmd = process.platform === "win32" ? "where" : "which";
  const binPath = execFileSync(whichCmd, ["dsh"], { encoding: "utf8" })
    .trim()
    .split(/\r?\n/)[0];
  assert.ok(binPath, "Could not locate dsh binary in PATH");
  const realBin = fs.realpathSync(binPath);
  return path.resolve(path.dirname(realBin), "..");
}

function findLoaderEntry(ctx, targetName) {
  const loader = ctx.get("loader");
  if (!loader || typeof loader.entries !== "function") return null;
  for (const entry of loader.entries()) {
    if (
      entry?.options?.id === targetName ||
      entry?.options?.name === targetName
    ) {
      return entry;
    }
  }
  return null;
}

async function main() {
  const tarballArg = process.argv[2];
  assert.ok(
    tarballArg,
    "Usage: node scripts/verify-dsh-live.mjs <tarball.tgz> [dsh-pkg-root]",
  );
  const tarballPath = path.resolve(tarballArg);
  const dshRoot = resolveDshRoot(process.argv[3]);
  const dshBin = path.join(dshRoot, "lib", "bin.js");
  assert.ok(fs.existsSync(dshBin), `Missing dsh bin at ${dshBin}`);

  const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-miaotu-live-"));
  const env = { ...process.env, DSH_HOME: tempHome };
  process.env.DSH_HOME = tempHome;

  let bootedCtx = null;
  try {
    execFileSync(
      process.execPath,
      [dshBin, "plugin", "--profile", "web", "add", tarballPath],
      { env, stdio: "inherit" },
    );

    const installedPkgDir = path.join(
      tempHome,
      "profiles",
      "web",
      "node_modules",
      "dsh-miaotu",
    );
    const dshRequire = createRequire(path.join(dshRoot, "package.json"));
    const typertLoaderPath = dshRequire.resolve(
      "@deepseek-ai/dsh-typert-loader",
    );
    const toolsPkgPath = dshRequire.resolve("@deepseek-ai/dsh-tools");
    const appBootPath = dshRequire.resolve("@deepseek-ai/dsh-app-boot");

    const typertLoaderMod = await import(pathToFileURL(typertLoaderPath).href);
    const appBootMod = await import(pathToFileURL(appBootPath).href);
    const typertHostMod = await import(
      pathToFileURL(path.join(installedPkgDir, "dist", "typert.host.js")).href
    );
    const validated = typertLoaderMod.validateTypertManifest(
      "dsh-miaotu",
      typertHostMod.TYPERT,
    );
    assert.equal(validated.package, "dsh-miaotu");
    assert.equal(validated.face, "host");
    assert.equal(validated.invocations.length, 10);

    const profileBootPath = path.join(dshRoot, "lib", "profile-boot.js");
    const { runProfile } = await import(pathToFileURL(profileBootPath).href);

    const booted = await runProfile({
      profile: "web",
      patchFiles: [],
      args: ["--no-open", "--port", "0"],
      environment: appBootMod.loadLayeredEnv("dsh"),
    });
    bootedCtx = booted.ctx;

    const miaotuEntry = findLoaderEntry(bootedCtx, "dsh-miaotu");
    assert.ok(miaotuEntry, "Could not find dsh-miaotu entry in live Loader");
    const miaotuFiber = miaotuEntry.fiber;
    assert.ok(miaotuFiber, "Could not find dsh-miaotu fiber on Loader entry");
    assert.equal(
      miaotuFiber.state,
      2,
      `Expected dsh-miaotu fiber state ACTIVE (2), got ${String(miaotuFiber.state)}`,
    );

    const toolsSvc = bootedCtx.get("tools");
    assert.ok(toolsSvc, "Expected live ctx.tools service");
    const registeredNames = toolsSvc.getAll().map((tool) => tool.name);
    for (const expected of EXPECTED_TOOLS) {
      assert.ok(
        registeredNames.includes(expected),
        `Missing expected tool ${expected} in live ctx.tools`,
      );
    }

    const skillsSvc = bootedCtx.get("skills");
    assert.ok(skillsSvc, "Expected live ctx.skills service");
    const skills = await skillsSvc.list();
    assert.ok(
      skills.some((item) => item.name === "miaotu-cad"),
      "Missing miaotu-cad in live ctx.skills.list()",
    );
    const skillDef = await skillsSvc.get("miaotu-cad");
    assert.ok(
      skillDef && skillDef.content.includes("miaotu_inspect"),
      "Failed to load miaotu-cad skill body",
    );

    const typertSvc = bootedCtx.get("typert");
    assert.ok(typertSvc, "Expected live ctx.typert service");
    const typertPackages = typertSvc.listPackages({
      package: "dsh-miaotu",
      face: "host",
    });
    assert.ok(
      typertPackages.length > 0,
      "Expected dsh-miaotu host face registered in live ctx.typert",
    );

    const miaotuSvc = bootedCtx.get("miaotu");
    assert.ok(miaotuSvc, "Expected live ctx.miaotu RPC service");
    const state = await miaotuSvc.getState();
    assert.equal(state.pluginVersion, "1.0.2");

    const testDwg = process.env.MIAOTU_TEST_DWG;
    const cliBin = process.env.MIAOTU_CLI_BIN;
    let inspectedSummary = null;
    if (testDwg && cliBin && fs.existsSync(testDwg) && fs.existsSync(cliBin)) {
      const inspectTool = toolsSvc.get("miaotu_inspect");
      assert.ok(inspectTool, "Expected miaotu_inspect in live ctx.tools");
      const output = await inspectTool.execute({ file: testDwg }, {});
      const toolsMod = await import(pathToFileURL(toolsPkgPath).href);
      const valid = toolsMod.validateJsonSchemaValue(
        inspectTool.output.schema,
        output,
      );
      assert.ok(valid, "miaotu_inspect output failed live JSON schema check");
      const rendered = inspectTool.output.render({ file: testDwg }, output);
      assert.ok(Array.isArray(rendered) && rendered.length > 0);
      const meta = inspectTool.output.presentationMeta?.(
        { file: testDwg },
        output,
      );
      assert.equal(meta?.tool, "miaotu_inspect");
      inspectedSummary = rendered[0]?.text ?? null;
    }

    console.log(
      JSON.stringify({
        ok: true,
        dshRoot,
        fiberState: miaotuFiber.state,
        miaotuToolsCount: EXPECTED_TOOLS.length,
        skillLoaded: skillDef.name,
        typertHostRegistered: typertPackages.length,
        pluginVersion: state.pluginVersion,
        inspectedSummary,
      }),
    );
  } finally {
    if (bootedCtx) {
      await bootedCtx.fiber.dispose().catch(() => {});
    }
    fs.rmSync(tempHome, { recursive: true, force: true });
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error("[verify-dsh-live] FAILED:", err);
    process.exit(1);
  });
