import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

async function verifyDownload(page, home, id, format) {
  const waiting = page.waitForEvent("download");
  await page.getByTestId(id).click();
  const download = await waiting;
  const saved =
    (await page.getByTestId("miaotu-export-path").textContent())?.trim() ?? "";
  assert.ok(
    saved.startsWith(home) &&
      saved.includes(`${path.sep}.dsh-cad${path.sep}exports`),
    `Expected export under .dsh-cad/exports, got ${saved}`,
  );
  assert.equal(path.basename(saved), download.suggestedFilename());
  assert.equal(path.extname(saved), `.${format}`);
  const buffer = fs.readFileSync(saved);
  assert.ok(buffer.length > 0);
  assert.deepEqual(buffer, fs.readFileSync(await download.path()));
  if (format === "xlsx") {
    assert.ok(buffer.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4])));
    execFileSync("unzip", ["-t", saved]);
    const entries = execFileSync("unzip", ["-Z1", saved], { encoding: "utf8" });
    assert.ok(
      entries.includes("xl/workbook.xml") &&
        entries.includes("xl/worksheets/sheet1.xml"),
    );
  }
  if (format === "pdf") {
    assert.equal(buffer.toString("ascii", 0, 5), "%PDF-");
    assert.ok(buffer.includes("%%EOF"));
    assert.ok(!buffer.includes("/Image"));
  }
  return buffer.length;
}

async function centerHit(page) {
  await page.waitForFunction(() => {
    const canvas = document
      .querySelector('[data-testid="miaotu-canvas"]')
      ?.getBoundingClientRect();
    const hit = document
      .querySelector('[data-testid="miaotu-search-highlight"]')
      ?.getBoundingClientRect();
    return (
      hit &&
      canvas &&
      Math.abs(hit.x + hit.width / 2 - canvas.x - canvas.width / 2) < 1.5 &&
      Math.abs(hit.y + hit.height / 2 - canvas.y - canvas.height / 2) < 1.5
    );
  });
}

