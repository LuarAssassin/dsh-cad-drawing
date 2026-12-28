import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { installProfile } from "./dsh-profile.mjs";
import { proveTools } from "./proof-viewer-tools.mjs";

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
const suffix = serve ? "" : "-fallback";
const report = {
  errors: [],
  settings: {},
  viewer: {},
  serve,
  version: version.version,
  tools: [],
};
let requests = 0;

function countRpc(payload) {
  if (payload?.toString().includes("previewDrawing")) requests++;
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
    path: path.join(proof, `v104-${name}${suffix}.png`),
    animations: "disabled",
  });
}

async function settings(page) {
  await page.getByRole("button", { name: "插件", exact: true }).click();
  await page.getByRole("button", { name: "秒图 CAD", exact: true }).click();
  await page.getByText("v1.0.4", { exact: true }).waitFor();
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
    const metrics = await page
      .getByTestId("miaotu-engine-metrics")
      .evaluate((el) => {
        const css = getComputedStyle(el);
        return { background: css.backgroundColor, border: css.borderTopColor };
      });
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
    report.settings[theme] = metrics;
    await capture(page, `settings-${theme}`);
  }
  assert.notEqual(
    report.settings.light.background,
    report.settings.dark.background,
  );
}

async function viewer(page) {
  await page.getByText("新会话", { exact: true }).last().click();
  await page.setViewportSize({ width: 1730, height: 945 });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("打开右侧边栏").click();
  await page.getByText("工作区文件", { exact: true }).click();
  await button(drawing).click();
  const canvas = page.getByTestId("miaotu-canvas");
  const image = page.getByTestId("miaotu-surface-base");
  const detail = page.getByTestId("miaotu-surface-detail");
  const zoomLabel = page.getByTestId("miaotu-zoom");
  const sharp = async () => {
    await detail.waitFor();
    return detail.evaluate(async (el) => {
      await el.decode();
      return {
        width: el.naturalWidth,
        height: el.naturalHeight,
        zIndex: getComputedStyle(el).zIndex,
      };
    });
  };
  const root = page.getByTestId("miaotu-sidebar-preview");
  const ready = async () => {
    await page
      .locator('[data-testid="miaotu-sidebar-preview"][aria-busy=false]')
      .waitFor();
    return image.evaluate(async (el) => {
      await el.decode();
      return {
        width: el.naturalWidth,
        height: el.naturalHeight,
        inline: el.src.startsWith("data:image/png;base64,"),
      };
    });
  };
  await canvas.waitFor();
  const initial = await ready();
  assert.ok(initial.inline);
  assert.equal(await image.getAttribute("alt"), drawing);
  await button("收起侧边栏").click();
  const original = await canvas.boundingBox();
  await page.mouse.move(original.x - 1, 388);
  await page.mouse.down();
  await page.mouse.move(590, 388, { steps: 20 });
  await page.mouse.up();
  const sheets = root.getByRole("group", { name: "图框" });
  const sheet = process.env.MIAOTU_TEST_SHEET ?? "21";
  await sheets.getByText(`#${sheet}`, { exact: true }).click();
  await sheets
    .locator("[aria-pressed=true]")
    .filter({ hasText: `#${sheet}` })
    .waitFor();
  await ready();
  const area = await canvas.boundingBox();
  const frame = await root.boundingBox();
  const fraction = (area.width * area.height) / (frame.width * frame.height);
  assert.ok(fraction >= 0.68);
  assert.ok(await root.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const x = area.x + area.width / 2;
  const y = area.y + area.height / 2;
  const checkBase = async () => {
    assert.ok(
      await image.evaluate(
        (el) =>
          el.complete &&
          el.naturalWidth > 0 &&
          getComputedStyle(el).zIndex === "1",
      ),
    );
  };
  const transform = () => image.evaluate((el) => el.style.transform);
  await page.mouse.move(x + 35, y + 8);
  const atFit = requests;
  await page.mouse.wheel(0, -620);
  const crisp = await sharp();
  const zoom = await zoomLabel.textContent();
  assert.ok(Number.parseFloat(zoom) > 200);
  assert.equal(crisp.zIndex, "2");
  assert.ok(Math.max(crisp.width, crisp.height) <= 2400);
  assert.equal(await page.getByTestId("miaotu-crisp").count(), 0);
  assert.equal(await button("重置视图").count(), 0);
  const autoZoomRpc = requests - atFit;
  assert.equal(autoZoomRpc, 1, "expected one automatic preview RPC");
  await checkBase();
  const before = await transform();
  const prior = await detail.evaluateHandle((el) => el.src);
  const baseNode = await image.elementHandle();
  await page.mouse.move(x + area.width * 0.2, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) {
    await page.mouse.move(x + area.width * (0.2 - step * 0.05), y + step * 3);
    await checkBase();
    assert.ok(await baseNode.evaluate((el) => el.isConnected));
  }
  assert.equal(requests, atFit + 1);
  await page.mouse.up();
  assert.notEqual(await transform(), before);
  await page.waitForFunction((src) => {
    const el = document.querySelector('[data-testid="miaotu-surface-detail"]');
    return el && el.src !== src && el.complete;
  }, prior);
  await prior.dispose();
  await sharp();
  const panRpc = requests - atFit - autoZoomRpc;
  assert.equal(panRpc, 1);
  await checkBase();
  const panned = await transform();
  for (const theme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: theme });
    if (theme === "light") await button("素纸面").click();
    await ready();
    await sharp();
    assert.equal(await transform(), panned);
    assert.equal(await zoomLabel.textContent(), zoom);
    await button("图层").click();
    const drawer = page.getByTestId("miaotu-layer-drawer");
    await drawer.waitFor();
    assert.ok((await drawer.locator("[data-layer-state]").count()) > 0);
    await capture(page, `sidebar-viewer-${theme}`);
    await drawer.getByRole("button", { name: "关闭" }).click();
  }
  await button("图层").click();
  const drawer = page.getByTestId("miaotu-layer-drawer");
  const row = drawer.locator("[data-layer-state]:has(button:enabled)").first();
  const layerName = await row.getAttribute("data-layer-name");
  await drawer.getByRole("searchbox").fill(layerName);
  await row.locator('[data-state="hidden"]').click();
  await page.getByTestId("miaotu-apply-layers").click();
  await ready();
  await sharp();
  assert.equal(await transform(), panned);
  assert.equal(await zoomLabel.textContent(), zoom);
  await button("图层").click();
  assert.equal(await row.getAttribute("data-layer-state"), "hidden");
  await drawer.getByRole("button", { name: "关闭" }).click();
  const beforeZoomOut = requests;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 640);
  await detail.waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  const zoomOutRpc = requests - beforeZoomOut;
  assert.equal(zoomOutRpc, 0);
  await page.mouse.wheel(0, -640);
  await sharp();
  const beforeReset = requests;
  await button("适应").click();
  await detail.waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  assert.equal(requests, beforeReset);
  assert.equal(await zoomLabel.textContent(), "100%");
  assert.deepEqual(await ready(), initial);
  const metrics = await root.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  assert.ok(metrics.scrollWidth <= metrics.clientWidth);
  report.viewer = {
    drawing,
    sheet,
    initial,
    canvasFraction: fraction,
    ...metrics,
    autoZoomRpc,
    panRpc,
    zoomOutRpc,
    fitRpc: requests - beforeReset,
    zoom,
    crisp,
    hiddenLayer: layerName,
  };
  for (const theme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: theme });
    await button(theme === "light" ? "素纸面" : "暗蓝图").click();
    await ready();
    report.tools.push(
      await proveTools({
        page,
        home,
        root,
        canvas,
        ready,
        sharp,
        transform,
        capture,
        serve,
        theme,
      }),
    );
  }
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
    page.setDefaultTimeout(15000);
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
    try {
      await viewer(page);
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
    fs.writeFileSync(path.join(proof, `v104-web${suffix}.json`), `${output}\n`);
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
