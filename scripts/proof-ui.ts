import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { buildHtml, buildPreviewsHtml } from "./proof-html.ts";

const PKG_DIR = path.resolve(import.meta.dirname, "..");
const PROOF_DIR = path.join(PKG_DIR, "target", "proof");

function isPlaywrightModule(value: unknown): value is PlaywrightModule {
  if (typeof value !== "object" || value === null || !("chromium" in value)) {
    return false;
  }
  const chromium = (value as { chromium?: unknown }).chromium;
  return (
    typeof chromium === "object" &&
    chromium !== null &&
    typeof (chromium as { launch?: unknown }).launch === "function"
  );
}

async function loadPlaywright(): Promise<PlaywrightModule> {
  const configured = process.env.PLAYWRIGHT_MODULE?.trim();
  if (configured) {
    const resolved = path.resolve(configured);
    if (!fs.existsSync(resolved)) {
      throw new Error(`PLAYWRIGHT_MODULE not found at ${resolved}`);
    }
    const mod: unknown = await import(pathToFileURL(resolved).href);
    if (!isPlaywrightModule(mod)) {
      throw new Error(`Invalid Playwright module at ${resolved}`);
    }
    return mod;
  }
  try {
    const specifier = "playwright";
    const mod: unknown = await import(specifier);
    if (isPlaywrightModule(mod)) return mod;
  } catch {
    throw new Error(
      "Playwright is not installed. Set PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs or install playwright locally.",
    );
  }
  throw new Error(
    "Resolved playwright module does not expose chromium.launch.",
  );
}

interface PlaywrightPage {
  setViewportSize: (size: { width: number; height: number }) => Promise<void>;
  setContent: (html: string, options?: { waitUntil?: string }) => Promise<void>;
  addScriptTag: (options: { content: string }) => Promise<unknown>;
  waitForSelector: (
    selector: string,
    options?: { timeout?: number },
  ) => Promise<void>;
  click: (selector: string) => Promise<void>;
  fill: (selector: string, value: string) => Promise<void>;
  textContent: (selector: string) => Promise<string | null>;
  evaluate: <T>(fn: () => T) => Promise<T>;
  screenshot: (options: {
    path: string;
    fullPage?: boolean;
  }) => Promise<Buffer>;
  on: (
    event: string,
    listener: (arg: {
      type?: () => string;
      text?: () => string;
      message?: string;
    }) => void,
  ) => void;
  close: () => Promise<void>;
}

interface PlaywrightBrowser {
  newPage: () => Promise<PlaywrightPage>;
  close: () => Promise<void>;
}

interface PlaywrightModule {
  chromium: {
    executablePath: () => string;
    launch: (options?: {
      headless?: boolean;
      channel?: string;
    }) => Promise<PlaywrightBrowser>;
  };
}

async function buildHarnessScript(): Promise<string> {
  const primitivesPath = path.join(PKG_DIR, "scripts/proof-primitives.tsx");
  const result = await Bun.build({
    entrypoints: [path.join(PKG_DIR, "scripts/proof-harness.tsx")],
    target: "browser",
    format: "iife",
    minify: false,
    plugins: [
      {
        name: "alias-dsh-primitives",
        setup(build) {
          build.onResolve(
            { filter: /^@deepseek-ai\/dsh-client-ui-primitives\/client$/ },
            () => ({ path: primitivesPath }),
          );
        },
      },
    ],
  });
  if (!result.success || result.outputs.length === 0) {
    for (const log of result.logs) console.error(log);
    throw new Error("Failed to bundle UI proof harness.");
  }
  return result.outputs[0]!.text();
}

