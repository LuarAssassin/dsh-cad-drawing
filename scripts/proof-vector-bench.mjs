import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { installProfile } from "./dsh-profile.mjs";
import {
  dragPanFrames,
  gpuName,
  paintAfter,
  settle,
  trackTransport,
  wheelZoomFrames,
} from "./proof-vector-metrics.mjs";
import { parity } from "./proof-vector-parity.mjs";

const { MIAOTU_CLI_BIN, PLAYWRIGHT_MODULE, MIAOTU_BENCH_DWGS, CHROME_BIN } =
  process.env;
assert.ok(
  process.argv[2] && MIAOTU_CLI_BIN && PLAYWRIGHT_MODULE && MIAOTU_BENCH_DWGS,
  "Provide a packed .tgz, MIAOTU_CLI_BIN, PLAYWRIGHT_MODULE and MIAOTU_BENCH_DWGS (path-delimited).",
);
const drawings = MIAOTU_BENCH_DWGS.split(path.delimiter).filter(Boolean);
const queries = (process.env.MIAOTU_BENCH_QUERIES ?? "").split("|");
const { chromium } = await import(
  pathToFileURL(path.resolve(PLAYWRIGHT_MODULE)).href
);
const proof = path.resolve("target/proof");
const shots = path.join(proof, "vector");
fs.mkdirSync(shots, { recursive: true });
const home = fs.mkdtempSync(path.join(proof, "bench-"));
const env = { ...process.env, DSH_HOME: home };

async function webUrl(host) {
  const lines = createInterface({ input: host.stdout });
  for await (const line of lines) {
    const url = /dsh web: (http:\/\/127\.0\.0\.1:\d+\/\S*)/.exec(line)?.[1];
    if (url) {
      lines.close();
      return url;
    }
  }
  throw new Error("DSH exited before returning a Web URL");
}

