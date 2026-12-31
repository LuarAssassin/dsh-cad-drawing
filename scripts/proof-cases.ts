import * as path from "node:path";
import { buildHtml } from "./proof-html.ts";

export interface PlaywrightPage {
  setViewportSize: (size: { width: number; height: number }) => Promise<void>;
  setContent: (html: string, options?: { waitUntil?: string }) => Promise<void>;
  addScriptTag: (options: { content: string }) => Promise<unknown>;
  waitForSelector: (
    selector: string,
    options?: { timeout?: number; state?: "attached" | "visible" },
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

export interface PlaywrightBrowser {
  newPage: () => Promise<PlaywrightPage>;
  close: () => Promise<void>;
}

export interface ProofCase {
  name: string;
  theme: "light" | "dark";
  stageTheme: "dark" | "light";
  layout: "full" | "sidebar";
  width: number;
  height: number;
  outFile: string;
}

export const PROOF_MATRIX: readonly ProofCase[] = [
  {
    name: "light-workspace",
    theme: "light",
    stageTheme: "dark",
    layout: "full",
    width: 1280,
    height: 820,
    outFile: "ui-light.png",
  },
  {
    name: "dark-workspace",
    theme: "dark",
    stageTheme: "dark",
    layout: "full",
    width: 1280,
    height: 820,
    outFile: "ui-dark.png",
  },
  {
    name: "sidebar-dark-blueprint-380",
    theme: "dark",
    stageTheme: "dark",
    layout: "sidebar",
    width: 380,
    height: 820,
    outFile: "ui-sidebar-dark-blueprint-380.png",
  },
  {
    name: "sidebar-dark-paper-380",
    theme: "dark",
    stageTheme: "light",
    layout: "sidebar",
    width: 380,
    height: 820,
    outFile: "ui-sidebar-dark-paper-380.png",
  },
  {
    name: "sidebar-light-blueprint-380",
    theme: "light",
    stageTheme: "dark",
    layout: "sidebar",
    width: 380,
    height: 820,
    outFile: "ui-sidebar-light-blueprint-380.png",
  },
  {
    name: "sidebar-light-paper-380",
    theme: "light",
    stageTheme: "light",
    layout: "sidebar",
    width: 380,
    height: 820,
    outFile: "ui-sidebar-light-paper-380.png",
  },
  {
    name: "sidebar-dark-blueprint-720",
    theme: "dark",
    stageTheme: "dark",
    layout: "sidebar",
    width: 720,
    height: 820,
    outFile: "ui-sidebar-dark-blueprint-720.png",
  },
  {
    name: "sidebar-dark-paper-720",
    theme: "dark",
    stageTheme: "light",
    layout: "sidebar",
    width: 720,
    height: 820,
    outFile: "ui-sidebar-dark-paper-720.png",
  },
  {
    name: "sidebar-light-blueprint-720",
    theme: "light",
    stageTheme: "dark",
    layout: "sidebar",
    width: 720,
    height: 820,
    outFile: "ui-sidebar-light-blueprint-720.png",
  },
  {
    name: "sidebar-light-paper-720",
    theme: "light",
    stageTheme: "light",
    layout: "sidebar",
    width: 720,
    height: 820,
    outFile: "ui-sidebar-light-paper-720.png",
  },
];

export async function captureFeatureCloseups(options: {
  browser: PlaywrightBrowser;
  script: string;
  proofDir: string;
  consoleErrors: string[];
  pageErrors: string[];
}): Promise<Record<string, string>> {
  const { browser, script, proofDir, consoleErrors, pageErrors } = options;
  const shots: Record<string, string> = {};

  const attach = (page: PlaywrightPage) => {
    page.on("console", (msg) => {
      if (msg.type?.() === "error")
        consoleErrors.push(msg.text?.() ?? "console error");
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message ?? String(err));
    });
  };

  {
    const page = await browser.newPage();
    attach(page);
    await page.setViewportSize({ width: 460, height: 820 });
    await page.setContent(
      buildHtml("dark", { stageTheme: "dark", layout: "empty" }),
      { waitUntil: "load" },
    );
    await page.addScriptTag({ content: script });
    await page.waitForSelector('[data-testid="miaotu-workspace-drawings"]', {
      timeout: 10000,
    });
    const out = path.join(proofDir, "ui-echo-empty-dark.png");
    await page.screenshot({ path: out, fullPage: true });
    shots["echo-empty-dark"] = out;
    await page.close();
  }

  {
    const page = await browser.newPage();
    attach(page);
    await page.setViewportSize({ width: 640, height: 820 });
    await page.setContent(
      buildHtml("dark", { stageTheme: "dark", layout: "sidebar" }),
      { waitUntil: "load" },
    );
    await page.addScriptTag({ content: script });
    await page.waitForSelector('[data-testid="miaotu-sidebar-preview"]', {
      timeout: 10000,
    });
    await page.click('[data-testid="miaotu-btn-measure"]');
    await page.waitForSelector('[data-testid="miaotu-takeoff-row-tk-wall"]');
    await page.click('[data-testid="miaotu-takeoff-row-tk-wall"]');
    await page.waitForSelector('[data-testid="miaotu-spotlight-entity"]', {
      state: "attached",
      timeout: 10000,
    });
    await page.waitForSelector("img.mt-surface", { timeout: 10000 });
    await page.evaluate(
      () =>
        new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        ),
    );
    const out = path.join(proofDir, "ui-echo-takeoff-dark.png");
    await page.screenshot({ path: out, fullPage: true });
    shots["echo-takeoff-dark"] = out;
    await page.close();
  }

