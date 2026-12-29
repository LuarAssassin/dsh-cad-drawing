import assert from "node:assert/strict";
import { proveTools } from "./proof-viewer-tools.mjs";

export async function rasterViewer({
  page,
  report,
  rpc,
  capture,
  drawing,
  home,
  serve,
}) {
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
  const sheet = process.env.MIAOTU_TEST_SHEET ?? "21";
  const select = root.getByTestId("miaotu-sheet-select");
  await select.selectOption(sheet);
  await page.waitForFunction(
    (value) =>
      document.querySelector('[data-testid="miaotu-sheet-select"]')?.value ===
      value,
    sheet,
  );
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
  const atFit = rpc();
  await page.mouse.wheel(0, -620);
  const crisp = await sharp();
  const zoom = await zoomLabel.textContent();
  assert.ok(Number.parseFloat(zoom) > 200);
  assert.equal(crisp.zIndex, "2");
  assert.ok(Math.max(crisp.width, crisp.height) <= 2400);
  assert.equal(await page.getByTestId("miaotu-crisp").count(), 0);
  assert.equal(await button("重置视图").count(), 0);
  const autoZoomRpc = rpc() - atFit;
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
  await page.mouse.up();
  assert.notEqual(await transform(), before);
  await page.waitForFunction((src) => {
    const el = document.querySelector('[data-testid="miaotu-surface-detail"]');
    return el && el.src !== src && el.complete;
  }, prior);
  await prior.dispose();
  await sharp();
  const panRpc = rpc() - atFit - autoZoomRpc;
  assert.ok(panRpc >= 1 && panRpc <= 4, `coalesced pan RPCs: ${panRpc}`);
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
  const beforeZoomOut = rpc();
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 640);
  await detail.waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  const zoomOutRpc = rpc() - beforeZoomOut;
  assert.equal(zoomOutRpc, 0);
  await page.mouse.wheel(0, -640);
  await sharp();
  const beforeReset = rpc();
  await button("适应").click();
  await detail.waitFor({ state: "detached" });
  await page.waitForTimeout(400);
  assert.equal(rpc(), beforeReset);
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
    fitRpc: rpc() - beforeReset,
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