function serveRss() {
  const rows = execFileSync("ps", ["-A", "-o", "rss=,command="], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((row) => row.includes(MIAOTU_CLI_BIN) && row.includes(" serve"));
  return rows.reduce(
    (sum, row) => sum + Number(row.trim().split(/\s+/)[0]) * 1024,
    0,
  );
}

async function dismissOnboarding(page) {
  await page.getByText("新会话", { exact: true }).last().waitFor();
  await page.waitForTimeout(1500);
  for (let round = 0; round < 4; round++) {
    const proceed = page.getByRole("button", { name: "继续", exact: true });
    const close = page
      .getByRole("dialog")
      .getByRole("button", { name: "关闭", exact: true });
    if (await proceed.isVisible()) await proceed.click();
    else if (await close.first().isVisible()) await close.first().click();
    else return;
    await page.waitForTimeout(400);
  }
}

async function openDrawing(page, name, firstRun) {
  const button = (label) =>
    page.getByRole("button", { name: label, exact: true });
  if (firstRun) {
    await page.getByText("新会话", { exact: true }).last().click();
    await button("打开右侧边栏").click();
    await page.getByText("工作区文件", { exact: true }).click();
  } else if (!(await button(name).isVisible())) {
    const files = page.getByText("文件", { exact: true }).first();
    await ((await files.isVisible())
      ? files
      : page.getByText("工作区文件", { exact: true })
    ).click();
  }
  const start = Date.now();
  await button(name).click();
  const wait = (mode) =>
    page.waitForFunction(
      ([target, kind]) => {
        const root = document.querySelector(
          '[data-testid="miaotu-sidebar-preview"]',
        );
        if (!root?.textContent?.includes(target)) return false;
        return kind === "raster"
          ? root.getAttribute("aria-busy") === "false"
          : document.querySelector('[data-testid="miaotu-canvas"]')?.dataset
              .renderer === "webgl2";
      },
      [name, mode],
      { timeout: 120000 },
    );
  await wait("raster");
  const raster = Date.now() - start;
  await wait("webgl2");
  return { rasterReadyMs: raster, webgl2ReadyMs: Date.now() - start };
}

async function delta(transport, run) {
  const before = { typert: transport.typert, binary: transport.binary };
  const value = await run();
  return {
    ...value,
    typertRpc: transport.typert - before.typert,
    binaryGets: transport.binary - before.binary,
  };
}

async function styleToggle(page, transport, selector) {
  return delta(transport, async () => {
    const paintMs = await paintAfter(page, selector);
    const stats = await settle(page);
    return {
      paintMs: Number(paintMs.toFixed(1)),
      styleMs: Number(stats.vectorStyleMs),
    };
  });
}

async function zoomTo(page, percent, anchor) {
  const label = await page.getByTestId("miaotu-zoom").textContent();
  const current = Number.parseFloat(label) / 100;
  await page.evaluate(
    ({ factor, anchor }) => {
      const el = document.querySelector('[data-testid="miaotu-canvas"]');
      const rect = el.getBoundingClientRect();
      el.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -Math.log(factor) / 0.002,
          clientX: rect.left + rect.width * anchor[0],
          clientY: rect.top + rect.height * anchor[1],
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { factor: percent / 100 / current, anchor },
  );
  return settle(page);
}

async function tools(page, transport, query, label) {
  const get = (id) => page.getByTestId(`miaotu-${id}`);
  const out = {};
  if (query) {
    await get("btn-search").click();
    await get("search-input").fill(query);
    await get("search-highlight").waitFor();
    const stats = await settle(page);
    out.search = {
      query,
      total: (await get("search-count").textContent()).trim(),
      zoom: await get("zoom").textContent(),
      level: stats.vectorLevel,
    };
    await page
      .locator(".mt-drawer")
      .getByRole("button", { name: "关闭" })
      .click();
  }
  const canvas = await get("canvas").boundingBox();
  const cx = canvas.x + canvas.width / 2;
  const cy = canvas.y + canvas.height / 2;
  await get("btn-measure").click();
  let snapKind = null;
  for (let dy = -90; dy <= 90 && !snapKind; dy += 15)
    for (let dx = -150; dx <= 150 && !snapKind; dx += 20) {
      await page.mouse.move(cx + dx, cy + dy);
      await page.waitForTimeout(70);
      if (await get("snap").count())
        snapKind = await get("snap").getAttribute("data-kind");
    }
  await page.mouse.click(cx - 120, cy - 60);
  await page.mouse.click(cx + 90, cy + 70);
  await page.waitForFunction(
    () =>
      Number(
        document.querySelector('[data-testid="miaotu-measure-reading"]')
          ?.dataset.value,
      ) > 0,
  );
  out.measure = {
    snapKind,
    distance: Number(await get("measure-reading").getAttribute("data-value")),
  };
  await page.screenshot({ path: path.join(shots, `${label}-measure.png`) });
  await page
    .locator(".mt-drawer")
    .getByRole("button", { name: "关闭" })
    .click();
  await get("btn-export").click();
  await get("export-pdf-btn").click();
  const result = get("export-result").locator("[data-pages]");
  await result.waitFor({ timeout: 120000 });
  const outPath = await get("export-path").getAttribute("title");
  const pdf = fs.readFileSync(outPath);
  out.pdf = {
    bytes: pdf.length,
    pages: Number(await result.getAttribute("data-pages")),
    rasterImages: Number(await result.getAttribute("data-rasters")),
    hasImageXObject: pdf.includes("/Image"),
  };
  assert.equal(out.pdf.rasterImages, 0);
  assert.equal(out.pdf.hasImageXObject, false);
  await page
    .locator(".mt-drawer")
    .getByRole("button", { name: "关闭" })
    .click();
  out.renderer = await get("canvas").getAttribute("data-renderer");
  assert.equal(out.renderer, "webgl2");
  out.typertTotal = transport.typert;
  return out;
}

async function bench(page, file, index) {
  const name = path.basename(file);
  const label = `d${index + 1}`;
  const transport = trackTransport(page);
  const open = await openDrawing(page, name, index === 0);
  const first = await settle(page);
  const report = { label, name, open, first: { ...first } };
  assert.equal(first.vectorTransport, "binary");
  const canvasBox = await page.getByTestId("miaotu-canvas").boundingBox();
  report.zoomCold = await delta(transport, async () => {
    const frames = await wheelZoomFrames(page);
    await settle(page);
    return frames;
  });
  await page.waitForTimeout(1500);
  report.zoomWarm = await delta(transport, async () => {
    const frames = await wheelZoomFrames(page);
    await settle(page);
    return frames;
  });
  report.pan = await delta(transport, async () => {
    const frames = await dragPanFrames(page, canvasBox);
    await settle(page);
    return frames;
  });
  await page.getByRole("button", { name: "适应", exact: true }).click();
  await settle(page);
  report.parity = [];
  for (const theme of ["light", "dark"]) {
    const labelText = theme === "light" ? "素纸面" : "暗蓝图";
    report[`theme-${theme}`] = await styleToggle(
      page,
      transport,
      `[aria-label="${labelText}"]`,
    );
    await page.getByRole("button", { name: "适应", exact: true }).click();
    for (const [zoomPct, tag] of [
      [200, "overview-200"],
      [3200, "deep-3200"],
    ]) {
      await zoomTo(page, zoomPct, [0.5, 0.5]);
      report.parity.push(
        await parity(page, {
          cli: MIAOTU_CLI_BIN,
          drawing: file,
          theme,
          label: `${label}-${tag}`,
          dir: shots,
        }),
      );
    }
  }
  await page.getByRole("button", { name: "适应", exact: true }).click();
  await settle(page);
  await page.getByTestId("miaotu-btn-layers").click();
  const rows = page.locator("[data-layer-state]:has(button:enabled)");
  await rows.nth(0).locator('[data-state="hidden"]').click();
  await rows.nth(1).locator('[data-state="dimmed"]').click();
  report.layers = await styleToggle(
    page,
    transport,
    '[data-testid="miaotu-apply-layers"]',
  );
  await page.screenshot({ path: path.join(shots, `${label}-layers.png`) });
  await page.getByTestId("miaotu-btn-layers").click();
  await page.getByRole("button", { name: "恢复全部" }).click();
  await page.getByTestId("miaotu-apply-layers").click();
  await settle(page);
  const stats = await settle(page);
  report.memory = {
    gpuBytes: Number(stats.vectorGpuBytes),
    residentTiles: Number(stats.vectorResident),
    transferredBytes: Number(stats.vectorBytes),
    binaryRequests: Number(stats.vectorRequests),
    maxBatchMs: Number(stats.vectorMaxMs),
    jsHeapBytes: await page.evaluate(
      () => performance.memory?.usedJSHeapSize ?? null,
    ),
    serveRssBytes: serveRss(),
  };
  report.tools = await tools(page, transport, queries[index], label);
  report.binaryHeaders = transport.binaryHeaders.slice(0, 3);
  report.gzipped = transport.binaryHeaders.some((h) => h.encoding);
  assert.equal(report.gzipped, false);
  for (const key of ["zoomWarm", "pan", "layers", "theme-light", "theme-dark"])
    assert.equal(report[key].typertRpc, 0, `${key} must not issue Typert RPCs`);
  return report;
}

async function main() {
  const workspace = path.join(home, "deepseek-harness", "default-workspace");
  fs.mkdirSync(workspace, { recursive: true });
  for (const file of drawings)
    fs.symlinkSync(
      path.resolve(file),
      path.join(workspace, path.basename(file)),
    );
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
  const results = {
    cli: JSON.parse(
      execFileSync(MIAOTU_CLI_BIN, ["version"], { encoding: "utf8" }),
    ),
    drawings: [],
    errors: [],
  };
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
      colorScheme: "dark",
      viewport: { width: 1730, height: 945 },
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    page.setDefaultTimeout(60000);
    page.on("pageerror", (err) => results.errors.push(err.message));
    await page.goto(url);
    await dismissOnboarding(page);
    results.gpu = await gpuName(page);
    for (const [index, file] of drawings.entries()) {
      const report = await bench(page, file, index).catch(async (error) => {
        await page.screenshot({
          path: path.join(shots, `failure-${index}.png`),
        });
        throw error;
      });
      results.drawings.push(report);
      console.log(JSON.stringify(report, null, 2));
    }
    assert.deepEqual(results.errors, []);
  } finally {
    fs.writeFileSync(
      path.join(proof, "v105-vector-bench.json"),
      `${JSON.stringify(results, null, 2)}\n`,
    );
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