export async function proveTools({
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
  vector = false,
}) {
  const get = (id) => page.getByTestId(`miaotu-${id}`);
  let minHit = Infinity;
  const verifySurface = async (drawer) => {
    const targets = await root
      .locator("button:visible,input:visible,select:visible")
      .evaluateAll((els) =>
        Math.min(...els.flatMap((el) => [el.offsetWidth, el.offsetHeight])),
      );
    minHit = Math.min(minHit, targets);
    assert.ok(targets >= 20, `smallest target ${targets}`);
    assert.equal(await root.locator(".mt-drawer").count(), 1);
    for (const surface of [root, drawer])
      assert.ok(
        await surface.evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
  };
  const open = async (name) => {
    await get(`btn-${name}`).click();
    const drawer = get(`${name}-drawer`);
    await drawer.waitFor();
    await verifySurface(drawer);
    return drawer;
  };
  const area = await canvas.boundingBox();
  const x = area.x + area.width / 2;
  const y = area.y + area.height / 2;
  await open("search");
  const before = await transform();
  await get("search-input").fill(process.env.MIAOTU_TEST_QUERY ?? "1");
  await get("search-highlight").waitFor();
  await centerHit(page);
  await sharp();
  assert.notEqual(before, await transform());
  const first = await transform();
  const previous = vector
    ? null
    : await get("surface-detail").evaluateHandle((el) => el.src);
  const total = Number((await get("search-count").textContent()).split("/")[1]);
  assert.ok(total > 1);
  await get("search-next").click();
  if (vector) {
    await page.waitForFunction(
      (value) =>
        document.querySelector('[data-testid="miaotu-surface-webgl2"]')?.dataset
          .vectorView !== value,
      first,
    );
  } else {
    await page.waitForFunction(
      (value) =>
        document.querySelector('[data-testid="miaotu-surface-base"]')?.style
          .transform !== value,
      first,
    );
  }
  await centerHit(page);
  if (previous) {
    await page.waitForFunction((src) => {
      const el = document.querySelector(
        '[data-testid="miaotu-surface-detail"]',
      );
      return el && el.src !== src && el.complete;
    }, previous);
    await previous.dispose();
  }
  await ready();
  await sharp();
  const zoom = await get("zoom").textContent();
  assert.ok(Number.parseFloat(zoom) > 100);
  const after = await transform();
  await capture(page, `search-${theme}`);
  const layers = await open("layers");
  const rows = layers.locator("[data-layer-state]:has(button:enabled)");
  const rowCount = await rows.count();
  const dimmed = rows.nth(Math.min(1, rowCount - 1));
  const hidden = rows.nth(Math.min(2, rowCount - 1));
  const dimName = await dimmed.getAttribute("data-layer-name");
  const hideName = await hidden.getAttribute("data-layer-name");
  await dimmed.locator('[data-state="dimmed"]').click();
  await hidden.locator('[data-state="hidden"]').click();
  await ready();
  await sharp();
  assert.equal(await transform(), after);
  assert.equal(await get("zoom").textContent(), zoom);
  assert.equal(await hidden.getAttribute("data-layer-state"), "hidden");
  await capture(page, `layers-${theme}`);
  const measure = await open("measure");
  const snap = measure.getByRole("button", { name: "捕捉", exact: true });
  assert.equal(await snap.isEnabled(), serve);
  let snapKind = null;
  if (serve) {
    for (let dy = -60; dy <= 60 && !snapKind; dy += 12) {
      for (let dx = -108; dx <= 108 && !snapKind; dx += 16) {
        await page.mouse.move(x + dx, y + dy);
        await page.waitForTimeout(80);
        if (await get("snap").count())
          snapKind = await get("snap").getAttribute("data-kind");
      }
    }
    assert.ok(snapKind, "No snap glyph over the focused drawing text");
    await capture(page, `snap-${theme}`, true);
  }
  await page.mouse.click(x - 130, y - 70);
  await page.mouse.click(x + 70, y + 72);
  await page.waitForFunction(
    () =>
      Number(
        document.querySelector('[data-testid="miaotu-measure-reading"]').dataset
          .value,
      ) > 0,
  );
  const distance = Number(
    await get("measure-reading").getAttribute("data-value"),
  );
  await capture(page, `measure-${theme}`);
  await get("measure-record").click();
  await get("measure-total").waitFor();
  const xlsx = await verifyDownload(page, home, "miaotu-export-xlsx", "xlsx");
  await capture(page, `notebook-${theme}`);
  const csv = await verifyDownload(page, home, "miaotu-export-csv", "csv");
  const markup = await open("markup");
  await markup.getByRole("tab", { name: "云线", exact: true }).click();
  await page.mouse.move(x - 140, y - 74);
  await page.mouse.down();
  await page.mouse.move(x + 130, y + 74, { steps: 10 });
  await canvas.locator('[data-mark="cloud"]').waitFor();
  await page.mouse.up();
  await canvas.locator('[data-mark="cloud"]').waitFor();
  await markup.getByRole("tab", { name: "箭头", exact: true }).click();
  await page.mouse.move(x - 221, y + 104);
  await page.mouse.down();
  await page.mouse.move(x - 122, y + 56, { steps: 6 });
  await page.mouse.up();
  await markup.getByRole("tab", { name: "文字", exact: true }).click();
  await get("mark-text").fill("复核");
  await page.mouse.click(x - 251, y + 122);
  assert.equal(await get("mark-count").textContent(), "3");
  await capture(page, `markup-${theme}`);
  await markup.getByRole("button", { name: "导出含批注 PDF" }).click();
  assert.equal(await root.locator(".mt-drawer").count(), 1);
  const pdfPanel = get("export-drawer");
  for (const tabName of ["当前视图", "纸面反色"])
    assert.equal(
      await pdfPanel
        .getByRole("tab", { name: tabName, exact: true })
        .getAttribute("aria-selected"),
      "true",
    );
  const pdf = await verifyDownload(page, home, "miaotu-export-pdf-btn", "pdf");
  const result = get("export-result").locator("[data-pages]");
  const pages = Number(await result.getAttribute("data-pages"));
  const rasterImages = Number(await result.getAttribute("data-rasters"));
  assert.ok(pages >= 1);
  assert.equal(rasterImages, 0);
  await capture(page, `pdf-${theme}`);
  await verifySurface(pdfPanel);
  await pdfPanel.getByRole("button", { name: "关闭" }).click();
  await open("markup");
  await get("markup-clear-btn").click();
  await get("markup-clear-btn").click();
  await open("layers");
  const resetBtn = get("reset-layers");
  if (await resetBtn.isVisible().catch(() => false)) {
    await resetBtn.click();
  }
  await layers.getByRole("button", { name: "关闭" }).click();
  await ready();
  await root.getByRole("button", { name: "适应", exact: true }).click();
  assert.equal(await get("crisp").count(), 0);
  return {
    theme,
    total,
    zoom,
    dimName,
    hideName,
    distance,
    snapKind,
    xlsx,
    csv,
    pdf,
    pages,
    rasterImages,
    minHit,
    modalDepth: 1,
  };
}
