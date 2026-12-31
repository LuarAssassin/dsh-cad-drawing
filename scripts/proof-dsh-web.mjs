import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { installProfile } from "./dsh-profile.mjs";
import { gpuName, trackTransport } from "./proof-vector-metrics.mjs";
import { rasterViewer } from "./proof-web-raster.mjs";
import { vectorViewer } from "./proof-web-vector.mjs";

const { MIAOTU_TEST_DWG, PLAYWRIGHT_MODULE, CHROME_BIN } = process.env;
assert.ok(
  process.argv[2] &&
    MIAOTU_TEST_DWG &&
    PLAYWRIGHT_MODULE &&
    process.env.MIAOTU_CLI_BIN,
  "Provide a packed .tgz, MIAOTU_CLI_BIN, MIAOTU_TEST_DWG and PLAYWRIGHT_MODULE.",
);
const { chromium } = await import(
  pathToFileURL(path.resolve(PLAYWRIGHT_MODULE)).href
);
const proof = path.resolve("target/proof");
fs.mkdirSync(proof, { recursive: true });
const home = fs.mkdtempSync(path.join(proof, "web-"));
const env = { ...process.env, DSH_HOME: home };
const drawing = path.basename(MIAOTU_TEST_DWG);
const version = JSON.parse(
  execFileSync(process.env.MIAOTU_CLI_BIN, ["version"], { encoding: "utf8" }),
);
const serve =
  version.serve === true && process.env.MIAOTU_CLI_DISABLE_SERVE !== "1";
const noWebgl2 = process.env.MIAOTU_PROOF_DISABLE_WEBGL2 === "1";
const vector = serve && version.vector >= 1 && !noWebgl2;
const suffix = vector
  ? "-webgl2"
  : noWebgl2
    ? "-raster-nowebgl2"
    : serve
      ? "-raster"
      : "-fallback";
const report = {
  errors: [],
  settings: {},
  viewer: {},
  serve,
  vector,
  version: version.version,
  tools: [],
};
let requests = 0;

function countRpc(payload) {
  const text = payload?.toString() ?? "";
  if (
    text.includes("openDrawingSession") ||
    text.includes("rasterViewport") ||
    text.includes("previewDrawing")
  ) {
    requests++;
  }
}

async function webUrl(host) {
  const lines = createInterface({ input: host.stdout });
  const deadline = setTimeout(() => host.kill(), 30000);
  try {
    for await (const line of lines) {
      const url = /dsh web: (http:\/\/127\.0\.0\.1:\d+\/\S*)/.exec(line)?.[1];
      if (url) return url;
    }
    throw new Error("DSH exited before returning a Web URL");
  } finally {
    clearTimeout(deadline);
    lines.close();
  }
}

async function capture(page, name, keepPointer = false) {
  if (!keepPointer) await page.mouse.move(3, 3);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(proof, `v200-${name}${suffix}.png`),
    animations: "disabled",
  });
}

async function settings(page) {
  await page.getByRole("button", { name: "插件", exact: true }).click();
  await page.getByRole("button", { name: "CAD 图纸", exact: true }).click();
  await page.getByText("v2.1.0", { exact: true }).waitFor();
  await page
    .getByTestId("miaotu-binary-state")
    .filter({ hasText: "已就绪" })
    .waitFor();
  for (const theme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: theme });
    await page.waitForFunction(
      (mode) => document.documentElement.style.colorScheme === mode,
      theme,
    );
    await capture(page, `settings-${theme}`);
    await page.getByTestId("miaotu-engine-info-btn").click();
    const metrics = await page
      .getByTestId("miaotu-engine-metrics")
      .evaluate((el) => {
        const css = getComputedStyle(el);
        return { background: css.backgroundColor, border: css.borderTopColor };
      });
    await page.getByTestId("miaotu-engine-info-btn").click();
    await page.getByTestId("miaotu-engine-advanced-btn").click();
    for (const [field, action] of [
      ["custom-path-input", "save-path-btn"],
      ["font-input", "add-font-btn"],
    ]) {
      const a = await page.getByTestId(`miaotu-${field}`).boundingBox();
      const b = await page.getByTestId(`miaotu-${action}`).boundingBox();
      assert.ok(
        Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 1 &&
          b.x > a.x + a.width,
      );
    }
    await page.getByTestId("miaotu-engine-advanced-btn").click();
    report.settings[theme] = metrics;
  }
  assert.notEqual(
    report.settings.light.background,
    report.settings.dark.background,
  );
}

async function main() {
  const workspace = path.join(home, "deepseek-harness", "default-workspace");
  fs.mkdirSync(workspace, { recursive: true });
  fs.copyFileSync(MIAOTU_TEST_DWG, path.join(workspace, drawing));
  const { dshBin } = installProfile(env, process.argv[2], process.argv[3]);
  fs.writeFileSync(
    path.join(home, "profiles", "web", "cordis.patch.yml"),
    JSON.stringify([
      {
        id: "workspace-controller",
        name: "@deepseek-ai/dsh-api-workspace-controller",
        config: { documentsDirectory: home },
      },
    ]),
  );
  const host = spawn(
    process.execPath,
    [dshBin, "web", "--no-open", "--host", "127.0.0.1", "--port", "0"],
    { env, stdio: ["ignore", "pipe", "inherit"] },
  );
  let browser;
  try {
    const url = await webUrl(host);
    browser = await chromium.launch({
      headless: true,
      executablePath:
        CHROME_BIN ??
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    });
    const page = await browser.newPage({
      locale: "zh-CN",
      colorScheme: "light",
      viewport: { width: 1600, height: 1150 },
    });
    page.setDefaultTimeout(30000);
    if (noWebgl2)
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, options) {
          return kind === "webgl2" ? null : original.call(this, kind, options);
        };
      });
    const transport = trackTransport(page);
    page.on("websocket", (socket) =>
      socket.on("framesent", ({ payload }) => countRpc(payload)),
    );
    page.on("request", (req) => countRpc(req.postData() ?? req.url()));
    page.on("pageerror", (err) => report.errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") report.errors.push(msg.text());
    });
    await page.goto(url);
    await page.getByRole("button", { name: "继续", exact: true }).click();
    await page
      .getByRole("button", { name: "关闭", exact: true })
      .last()
      .click();
    await settings(page);
    report.gpu = await gpuName(page);
    const context = {
      page,
      report,
      rpc: () => requests,
      transport,
      capture,
      drawing,
      home,
      serve,
    };
    try {
      if (vector) await vectorViewer(context);
      else await rasterViewer(context);
      const renderer = await page
        .getByTestId("miaotu-canvas")
        .getAttribute("data-renderer");
      assert.equal(renderer, vector ? "webgl2" : "raster");
      report.renderer = renderer;
    } catch (error) {
      await capture(page, "failure");
      console.log(
        report.errors,
        await page
          .getByTestId("miaotu-sidebar-preview")
          .textContent()
          .catch(() => ""),
      );
      throw error;
    }
    assert.deepEqual(report.errors, []);
    const output = JSON.stringify(report, null, 2);
    fs.writeFileSync(path.join(proof, `v200-web${suffix}.json`), `${output}\n`);
    console.log(output);
  } finally {
    await browser?.close();
    if (host.exitCode === null && host.signalCode === null) {
      const exited = once(host, "exit");
      host.kill();
      await exited;
    }
  }
}

try {
  await main();
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
