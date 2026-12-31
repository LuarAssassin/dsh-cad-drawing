import type { PlaywrightBrowser } from "./proof-cases.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { captureFeatureCloseups, PROOF_MATRIX } from "./proof-cases.ts";
import { buildHtml, buildPreviewsHtml } from "./proof-html.ts";

const PKG_DIR = path.resolve(import.meta.dirname, "..");
const PROOF_DIR = path.join(PKG_DIR, "target", "proof");

interface PlaywrightModule {
  chromium: {
    executablePath: () => string;
    launch: (options?: {
      headless?: boolean;
      channel?: string;
    }) => Promise<PlaywrightBrowser>;
  };
}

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
  } catch {}
  const fallbacks = [
    path.resolve(PKG_DIR, "../miaowen-pdf/node_modules/playwright/index.mjs"),
    path.resolve(PKG_DIR, "../miaohui-meet/node_modules/playwright/index.mjs"),
  ];
  for (const candidate of fallbacks) {
    if (fs.existsSync(candidate)) {
      const mod: unknown = await import(pathToFileURL(candidate).href);
      if (isPlaywrightModule(mod)) return mod;
    }
  }
  throw new Error(
    "Playwright is not installed. Set PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs or install playwright locally.",
  );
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
  const metrics: Record<
    string,
    {
      scrollWidth: number;
      clientWidth: number;
      toolbarScrollWidth: number;
      toolbarClientWidth: number;
      diffBarHeight: number;
      spaceTextClipped: boolean;
      overflow: boolean;
    }
  > = {};
  const interactiveChecks = {
    addedFontDir: false,
    openedEngineInfo: false,
    openedDrawingInfo: false,
    toggledDetails: false,
    openedTakeoffDrawer: false,
    openedAuditDrawer: false,
    switchedSidebarToPdf: false,
  };
  let closeupShots: Record<string, string> = {};

  try {
    for (const vp of PROOF_MATRIX) {
      const page = await browser.newPage();
      page.on("console", (msg) => {
        if (msg.type?.() === "error")
          consoleErrors.push(msg.text?.() ?? "console error");
      });
      page.on("pageerror", (err) => {
        pageErrors.push(err.message ?? String(err));
      });

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.setContent(
        buildHtml(vp.theme, {
          stageTheme: vp.stageTheme,
          layout: vp.layout,
        }),
        { waitUntil: "load" },
      );
      await page.addScriptTag({ content: script });
      await page.waitForSelector('[data-testid="miaotu-sidebar-preview"]', {
        timeout: 10000,
      });

      const dims = await page.evaluate(() => {
        const bar = document.querySelector<HTMLElement>(
          '[data-testid="miaotu-toolbar"]',
        );
        const diffBar = document.querySelector<HTMLElement>(
          '[data-testid="miaotu-diff-restore-bar"]',
        );
        const spaceSpan = document.querySelector<HTMLElement>(
          '[data-testid="miaotu-space-trigger"] > span',
        );
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          toolbarScrollWidth: bar?.scrollWidth ?? 0,
          toolbarClientWidth: bar?.clientWidth ?? 0,
          diffBarHeight: Math.round(
            diffBar?.getBoundingClientRect().height ?? 0,
          ),
          spaceTextClipped: spaceSpan
            ? spaceSpan.scrollWidth > spaceSpan.clientWidth + 1
            : false,
        };
      });
      metrics[vp.name] = {
        ...dims,
        overflow:
          dims.scrollWidth > dims.clientWidth ||
          dims.toolbarScrollWidth > dims.toolbarClientWidth ||
          dims.diffBarHeight > 36 ||
          dims.spaceTextClipped,
      };

      const shotPath = path.join(PROOF_DIR, vp.outFile);
      await page.screenshot({ path: shotPath, fullPage: true });

      if (vp.name === "light-workspace") {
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

        await page.click('[data-testid="miaotu-btn-measure"]');
        const takeoffDrawer = await page.textContent(
          '[data-testid="miaotu-measure-drawer"]',
        );
        interactiveChecks.openedTakeoffDrawer = Boolean(
          takeoffDrawer?.includes("GZ1"),
        );

        await page.click('[data-testid="miaotu-btn-markup"]');
        const auditDrawer = await page.textContent(
          '[data-testid="miaotu-markup-drawer"]',
        );
        interactiveChecks.openedAuditDrawer = Boolean(
          auditDrawer?.includes("3600"),
        );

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

    closeupShots = await captureFeatureCloseups({
      browser,
      script,
      proofDir: PROOF_DIR,
      consoleErrors,
      pageErrors,
    });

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
      ...Object.fromEntries(
        PROOF_MATRIX.map((vp) => [vp.name, path.join(PROOF_DIR, vp.outFile)]),
      ),
      ...closeupShots,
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
        `Layout regression at ${name}: doc=${item.scrollWidth}/${item.clientWidth}, toolbar=${item.toolbarScrollWidth}/${item.toolbarClientWidth}, diffBarHeight=${item.diffBarHeight}, spaceTextClipped=${String(item.spaceTextClipped)}`,
      );
    }
  }
  if (
    !interactiveChecks.addedFontDir ||
    !interactiveChecks.openedEngineInfo ||
    !interactiveChecks.openedDrawingInfo ||
    !interactiveChecks.openedTakeoffDrawer ||
    !interactiveChecks.openedAuditDrawer ||
    !interactiveChecks.toggledDetails ||
    !interactiveChecks.switchedSidebarToPdf
  ) {
    throw new Error(
      `Interactive UI verification failed: ${JSON.stringify(interactiveChecks)}`,
    );
  }

  console.log(
    `[proof-ui] Verified ${PROOF_MATRIX.length} matrix combinations + ${Object.keys(closeupShots).length} feature closeups -> ${path.join(PROOF_DIR, "ui-proof.json")}`,
  );
}

await main();
