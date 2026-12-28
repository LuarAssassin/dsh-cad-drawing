import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const PKG_DIR = path.resolve(import.meta.dirname, "..");
const PROOF_DIR = path.join(PKG_DIR, "target", "proof");
const PLAYWRIGHT_ENTRY = path.resolve(
  PKG_DIR,
  "../miaowen-pdf/node_modules/playwright/index.mjs",
);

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

const BASE_CSS = `
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
  background: var(--dsw-alias-bg-canvas);
  color: var(--dsw-alias-label-primary);
  overflow-x: hidden;
}
body[data-theme="light"] {
  --dsw-alias-bg-canvas: #F5F6F8;
  --dsw-alias-bg-surface: #FFFFFF;
  --dsw-alias-bg-module-platform: #EDF0F4;
  --dsw-alias-bg-input: #FFFFFF;
  --dsw-alias-bg-button: #FFFFFF;
  --dsw-alias-label-primary: #111827;
  --dsw-alias-label-secondary: #475569;
  --dsw-alias-label-tertiary: #64748B;
  --dsw-alias-border-l2: #DCE1E8;
  --dsw-alias-border-l3: #E6EBF1;
  --miaotu-cobalt: #2563EB;
  --miaotu-cobalt-wash: #EBF2FF;
  --miaotu-amber-bg: #FEF3C7;
  --miaotu-amber-border: #F59E0B;
  --miaotu-amber-text: #92400E;
}
body[data-theme="dark"] {
  --dsw-alias-bg-canvas: #0A0E14;
  --dsw-alias-bg-surface: #121720;
  --dsw-alias-bg-module-platform: #1B2330;
  --dsw-alias-bg-input: #0F1520;
  --dsw-alias-bg-button: #1B2330;
  --dsw-alias-label-primary: #EEF2F7;
  --dsw-alias-label-secondary: #9BA8BC;
  --dsw-alias-label-tertiary: #7B899F;
  --dsw-alias-border-l2: #2A3546;
  --dsw-alias-border-l3: #1F2937;
  --miaotu-cobalt: #60A5FA;
  --miaotu-cobalt-wash: rgba(37, 99, 235, 0.18);
  --miaotu-amber-bg: rgba(217, 119, 6, 0.18);
  --miaotu-amber-border: rgba(245, 158, 11, 0.45);
  --miaotu-amber-text: #FCD34D;
}
.proof-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, 0.9fr);
  gap: 16px;
  padding: 16px;
  max-width: 100%;
}
.proof-panel {
  background: var(--dsw-alias-bg-surface);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  padding: 14px;
  min-width: 0;
  max-width: 100%;
}
.proof-cards {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
@media (max-width: 720px) {
  .proof-grid {
    grid-template-columns: minmax(0, 1fr);
    padding: 10px;
    gap: 12px;
  }
}
`;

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

function buildHtml(theme: "light" | "dark"): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>${BASE_CSS}</style>
</head>
<body data-theme="${theme}">
  <div id="root"></div>
</body>
</html>`;
}

function buildPreviewsHtml(): string {
  const enB64 = fs
    .readFileSync(path.join(PKG_DIR, "docs/preview.svg"))
    .toString("base64");
  const zhB64 = fs
    .readFileSync(path.join(PKG_DIR, "docs/preview.zh.svg"))
    .toString("base64");
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
    .band { padding: 24px; display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
    .band-light { background: #FFFFFF; }
    .band-dark { background: #0D1117; }
    img { width: 100%; height: auto; display: block; border-radius: 12px; }
  </style>
</head>
<body>
  <div class="band band-light">
    <img src="data:image/svg+xml;base64,${enB64}" alt="EN preview light" />
    <img src="data:image/svg+xml;base64,${zhB64}" alt="ZH preview light" />
  </div>
  <div class="band band-dark">
    <img src="data:image/svg+xml;base64,${enB64}" alt="EN preview dark" />
    <img src="data:image/svg+xml;base64,${zhB64}" alt="ZH preview dark" />
  </div>
</body>
</html>`;
}

async function main(): Promise<void> {
  if (!fs.existsSync(PLAYWRIGHT_ENTRY)) {
    throw new Error(`Playwright not found at ${PLAYWRIGHT_ENTRY}`);
  }
  fs.mkdirSync(PROOF_DIR, { recursive: true });

  const script = await buildHarnessScript();
  const pw = (await import(
    pathToFileURL(PLAYWRIGHT_ENTRY).href
  )) as PlaywrightModule;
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

        await page.click(
          '[data-testid="miaotu-result-card-miaotu_inspect"] [data-testid="miaotu-card-toggle-details"]',
        );
        const detailText = await page.textContent(
          '[data-testid="miaotu-result-card-miaotu_inspect"] [data-testid="miaotu-card-details"]',
        );
        interactiveChecks.toggledDetails = Boolean(
          detailText?.includes("AC1032"),
        );

        await page.click(
          '[data-testid="miaotu-result-card-miaotu_export_pdf"] [data-testid="miaotu-card-preview-btn"]',
        );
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
    await previewPage.setContent(buildPreviewsHtml(), { waitUntil: "load" });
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
