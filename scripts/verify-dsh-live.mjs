import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
import { installProfile } from "./dsh-profile.mjs";

function verifyPng(artifact) {
  const prefix = "data:image/png;base64,";
  assert.ok(artifact.imageDataUrl?.startsWith(prefix));
  const png = Buffer.from(artifact.imageDataUrl.slice(prefix.length), "base64");
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.toString("ascii", 12, 16), "IHDR");
  assert.equal(png.readUInt32BE(16), artifact.width);
  assert.equal(png.readUInt32BE(20), artifact.height);
  const data = [];
  let offset = 8;
  while (offset < png.length) {
    const size = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    assert.ok(offset + 12 + size <= png.length);
    if (type === "IDAT") data.push(png.subarray(offset + 8, offset + 8 + size));
    offset += 12 + size;
  }
  assert.equal(png.toString("ascii", offset - 8, offset - 4), "IEND");
  assert.ok(
    inflateSync(Buffer.concat(data)).length >= artifact.width * artifact.height,
  );
  assert.deepEqual(png, fs.readFileSync(artifact.filePath));
  return {
    width: artifact.width,
    height: artifact.height,
    pngBytes: png.length,
    sheets: artifact.sheets?.length,
    layers: artifact.layers?.length,
    layerCount: artifact.layerCount,
  };
}

const EXPECTED_ENTRY_TOOLS = ["cad_viewer", "cad_inspect"];
const EXPECTED_TOOLS = [
  ...EXPECTED_ENTRY_TOOLS,
  "cad_sheets",
  "cad_layers",
  "cad_search",
  "cad_blocks",
  "cad_query",
  "cad_diff",
  "cad_render",
  "cad_export_pdf",
  "cad_export_table",
  "cad_batch",
  "cad_open_desktop",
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
    const toolsPkgPath = dshRequire.resolve("@deepseek-ai/dsh-tools");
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
    assert.equal(validated.invocations.length, 20);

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
    const state = await miaotuSvc.getState();
    assert.equal(state.pluginVersion, "1.1.2");
    const verifyScope = { sessionId: "live-verify-session" };
    const coldCadTools = toolsSvc
      .getAll(verifyScope)
      .map((t) => t.name)
      .filter((n) => n.startsWith("cad_"));
    assert.equal(
      coldCadTools.length,
      EXPECTED_TOOLS.length,
      `Expected all 13 cad_* tools registered upfront on cold session scope, got ${coldCadTools.join(",")}`,
    );
    for (const expected of EXPECTED_TOOLS) {
      assert.ok(
        coldCadTools.includes(expected),
        `Missing ${expected} in cold session scope`,
      );
    }
    const syncedViewer = await miaotuSvc.syncViewerState({
      sessionId: "live-verify-session",
      open: true,
      filePath: "/tmp/live-verify.dwg",
      layout: "Model",
      activeSheet: 0,
      units: "mm",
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
          c.text.includes("cloud bbox [1000, 2000, 5000, 4000]") &&
          c.text.includes("[梁] distance=8400 mm"),
      ),
      "Expected cad:active-drawing context with markups and measurements when sidebar drawing is open",
    );
    await miaotuSvc.syncViewerState({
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
    let inspectedSummary = null;
    let preview = null;
    if (testDwg) {
      assert.ok(fs.existsSync(testDwg));
      if (cliBin) assert.ok(fs.existsSync(cliBin));
      const inspectTool = toolsSvc.get("cad_inspect");
      assert.ok(inspectTool, "Expected cad_inspect in live ctx.tools");
      const output = await inspectTool.execute(
        { file: path.basename(testDwg) },
        {
          agent: {
            session: {
              id: "live-cwd-verify",
              header: { cwd: path.dirname(testDwg) },
            },
          },
        },
      );
      const { validateJsonSchemaValue } = await import(
        pathToFileURL(toolsPkgPath).href
      );
      const errors = validateJsonSchemaValue(inspectTool.output.schema, output);
      assert.deepEqual(errors, [], "Invalid cad_inspect output");
      const rendered = inspectTool.output.render({ file: testDwg }, output);
      assert.ok(Array.isArray(rendered) && rendered.length > 0);
      const meta = inspectTool.output.presentationMeta?.(
        { file: testDwg },
        output,
      );
      assert.equal(meta?.tool, "cad_inspect");
      inspectedSummary = rendered[0]?.text ?? null;
      const artifact = await miaotuSvc.previewDrawing({ path: testDwg });
      validated.invocations
        .find((inv) => inv.method === "previewDrawing")
        .result.create()
        .parse(artifact);
      preview = verifyPng(artifact);
      const search = await miaotuSvc.searchDrawing({
        path: testDwg,
        query: process.env.MIAOTU_TEST_QUERY ?? "办公",
      });
      assert.ok(search.totalMatches > 0);
      const { min_x, min_y, max_x, max_y } = search.matches[0].bounds;
      const snap = await miaotuSvc.snapDrawing({
        path: testDwg,
        x: (min_x + max_x) / 2,
        y: (min_y + max_y) / 2,
        tolerance: Math.max(max_x - min_x, max_y - min_y),
      });
      if (artifact.snapSupported) assert.ok(snap.hit);
      else assert.equal(snap.hit, null);
      const pdf = await miaotuSvc.exportDrawingPdf({
        path: testDwg,
        mode: "view",
        color: "paper",
        bbox: [min_x, min_y, max_x, max_y],
        marks: [{ kind: "arrow", a: [min_x, min_y], b: [max_x, max_y] }],
      });
      for (const [method, result] of [
        ["searchDrawing", search],
        ["snapDrawing", snap],
        ["exportDrawingPdf", pdf],
      ])
        validated.invocations
          .find((inv) => inv.method === method)
          .result.create()
          .parse(result);
      assert.equal(pdf.rasterImages, 0);
      assert.equal(pdf.pages, 1);
      const bytes = fs.readFileSync(pdf.outPath);
      assert.ok(bytes.toString("ascii", 0, 5) === "%PDF-");
      assert.ok(!bytes.includes("/Image"));
      assert.deepEqual(bytes, Buffer.from(pdf.pdfBase64, "base64"));
      Object.assign(preview, {
        matches: search.totalMatches,
        searchMs: search.elapsedMs,
        snapMs: snap.elapsedMs,
        snapKind: snap.hit?.kind ?? null,
        pdfBytes: pdf.bytes,
        pages: pdf.pages,
        rasterImages: pdf.rasterImages,
        pdfMs: pdf.elapsedMs,
      });
      assert.equal(
        (await miaotuSvc.getLastPreview()).imageDataUrl,
        artifact.imageDataUrl,
      );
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
        inspectedSummary,
        preview,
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
