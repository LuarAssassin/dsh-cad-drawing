import * as fs from "node:fs";
import * as path from "node:path";

const BASE_CSS = `
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  --dsw-font-mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace;
}
body[data-theme="light"] {
  --dsw-alias-bg-base: rgb(255, 255, 255);
  --dsw-alias-bg-layer-1: rgb(255, 255, 255);
  --dsw-alias-bg-layer-2: rgb(255, 255, 255);
  --dsw-alias-card-fill: rgba(98, 134, 179, 0.04);
  --dsw-alias-bg-module-platform: rgba(98, 134, 179, 0.08);
  --dsw-alias-bg-module-platform-hover: rgba(98, 134, 179, 0.14);
  --dsw-alias-bg-ghost-hover: rgba(98, 134, 179, 0.08);
  --dsw-alias-bg-ghost-press: rgba(98, 134, 179, 0.16);
  --dsw-alias-bg-mask-drop: rgba(255, 255, 255, 0.72);
  --dsw-alias-button-primary-fill: rgb(15, 17, 21);
  --dsw-alias-label-primary-foreground: rgb(255, 255, 255);
  --dsw-alias-label-primary: rgb(15, 17, 21);
  --dsw-alias-label-secondary: rgb(82, 86, 94);
  --dsw-alias-label-tertiary: rgb(129, 133, 140);
  --dsw-alias-label-deep-diving: rgb(77, 107, 254);
  --dsw-alias-label-deep-diving-shimmer: rgba(255, 255, 255, 0.9);
  --dsw-alias-border-l1: rgba(15, 23, 42, 0.05);
  --dsw-alias-border-l2: rgba(15, 23, 42, 0.08);
  --dsw-alias-border-l3: rgba(15, 23, 42, 0.14);
  --dsw-alias-border-button-secondary: rgba(15, 23, 42, 0.12);
  --dsw-alias-interactive-bg-selected: rgba(77, 107, 254, 0.1);
  --dsw-alias-interactive-text-selected: rgb(77, 107, 254);
  --dsw-alias-state-business-primary: rgb(77, 107, 254);
  --dsw-alias-state-business-soft: rgba(77, 107, 254, 0.12);
  --dsw-alias-state-warn-primary: rgb(217, 119, 6);
  --dsw-alias-state-warn-label: rgb(180, 83, 9);
  --dsw-alias-state-warn-tertiary: rgba(245, 158, 11, 0.14);
  --dsw-alias-state-error-primary: rgb(219, 48, 69);
  --dsw-alias-state-idle-primary: rgb(151, 157, 166);
  --dsw-elevation-panel: 0 0 0 0.5px rgba(15, 23, 42, 0.09), 0 8px 24px rgba(15, 23, 42, 0.08);
  --dsw-elevation-prominent: 0 0 0 0.5px rgba(15, 23, 42, 0.12), 0 14px 34px rgba(15, 23, 42, 0.14);
}
body[data-theme="dark"] {
  --dsw-alias-bg-base: rgb(21, 21, 23);
  --dsw-alias-bg-layer-1: rgb(42, 43, 46);
  --dsw-alias-bg-layer-2: rgb(35, 35, 36);
  --dsw-alias-card-fill: rgba(255, 255, 255, 0.03);
  --dsw-alias-bg-module-platform: rgba(255, 255, 255, 0.06);
  --dsw-alias-bg-module-platform-hover: rgba(255, 255, 255, 0.1);
  --dsw-alias-bg-ghost-hover: rgba(255, 255, 255, 0.06);
  --dsw-alias-bg-ghost-press: rgba(255, 255, 255, 0.11);
  --dsw-alias-bg-mask-drop: rgba(21, 21, 23, 0.72);
  --dsw-alias-button-primary-fill: rgb(249, 250, 251);
  --dsw-alias-label-primary-foreground: rgb(15, 17, 21);
  --dsw-alias-label-primary: rgb(249, 250, 251);
  --dsw-alias-label-secondary: rgb(171, 174, 182);
  --dsw-alias-label-tertiary: rgb(129, 133, 140);
  --dsw-alias-label-deep-diving: rgb(86, 134, 254);
  --dsw-alias-label-deep-diving-shimmer: rgba(183, 200, 254, 0.85);
  --dsw-alias-border-l1: rgba(255, 255, 255, 0.05);
  --dsw-alias-border-l2: rgba(255, 255, 255, 0.08);
  --dsw-alias-border-l3: rgba(255, 255, 255, 0.13);
  --dsw-alias-border-button-secondary: rgba(255, 255, 255, 0.13);
  --dsw-alias-interactive-bg-selected: rgba(83, 156, 250, 0.16);
  --dsw-alias-interactive-text-selected: rgb(83, 156, 250);
  --dsw-alias-state-business-primary: rgb(83, 156, 250);
  --dsw-alias-state-business-soft: rgba(83, 156, 250, 0.14);
  --dsw-alias-state-warn-primary: rgb(251, 191, 36);
  --dsw-alias-state-warn-label: rgb(251, 191, 36);
  --dsw-alias-state-warn-tertiary: rgba(245, 158, 11, 0.15);
  --dsw-alias-state-error-primary: rgb(242, 90, 90);
  --dsw-alias-state-idle-primary: rgb(151, 157, 166);
  --dsw-elevation-panel: 0 0 0 0.5px rgba(255, 255, 255, 0.1), 0 10px 28px rgba(0, 0, 0, 0.42);
  --dsw-elevation-prominent: 0 0 0 0.5px rgba(255, 255, 255, 0.14), 0 16px 38px rgba(0, 0, 0, 0.55);
}
.proof-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 0.95fr);
  gap: 16px;
  padding: 16px;
  max-width: 100%;
}
.proof-panel {
  background: var(--dsw-alias-card-fill);
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  padding: 14px;
  min-width: 0;
  max-width: 100%;
}
.proof-sidebar-bleed {
  width: 100%;
  height: 100vh;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.proof-sidebar-bleed > .mt-viewer {
  flex: 1 1 auto;
  height: 100%;
}
.proof-cards {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
@media (max-width: 760px) {
  .proof-grid {
    grid-template-columns: minmax(0, 1fr);
    padding: 10px;
    gap: 12px;
  }
}
`;

export function buildHtml(
  theme: "light" | "dark",
  options?: {
    stageTheme?: "dark" | "light";
    layout?: "full" | "sidebar" | "empty";
  },
): string {
  const stageTheme = options?.stageTheme ?? "dark";
  const layout = options?.layout ?? "full";
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>${BASE_CSS}</style>
</head>
<body data-theme="${theme}" data-stage-theme="${stageTheme}" data-layout="${layout}">
  <div id="root"></div>
</body>
</html>`;
}

export function buildPreviewsHtml(pkgDir: string): string {
  const enB64 = fs
    .readFileSync(path.join(pkgDir, "docs/preview.svg"))
    .toString("base64");
  const zhB64 = fs
    .readFileSync(path.join(pkgDir, "docs/preview.zh.svg"))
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
    .band-dark { background: #151517; }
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