async function main(): Promise<void> {
  fs.mkdirSync(PROOF_DIR, { recursive: true });

  const script = await buildHarnessScript();
  const pw = await loadPlaywright();
  const browser = await pw.chromium.launch(
    fs.existsSync(pw.chromium.executablePath())
      ? { headless: true }
      : fs.existsSync("/Applications/Google Chrome.app")
        ? { headless: true, channel: "chrome" }
        : { headless: true },
  );

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const viewports: Array<{
    name: string;
    theme: "light" | "dark";
    width: number;
    height: number;
    outFile: string;
  }> = [
    {
      name: "light",
      theme: "light",
      width: 1280,
      height: 800,
      outFile: "ui-light.png",
    },
    {
      name: "dark",
      theme: "dark",
      width: 1280,
      height: 800,
      outFile: "ui-dark.png",
    },
    {
      name: "narrow",
      theme: "light",
      width: 390,
      height: 844,
      outFile: "ui-narrow.png",
    },
  ];

  const metrics: Record<
    string,
    { scrollWidth: number; clientWidth: number; overflow: boolean }
  > = {};
  const interactiveChecks = {
    addedFontDir: false,
    openedEngineInfo: false,
    openedDrawingInfo: false,
    toggledDetails: false,
    switchedSidebarToPdf: false,
  };

  try {
    for (const vp of viewports) {
      const page = await browser.newPage();
      page.on("console", (msg) => {
        if (msg.type?.() === "error")
          consoleErrors.push(msg.text?.() ?? "console error");
      });
      page.on("pageerror", (err) => {
        pageErrors.push(err.message ?? String(err));
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.setContent(buildHtml(vp.theme), { waitUntil: "load" });
      await page.addScriptTag({ content: script });
      await page.waitForSelector('[data-testid="miaotu-settings-page"]', {
        timeout: 10000,
      });

      const dims = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      metrics[vp.name] = {
        ...dims,
        overflow: dims.scrollWidth > dims.clientWidth,
      };

      const shotPath = path.join(PROOF_DIR, vp.outFile);
      await page.screenshot({ path: shotPath, fullPage: true });

      if (vp.name === "light") {
        await page.fill('[data-testid="miaotu-font-input"]', "/opt/gb-fonts");
        await page.click('[data-testid="miaotu-add-font-btn"]');
        const listText = await page.textContent(
          '[data-testid="miaotu-font-list"]',
        );
        interactiveChecks.addedFontDir = Boolean(
          listText?.includes("/opt/gb-fonts"),
        );

        await page.click('[data-testid="miaotu-engine-info-btn"]');
        const engineInfo = await page.textContent(
          '[data-testid="miaotu-engine-metrics"]',
        );
        interactiveChecks.openedEngineInfo = Boolean(
          engineInfo?.includes("SHA-256"),
        );
        await page.click('[data-testid="miaotu-engine-info-btn"]');

        await page.click('[data-testid="miaotu-drawing-info-btn"]');
        const drawingInfo = await page.textContent(
          '[data-testid="miaotu-drawing-info-panel"]',
        );
        interactiveChecks.openedDrawingInfo = Boolean(
          drawingInfo?.includes("A-102-v2.dwg"),
        );
        await page.click('[data-testid="miaotu-drawing-info-btn"]');

        await page.click(
          '[data-testid="miaotu-result-card-cad_inspect"] [data-testid="miaotu-card-toggle-details"]',
        );
        const detailText = await page.textContent(
          '[data-testid="miaotu-result-card-cad_inspect"] [data-testid="miaotu-card-details"]',
        );
        interactiveChecks.toggledDetails = Boolean(
          detailText?.includes("AC1032"),
        );

        await page.click(
          '[data-testid="miaotu-result-card-cad_export_pdf"] [data-testid="miaotu-card-preview-btn"]',
        );
        await page.waitForSelector('[data-testid="miaotu-sidebar-pdf-card"]');
        const sidebarPath = await page.textContent(
          '[data-testid="miaotu-sidebar-path"]',
        );
        interactiveChecks.switchedSidebarToPdf = Boolean(
          sidebarPath?.includes("A-102-review.pdf"),
        );
      }

      await page.close();
    }

    const previewPage = await browser.newPage();
    await previewPage.setViewportSize({ width: 1340, height: 820 });
    await previewPage.setContent(buildPreviewsHtml(PKG_DIR), {
      waitUntil: "load",
    });
    await previewPage.screenshot({
      path: path.join(PROOF_DIR, "ui-previews.png"),
      fullPage: true,
    });
    await previewPage.close();
  } finally {
    await browser.close();
  }

  const report = {
    generatedAt: new Date().toISOString(),
    consoleErrors,
    pageErrors,
    viewports: metrics,
    interactiveChecks,
    screenshots: {
      light: path.join(PROOF_DIR, "ui-light.png"),
      dark: path.join(PROOF_DIR, "ui-dark.png"),
      narrow: path.join(PROOF_DIR, "ui-narrow.png"),
      previews: path.join(PROOF_DIR, "ui-previews.png"),
    },
  };
  fs.writeFileSync(
    path.join(PROOF_DIR, "ui-proof.json"),
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );

  if (consoleErrors.length > 0 || pageErrors.length > 0) {
    throw new Error(
      `UI proof encountered runtime errors: ${JSON.stringify({ consoleErrors, pageErrors })}`,
    );
  }
  for (const [name, item] of Object.entries(metrics)) {
    if (item.overflow) {
      throw new Error(
        `Horizontal overflow detected at ${name}: scrollWidth=${item.scrollWidth} > clientWidth=${item.clientWidth}`,
      );
    }
  }
  if (
    !interactiveChecks.addedFontDir ||
    !interactiveChecks.openedEngineInfo ||
    !interactiveChecks.openedDrawingInfo ||
    !interactiveChecks.toggledDetails ||
    !interactiveChecks.switchedSidebarToPdf
  ) {
    throw new Error(
      `Interactive UI verification failed: ${JSON.stringify(interactiveChecks)}`,
    );
  }

  console.log(
    `[proof-ui] Verified light/dark/narrow/previews -> ${path.join(PROOF_DIR, "ui-proof.json")}`,
  );
}

await main();
