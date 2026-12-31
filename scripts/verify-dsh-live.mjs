import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { installProfile } from "./dsh-profile.mjs";
import { verifyLiveToolsPipeline } from "./verify-dsh-tools.mjs";

const EXPECTED_TOOLS = [
  "cad_viewer",
  "cad_inspect",
  "cad_query",
  "cad_audit",
  "cad_annotate",
  "cad_export",
];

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
  const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-cad-live-"));
  const env = { ...process.env, DSH_HOME: tempHome };
  process.env.DSH_HOME = tempHome;

  let bootedCtx = null;
  try {
    const { dshRoot } = installProfile(env, tarballArg, process.argv[3]);
    const installedPkgDir = path.join(
      tempHome,
      "profiles",
      "web",
      "node_modules",
      "dsh-cad-drawing",
    );
    const dshRequire = createRequire(path.join(dshRoot, "package.json"));
    const typertLoaderPath = dshRequire.resolve(
      "@deepseek-ai/dsh-typert-loader",
    );
    const appBootPath = dshRequire.resolve("@deepseek-ai/dsh-app-boot");

    const typertLoaderMod = await import(pathToFileURL(typertLoaderPath).href);
    const appBootMod = await import(pathToFileURL(appBootPath).href);
    const typertHostMod = await import(
      pathToFileURL(path.join(installedPkgDir, "dist", "typert.host.js")).href
    );
    const validated = typertLoaderMod.validateTypertManifest(
      "dsh-cad-drawing",
      typertHostMod.TYPERT,
    );
    assert.equal(validated.package, "dsh-cad-drawing");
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

    const miaotuEntry = findLoaderEntry(bootedCtx, "dsh-cad-drawing");
    assert.ok(
      miaotuEntry,
      "Could not find dsh-cad-drawing entry in live Loader",
    );
    const miaotuFiber = miaotuEntry.fiber;
    assert.ok(
      miaotuFiber,
      "Could not find dsh-cad-drawing fiber on Loader entry",
    );
    assert.equal(
      miaotuFiber.state,
      2,
      `Expected dsh-cad-drawing fiber state ACTIVE (2), got ${String(miaotuFiber.state)}`,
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
      skills.some((item) => item.name === "cad-drawing"),
      "Missing cad-drawing in live ctx.skills.list()",
    );
    const skillDef = await skillsSvc.get("cad-drawing");
    assert.ok(
      skillDef && skillDef.content.includes("cad_inspect"),
      "Failed to load cad-drawing skill body",
    );

    const sysPromptSvc = bootedCtx.get("systemPrompt");
    assert.ok(sysPromptSvc, "Expected live ctx.systemPrompt service");
    const unscopedAssembly = await sysPromptSvc.assemble({});
    assert.ok(
      unscopedAssembly.sections.some(
        (sec) =>
          sec.name === "plugin:cad-drawing" && sec.text.includes("cad_viewer"),
      ),
      "Missing plugin:cad-drawing section in live systemPrompt",
    );

    const typertSvc = bootedCtx.get("typert");
    assert.ok(typertSvc, "Expected live ctx.typert service");
    const typertPackages = typertSvc.listPackages({
      package: "dsh-cad-drawing",
      face: "host",
    });
    assert.ok(
      typertPackages.length > 0,
      "Expected dsh-cad-drawing host face registered in live ctx.typert",
    );

    const miaotuSvc = bootedCtx.get("miaotu");
    assert.ok(miaotuSvc, "Expected live ctx.miaotu RPC service");
    const state = await miaotuSvc.getPluginState();
    assert.equal(state.pluginVersion, "2.0.0");
    assert.equal("lastPreview" in state, false);
    assert.ok(
      Buffer.byteLength(JSON.stringify(state), "utf8") < 16384,
      "Expected lightweight <16KB getPluginState() control payload",
    );

    const verifyScope = { sessionId: "live-verify-session" };
    const coldCadTools = toolsSvc
      .getAll(verifyScope)
      .map((t) => t.name)
      .filter((n) => n.startsWith("cad_"));
    assert.equal(
      coldCadTools.length,
      EXPECTED_TOOLS.length,
      `Expected all 6 cad_* tools registered upfront on cold session scope, got ${coldCadTools.join(",")}`,
    );

    const syncedViewer = await miaotuSvc.syncSessionViewer({
      sessionId: "live-verify-session",
      open: true,
      filePath: "/tmp/live-verify.dwg",
      layout: "Model",
      activeSheet: 0,
      units: "mm",
      selectedHandles: ["3F9A", "4B12"],
      marks: [{ kind: "cloud", a: [5000, 4000], b: [1000, 2000] }],
      measurements: [
        {
          category: "梁",
          kind: "distance",
          value: 8400,
          segments: [8400],
          points: [
            [0, 0],
            [8400, 0],
          ],
        },
      ],
    });
    assert.equal(syncedViewer?.open, true);
    const activeAssembly = await sysPromptSvc.assemble({
      scope: verifyScope,
    });
    assert.ok(
      activeAssembly.contexts.some(
        (c) =>
          c.name === "cad:active-drawing" &&
          c.text.includes("/tmp/live-verify.dwg") &&
          c.text.includes("User selected handles: [3F9A, 4B12]") &&
          c.text.includes("cloud bbox [1000, 2000, 5000, 4000]") &&
          c.text.includes("[梁] distance=8400 mm"),
      ),
      "Expected cad:active-drawing context with selected handles, markups, and measurements",
    );
    await miaotuSvc.syncSessionViewer({
      sessionId: "live-verify-session",
      open: false,
      filePath: null,
    });

    const detailPkgPath = dshRequire.resolve("@deepseek-ai/dsh-plugin-detail");
    const detailMod = await import(pathToFileURL(detailPkgPath).href);
    const pkgFiles = detailMod.localFiles(installedPkgDir);
    const zhDetail = await detailMod.readPackageDocument(
      pkgFiles,
      "",
      detailMod.languageChain("zh-CN"),
      1024 * 1024,
    );
    const enDetail = await detailMod.readPackageDocument(
      pkgFiles,
      "",
      detailMod.languageChain("en-US"),
      1024 * 1024,
    );
    assert.equal(zhDetail?.origin, "locale");
    assert.equal(zhDetail?.path, "docs/DETAIL.zh.md");
    assert.deepEqual(detailMod.detailImage(zhDetail.path, "preview.zh.svg"), {
      path: "docs/preview.zh.svg",
      mediaType: "image/svg+xml",
    });
    assert.equal(enDetail?.origin, "locale");
    assert.equal(enDetail?.path, "docs/DETAIL.md");
    assert.deepEqual(detailMod.detailImage(enDetail.path, "preview.svg"), {
      path: "docs/preview.svg",
      mediaType: "image/svg+xml",
    });

    const testDwg = process.env.MIAOTU_TEST_DWG;
    const cliBin = process.env.MIAOTU_CLI_BIN;
    if (testDwg) {
      assert.ok(fs.existsSync(testDwg));
      if (cliBin) assert.ok(fs.existsSync(cliBin));
    }
    const livePipeline = await verifyLiveToolsPipeline(
      toolsSvc,
      tempHome,
      EXPECTED_TOOLS,
      testDwg,
    );
    const inspectedSummary = livePipeline.inspectedSummary ?? null;
    let sessionVerify = null;
    if (testDwg) {
      const desc = await miaotuSvc.openDrawingSession({ path: testDwg });
      validated.invocations
        .find((inv) => inv.method === "openDrawingSession")
        .result.create()
        .parse(desc);
      if (desc.vector.supported) {
        await miaotuSvc.viewerQuery({
          kind: "closeVector",
          token: desc.vector.token,
        });
      }
      const pdf = await miaotuSvc.exportFromViewer({
        kind: "pdf",
        path: testDwg,
        mode: "all",
        color: "paper",
      });
      validated.invocations
        .find((inv) => inv.method === "exportFromViewer")
        .result.create()
        .parse(pdf);
      assert.equal(pdf.rasterImages, 0);
      const bytes = fs.readFileSync(pdf.outPath);
      assert.equal(bytes.toString("ascii", 0, 5), "%PDF-");
      sessionVerify = {
        vectorSupported: desc.vector.supported,
        entityCount: desc.entityCount,
        pdfBytes: pdf.bytes,
        pages: pdf.pages,
      };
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
        typertInvocations: validated.invocations.length,
        dshVersion: dshRequire("./package.json").version,
        pipelineVerifiedTools: livePipeline.pipelineVerifiedTools,
        inspectedSummary,
        sessionVerify,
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
