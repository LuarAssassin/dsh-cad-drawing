export async function settle(page) {
  await page.waitForFunction(() => {
    const canvas = document.querySelector('[data-testid="miaotu-canvas"]');
    const host = document.querySelector(".mt-gl-host");
    return (
      canvas?.dataset.renderer === "webgl2" &&
      host?.dataset.vectorLevel === host?.dataset.vectorTarget
    );
  });
  return page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            resolve({ ...document.querySelector(".mt-gl-host").dataset }),
          ),
        ),
      ),
  );
}

export async function paintAfter(page, selector) {
  return page.evaluate(async (target) => {
    const element = document.querySelector(target);
    const start = performance.now();
    element.click();
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    return performance.now() - start;
  }, selector);
}

function summarize(frames) {
  const sorted = [...frames].sort((a, b) => a - b);
  const q = (p) => sorted[Math.floor(p * (sorted.length - 1))] ?? 0;
  const mean = sorted.reduce((s, x) => s + x, 0) / Math.max(1, sorted.length);
  return {
    frames: sorted.length,
    p50: Number(q(0.5).toFixed(2)),
    p95: Number(q(0.95).toFixed(2)),
    max: Number((sorted.at(-1) ?? 0).toFixed(2)),
    fps: Number((1000 / Math.max(mean, 1e-6)).toFixed(1)),
  };
}

export async function wheelZoomFrames(page, { factor = 32, steps = 90 } = {}) {
  const frames = await page.evaluate(
    async ({ factor, steps }) => {
      const el = document.querySelector('[data-testid="miaotu-canvas"]');
      const rect = el.getBoundingClientRect();
      const delta = -Math.log(factor) / 0.002 / steps;
      const out = [];
      let last = performance.now();
      for (let i = 0; i < steps * 2; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const now = performance.now();
        if (i > 0) out.push(now - last);
        last = now;
        el.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: i < steps ? delta : -delta,
            clientX: rect.left + rect.width * 0.47,
            clientY: rect.top + rect.height * 0.53,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      return out;
    },
    { factor, steps },
  );
  return summarize(frames);
}

export async function dragPanFrames(page, box, steps = 120) {
  await page.evaluate(() => {
    window.__miaotuFrames = [];
    let last = performance.now();
    const tick = (now) => {
      window.__miaotuFrames.push(now - last);
      last = now;
      if (window.__miaotuFrames)
        window.__miaotuRaf = requestAnimationFrame(tick);
    };
    window.__miaotuRaf = requestAnimationFrame(tick);
  });
  const x = box.x + box.width * 0.7;
  const y = box.y + box.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await page.mouse.move(
      x - Math.sin(t * Math.PI) * box.width * 0.4,
      y + Math.sin(t * Math.PI * 2) * box.height * 0.2,
    );
  }
  await page.mouse.up();
  const frames = await page.evaluate(() => {
    cancelAnimationFrame(window.__miaotuRaf);
    const out = window.__miaotuFrames.slice(1);
    window.__miaotuFrames = null;
    return out;
  });
  return summarize(frames);
}

export async function gpuName(page) {
  return page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext
      ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
  });
}

export function trackTransport(page) {
  const state = { typert: 0, binary: 0, binaryHeaders: [] };
  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("/api/miaotu/vector")) state.binary += 1;
    else if (
      req.method() === "POST" &&
      url.includes("/api/") &&
      (url.includes("openDrawingSession") ||
        url.includes("viewerQuery") ||
        (req.postData() ?? "").includes("openDrawingSession") ||
        (req.postData() ?? "").includes("rasterViewport") ||
        (req.postData() ?? "").includes("vectorTiles"))
    )
      state.typert += 1;
  });
  page.on("response", async (res) => {
    if (!res.url().includes("/api/miaotu/vector")) return;
    const headers = await res.allHeaders();
    state.binaryHeaders.push({
      status: res.status(),
      type: headers["content-type"],
      encoding: headers["content-encoding"] ?? null,
      cache: headers["cache-control"],
      bytes: Number(headers["content-length"] ?? 0),
    });
  });
  return state;
}