  {
    const page = await browser.newPage();
    attach(page);
    await page.setViewportSize({ width: 640, height: 820 });
    await page.setContent(
      buildHtml("light", { stageTheme: "light", layout: "sidebar" }),
      { waitUntil: "load" },
    );
    await page.addScriptTag({ content: script });
    await page.waitForSelector('[data-testid="miaotu-sidebar-preview"]', {
      timeout: 10000,
    });
    await page.click('[data-testid="miaotu-btn-markup"]');
    await page.waitForSelector('[data-testid="miaotu-audit-row-au-dim"]');
    await page.click('[data-testid="miaotu-audit-row-au-dim"]');
    await page.waitForSelector('[data-testid="miaotu-audit-badge"]', {
      state: "attached",
      timeout: 10000,
    });
    await page.evaluate(
      () =>
        new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        ),
    );
    const out = path.join(proofDir, "ui-echo-audit-paper.png");
    await page.screenshot({ path: out, fullPage: true });
    shots["echo-audit-paper"] = out;
    await page.close();
  }

  {
    const page = await browser.newPage();
    attach(page);
    await page.setViewportSize({ width: 640, height: 820 });
    await page.setContent(
      buildHtml("dark", { stageTheme: "dark", layout: "sidebar" }),
      { waitUntil: "load" },
    );
    await page.addScriptTag({ content: script });
    await page.waitForSelector('[data-testid="miaotu-sidebar-preview"]', {
      timeout: 10000,
    });
    await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(
        '[data-testid="miaotu-canvas"]',
      );
      if (!el) return;
      const r = el.getBoundingClientRect();
      const cx = r.left + 140;
      const cy = r.top + 260;
      el.dispatchEvent(
        new PointerEvent("pointerdown", {
          clientX: cx,
          clientY: cy,
          pointerId: 1,
          button: 0,
          bubbles: true,
        }),
      );
      el.dispatchEvent(
        new PointerEvent("pointerup", {
          clientX: cx,
          clientY: cy,
          pointerId: 1,
          button: 0,
          bubbles: true,
        }),
      );
    });
    await page.waitForSelector('[data-testid="miaotu-entity-inspector"]');
    await page.click('[data-testid="miaotu-entity-solo-layer"]');
    await page.click('[data-testid="miaotu-btn-layers"]');
    await page.waitForSelector('[data-testid="miaotu-solo-banner"]');
    await page.waitForSelector("img.mt-surface", { timeout: 10000 });
    await page.evaluate(
      () =>
        new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        ),
    );
    const out = path.join(proofDir, "ui-echo-layers-inspector-dark.png");
    await page.screenshot({ path: out, fullPage: true });
    shots["echo-layers-inspector-dark"] = out;
    await page.close();
  }

  return shots;
}
