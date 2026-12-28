import assert from "node:assert/strict";
import { paintAfter, settle } from "./proof-vector-metrics.mjs";
import { proveTools } from "./proof-viewer-tools.mjs";

export async function vectorViewer({
  page,
  report,
  transport,
  capture,
  drawing,
  home,
}) {
  await page.getByText("新会话", { exact: true }).last().click();
  await page.setViewportSize({ width: 1730, height: 945 });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("打开右侧边栏").click();
  await page.getByText("工作区文件", { exact: true }).click();
  await button(drawing).click();
  const canvas = page.getByTestId("miaotu-canvas");
  const image = page.getByTestId("miaotu-surface-base");
  const zoomLabel = page.getByTestId("miaotu-zoom");
  const root = page.getByTestId("miaotu-sidebar-preview");
  const ready = async () => {
    await page
      .locator('[data-testid="miaotu-sidebar-preview"][aria-busy=false]')
      .waitFor();
    return image.evaluate(async (el) => {
      await el.decode();
      return { width: el.naturalWidth, height: el.naturalHeight };
    });
  };
  const sharp = () => settle(page);
  const transform = () => image.evaluate((el) => el.style.transform);
  await canvas.waitFor();
  const initial = await ready();
  const first = await settle(page);
  assert.equal(first.vectorTransport, "binary");
  assert.equal(first.vectorRpcFallbacks, "0");
  assert.equal(
    await image.evaluate((el) => getComputedStyle(el).visibility),
    "hidden",
  );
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
  await settle(page);
  const area = await canvas.boundingBox();
  const frame = await root.boundingBox();
  const fraction = (area.width * area.height) / (frame.width * frame.height);
  assert.ok(fraction >= 0.68);
  assert.ok(await root.evaluate((el) => el.scrollWidth <= el.clientWidth));
  const x = area.x + area.width / 2;
  const y = area.y + area.height / 2;
  await page.mouse.move(x + 35, y + 8);
  const atFit = { ...transport };
  await page.mouse.wheel(0, -620);
  await settle(page);
  const zoom = await zoomLabel.textContent();
  assert.ok(Number.parseFloat(zoom) > 200);
  assert.equal(await page.getByTestId("miaotu-surface-detail").count(), 0);
  await page.mouse.move(x + area.width * 0.2, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++)
    await page.mouse.move(x + area.width * (0.2 - step * 0.05), y + step * 3);
  await page.mouse.up();
  await settle(page);
  const panned = await transform();
  const zoomPanRpc = transport.typert - atFit.typert;
  assert.equal(zoomPanRpc, 0, "zoom/pan must not issue Typert RPCs");
  const paint = {};
  for (const theme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme: theme });
    const before = transport.typert;
    const label = theme === "light" ? "素纸面" : "暗蓝图";
    paint[theme] = await paintAfter(
      page,
      `[aria-label="${label}"], [title="${label}"]`,
    );
    await settle(page);
    assert.equal(transport.typert, before, "theme switch must not RPC");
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
  const beforeLayers = transport.typert;
  const layerPaint = await paintAfter(
    page,
    '[data-testid="miaotu-apply-layers"]',
  );
  await settle(page);
  assert.equal(transport.typert, beforeLayers, "layer state must not RPC");
  assert.equal(await transform(), panned);
  await button("图层").click();
  assert.equal(await row.getAttribute("data-layer-state"), "hidden");
  await drawer.getByRole("button", { name: "关闭" }).click();
  const beforeNav = { ...transport };
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 640);
  await settle(page);
  await page.mouse.wheel(0, -640);
  await settle(page);
  await button("适应").click();
  await settle(page);
  assert.equal(await zoomLabel.textContent(), "100%");
  await button("1:1").click();
  await settle(page);
  await button("适应").click();
  await settle(page);
  const navRpc = transport.typert - beforeNav.typert;
  assert.equal(navRpc, 0);
  const metrics = await root.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  assert.ok(metrics.scrollWidth <= metrics.clientWidth);
  for (const header of transport.binaryHeaders) {
    assert.equal(header.encoding, null, "binary tiles must not be gzipped");
    assert.equal(header.type, "application/octet-stream");
    assert.equal(header.cache, "no-store, no-transform");
  }
  report.viewer = {
    renderer: "webgl2",
    drawing,
    sheet,
    initial,
    canvasFraction: fraction,
    ...metrics,
    zoom,
    zoomPanRpc,
    navRpc,
    themePaintMs: paint,
    layerPaintMs: layerPaint,
    hiddenLayer: layerName,
    binaryRequests: transport.binary,
    binaryHeaders: transport.binaryHeaders.slice(0, 4),
    first,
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
        serve: true,
        theme,
        vector: true,
      }),
    );
  }
}
