import * as fs from "node:fs";
import * as path from "node:path";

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

export function buildHtml(theme: "light" | "dark"): string {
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
