import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const HIDE =
  ".mt-controls,.mt-overlay,.mt-drawer,.mt-message{visibility:hidden!important}";

export async function captureGl(page, file) {
  const style = await page.addStyleTag({ content: HIDE });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  const view = await page
    .locator(".mt-gl-host")
    .evaluate((el) => el.dataset.vectorView.split(",").map(Number));
  await page
    .locator("canvas.mt-gl")
    .screenshot({ path: file, animations: "disabled" });
  await style.evaluate((el) => el.remove());
  const [cx, cy, ppw, width, height] = view;
  return { cx, cy, ppw, width, height };
}

export function renderNative(cli, drawing, view, theme, file) {
  const hw = (view.width * 0.44) / view.ppw;
  const hh = (view.height * 0.44) / view.ppw;
  const bbox = [view.cx - hw, view.cy - hh, view.cx + hw, view.cy + hh].join(
    ",",
  );
  const out = JSON.parse(
    execFileSync(
      cli,
      [
        "render",
        drawing,
        "--bbox",
        bbox,
        "--width",
        String(view.width),
        "--height",
        String(view.height),
        "--theme",
        theme,
        "--out",
        file,
      ],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    ),
  );
  return out.elapsed_ms;
}

export async function compare(page, glFile, nativeFile, theme, outPrefix) {
  const toUrl = (file) =>
    `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;
  const bg = theme === "light" ? [245, 246, 248] : [10, 14, 20];
  const result = await page.evaluate(
    async ({ a, b, bg }) => {
      const load = (src) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = src;
        });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      const w = Math.min(ia.width, ib.width);
      const h = Math.min(ia.height, ib.height);
      const read = (img) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const x = c.getContext("2d");
        x.drawImage(img, 0, 0);
        return x.getImageData(0, 0, w, h).data;
      };
      const da = read(ia);
      const db = read(ib);
      const mask = (d) => {
        const m = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
          const s =
            Math.abs(d[i * 4] - bg[0]) +
            Math.abs(d[i * 4 + 1] - bg[1]) +
            Math.abs(d[i * 4 + 2] - bg[2]);
          m[i] = s > 60 ? 1 : 0;
        }
        return m;
      };
      const ma = mask(da);
      const mb = mask(db);
      const dilate = (m) => {
        const o = new Uint8Array(w * h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            if (!m[y * w + x]) continue;
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const xx = x + dx;
                const yy = y + dy;
                if (xx >= 0 && yy >= 0 && xx < w && yy < h) o[yy * w + xx] = 1;
              }
          }
        return o;
      };
      const ra = dilate(ma);
      const rb = dilate(mb);
      let fa = 0;
      let fb = 0;
      let hitA = 0;
      let hitB = 0;
      let abs = 0;
      for (let i = 0; i < w * h; i++) {
        fa += ma[i];
        fb += mb[i];
        if (ma[i] && rb[i]) hitA++;
        if (mb[i] && ra[i]) hitB++;
        for (let k = 0; k < 3; k++)
          abs += Math.abs(da[i * 4 + k] - db[i * 4 + k]);
      }
      let best = { dx: 0, dy: 0, overlap: -1 };
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          let overlap = 0;
          for (let y = 3; y < h - 3; y += 2)
            for (let x = 3; x < w - 3; x += 2)
              overlap += ma[y * w + x] & mb[(y + dy) * w + x + dx];
          if (overlap > best.overlap) best = { dx, dy, overlap };
        }
      const side = document.createElement("canvas");
      side.width = w * 3 + 32;
      side.height = h;
      const sx = side.getContext("2d");
      sx.fillStyle = "#808080";
      sx.fillRect(0, 0, side.width, side.height);
      sx.drawImage(ia, 0, 0);
      sx.drawImage(ib, w + 16, 0);
      const diff = sx.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const color =
          ma[i] && mb[i]
            ? [150, 150, 150]
            : ma[i]
              ? [255, 60, 60]
              : mb[i]
                ? [40, 200, 255]
                : [0, 0, 0];
        diff.data.set([...color, 255], i * 4);
      }
      sx.putImageData(diff, w * 2 + 32, 0);
      return {
        width: w,
        height: h,
        foregroundWebgl2: fa,
        foregroundNative: fb,
        precision: fa ? hitA / fa : 1,
        recall: fb ? hitB / fb : 1,
        shift: [best.dx, best.dy],
        meanAbsDiff: abs / (w * h * 3),
        composite: side.toDataURL("image/png"),
      };
    },
    { a: toUrl(glFile), b: toUrl(nativeFile), bg },
  );
  fs.writeFileSync(
    `${outPrefix}-side-by-side.png`,
    Buffer.from(result.composite.split(",")[1], "base64"),
  );
  delete result.composite;
  for (const key of ["precision", "recall", "meanAbsDiff"])
    result[key] = Number(result[key].toFixed(4));
  return result;
}

export async function parity(page, { cli, drawing, theme, label, dir }) {
  const prefix = path.join(dir, `${label}-${theme}`);
  const glFile = `${prefix}-webgl2.png`;
  const nativeFile = `${prefix}-native.png`;
  const view = await captureGl(page, glFile);
  const nativeMs = renderNative(cli, drawing, view, theme, nativeFile);
  const metrics = await compare(page, glFile, nativeFile, theme, prefix);
  return { label, theme, view, nativeMs, ...metrics };
}
