export const viewerStyles = `
.mt-viewer {
  --mt-bg:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,Canvas));
  --mt-base:var(--dsw-alias-bg-base,Canvas);
  --mt-slot:var(--dsw-alias-bg-module-platform,rgba(148,163,184,0.12));
  --mt-muted:var(--dsw-alias-label-secondary,rgb(97,102,107));
  --mt-tertiary:var(--dsw-alias-label-tertiary,rgb(129,133,140));
  --mt-edge:var(--dsw-alias-border-l2,rgba(148,163,184,0.2));
  --mt-edge-strong:var(--dsw-alias-border-l3,rgba(148,163,184,0.28));
  --mt-hover:var(--dsw-alias-interactive-bg-hover,rgba(148,163,184,0.1));
  --mt-selected:var(--dsw-alias-button-ghost-active-fill,rgba(148,163,184,0.18));
  --mt-accent:var(--dsw-alias-state-business-primary,rgb(83,156,250));
  --mt-accent-soft:var(--dsw-alias-state-business-tertiary,rgba(122,170,255,0.16));
  --mt-warn:var(--dsw-alias-state-warn-label,rgb(221,134,41));
  --mt-danger:var(--dsw-alias-state-error-primary,rgb(242,90,90));
  --mt-elev:var(--dsw-elevation-panel,0 0 0 0.5px var(--mt-edge-strong),0 8px 24px rgba(0,0,0,0.18));
  --mt-mono:var(--dsw-font-mono,ui-monospace,"SFMono-Regular",Menlo,Monaco,Consolas,monospace);
  container-type:inline-size;
  position:relative;
  flex:1 1 auto;
  height:100%;
  min-height:230px;
  overflow:hidden;
  background:var(--mt-base);
}
.mt-viewer * {box-sizing:border-box}
.mt-viewer button, .mt-viewer input {
  font:inherit; color:inherit; margin:0; accent-color:var(--mt-accent);
}
.mt-viewer button, .mt-viewer .mt-line {
  display:flex; align-items:center; gap:5px;
}
.mt-viewer button {
  position:relative; background:none; border:0; padding:0 7px; min-width:28px; min-height:28px;
  height:28px; justify-content:center; cursor:pointer; border-radius:6px; flex-shrink:0;
  white-space:nowrap; font-size:12px; font-weight:500;
}
.mt-viewer :focus-visible {outline:1.5px solid var(--mt-accent);outline-offset:-1.5px}
@media (hover: hover) {
  .mt-viewer button:not(:disabled):hover {background:var(--mt-hover)}
  .mt-viewer button.mt-primary:not(:disabled):hover {background:var(--dsw-alias-button-primary-hover,rgb(67,69,74))}
  .mt-viewer [data-echo-tip]:hover::after {opacity:1;transform:translateX(-50%) translateY(0)}
}
.mt-viewer button:not(:disabled):active {transform:scale(0.97)}
.mt-viewer button:disabled {opacity:.45; cursor:default}
.mt-viewer button[aria-pressed=true], .mt-viewer button[aria-expanded=true] {
  color:var(--dsw-alias-label-primary,currentColor); background:var(--mt-selected);
}
.mt-viewer button.mt-primary {
  background:var(--dsw-alias-button-primary-fill,rgb(15,17,21));
  color:var(--dsw-alias-label-primary-foreground,rgb(255,255,255));
  padding-inline:12px;
}
.mt-viewer button.mt-outline-btn {
  border:0.5px solid var(--mt-edge-strong); background:transparent; padding-inline:9px;
}
.mt-viewer button.mt-danger-outline {
  color:var(--mt-danger); border-color:color-mix(in srgb,var(--mt-danger) 42%,transparent);
}
.mt-viewer button.mt-btn-morphed {
  background:var(--mt-accent-soft)!important; color:var(--mt-accent)!important; border-color:transparent!important;
}
.mt-viewer button.mt-btn-confirming {
  background:var(--mt-danger)!important; color:#fff!important; border-color:var(--mt-danger)!important; padding-inline:10px!important;
}
.mt-viewer [data-echo-tip]::after {
  content:attr(data-echo-tip); position:absolute; top:calc(100% + 6px); left:50%;
  transform:translateX(-50%) translateY(-2px); padding:4px 8px; border-radius:6px;
  background:var(--dsw-alias-tooltip-bg,rgb(44,44,46)); color:var(--dsw-alias-tooltip-label,#fff);
  font-size:11px; font-weight:500; white-space:nowrap; pointer-events:none; opacity:0;
  box-shadow:0 4px 12px rgba(0,0,0,0.28); z-index:60;
}
.mt-viewer input {
  width:100%; min-width:0; background:var(--mt-slot); min-height:30px; height:30px;
  padding:0 9px; border-radius:7px; border:0.5px solid var(--mt-edge); font-size:12px;
}
.mt-viewer input::placeholder {color:var(--mt-tertiary)}
.mt-viewer .mt-bar {
  height:38px; min-height:38px; padding:0 6px; gap:2px; flex-shrink:0;
  border-bottom:0.5px solid var(--mt-edge-strong); background:var(--mt-base);
  position:relative; z-index:20; overflow:visible;
}
.mt-viewer .mt-number {
  font:11.5px var(--mt-mono); font-variant-numeric:tabular-nums;
}
.mt-secondary {color:var(--mt-muted); font-size:11.5px}
.mt-truncate {min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.mt-divider {width:0.5px;height:15px;background:var(--mt-edge-strong);flex-shrink:0;margin:0 3px}
.mt-count-pip {
  font:600 10px/14px var(--mt-mono); font-variant-numeric:tabular-nums;
  padding:0 4.5px; border-radius:999px; background:var(--mt-accent-soft); color:var(--mt-accent);
}
.mt-count-pip.warn {
  background:color-mix(in srgb,var(--mt-danger) 15%,transparent); color:var(--mt-danger);
}
.mt-menu-popup {
  position:absolute; top:38px; min-width:208px; max-width:min(280px,calc(100vw - 16px));
  max-height:320px; overflow-y:auto; z-index:50; display:flex; flex-direction:column; gap:2px;
}
.mt-menu-group-label {
  font-size:10.5px; font-weight:600; color:var(--mt-tertiary); padding:4px 8px 2px;
}
.mt-viewer .mt-menu-item {
  width:100%; height:28px; padding:0 8px; justify-content:space-between;
  font-size:12px; font-weight:400; text-align:left; border-radius:6px;
}
.mt-viewer .mt-menu-item[aria-current=true] {color:var(--mt-accent); font-weight:500}
.mt-stage {
  position:relative; background:#0a0e14; flex:1; min-height:0; isolation:isolate;
}
.mt-stage[data-paper=true] {background:#f5f6f8}
.mt-panel {
  background:var(--mt-bg); border:0; box-shadow:var(--mt-elev); border-radius:11px;
}
.mt-viewer .mt-controls {
  display:inline-flex; align-items:center; justify-content:center;
  position:absolute; left:50%; transform:translateX(-50%); bottom:10px;
  width:max-content; max-width:calc(100% - 16px); padding:3px 5px; border-radius:10px; z-index:14;
}
.mt-controls button {height:24px; min-height:24px; min-width:24px; padding:0 6px; border-radius:6px}
.mt-controls output {text-align:center; min-width:40px}
.mt-zoom-menu {
  position:absolute; bottom:calc(100% + 6px); left:50%; transform:translateX(-50%);
  min-width:88px; display:flex; flex-direction:column; gap:2px; z-index:30;
}
.mt-scale-bar {
  position:absolute; left:12px; bottom:11px; z-index:10; pointer-events:none;
  display:flex; flex-direction:column; align-items:flex-start; gap:2px;
  color:rgba(203,213,225,0.78); font-size:10.5px;
}
.mt-stage[data-paper=true] .mt-scale-bar {color:rgba(30,41,59,0.72)}
.mt-scale-ruler {
  height:5px; border-left:1px solid currentColor; border-right:1px solid currentColor;
  border-bottom:1px solid currentColor; transition:width 180ms cubic-bezier(0.22,1,0.36,1);
}
.mt-viewer .mt-selection-pill {
  position:absolute; top:10px; left:10px; z-index:13; height:28px; min-height:28px;
  max-width:calc(100% - 20px); padding:0 10px; border-radius:999px; gap:7px;
}
.mt-cobalt-dot {width:7px; height:7px; border-radius:50%; background:#539cfa; flex-shrink:0}
.mt-entity-card {
  position:absolute; left:10px; bottom:42px; width:min(244px,calc(100% - 20px));
  padding:9px 11px; z-index:16; display:flex; flex-direction:column; gap:5px; font-size:12px;
}
.mt-entity-head {display:flex; align-items:center; justify-content:space-between; gap:6px}
.mt-viewer .mt-handle-chip {
  height:20px; min-height:20px; min-width:0; padding:0 5px; font-size:10.5px;
  border-radius:4px; background:var(--mt-slot);
}
.mt-viewer .mt-icon-close {height:22px; min-height:22px; min-width:22px; padding:0; color:var(--mt-tertiary); font-size:15px}
.mt-kv-row {display:flex; align-items:baseline; justify-content:space-between; gap:8px; font-size:11.5px}
.mt-kv-row>span:first-child {color:var(--mt-tertiary); flex-shrink:0}
.mt-entity-actions {display:flex; gap:5px; padding-top:3px}
.mt-entity-actions button {flex:1; height:24px; min-height:24px; font-size:11.5px}
.mt-diff-bar {
  position:absolute; top:8px; left:50%; transform:translateX(-50%); z-index:15;
  display:flex; align-items:center; justify-content:center; gap:4px; height:32px; min-height:32px;
  padding:0 5px; border-radius:9px; width:max-content; max-width:calc(100% - 12px);
  flex-wrap:nowrap; white-space:nowrap; overflow:hidden;
}
.mt-diff-bar[data-drawer-open=true] {
  left:10px; transform:none;
}
.mt-diff-bar[data-drawer-open=true][data-has-selection=true] {
  top:42px;
}
.mt-viewer .mt-diff-bar button {
  height:23px; min-height:23px; min-width:18px; padding:0 6px; font-size:11px; border-radius:5px;
}
.mt-viewer .mt-diff-bar [role=radiogroup] {
  padding:2px; gap:1px; border-radius:7px; border:0;
}
.mt-canvas {position:absolute;inset:0;overflow:hidden;touch-action:none;user-select:none;isolation:isolate}
.mt-canvas .mt-surface {
  position:absolute;left:0;top:0;max-width:none;max-height:none;display:block;
  pointer-events:none;transform-origin:0 0;will-change:transform;
}
.mt-gl-host {position:absolute;inset:0;z-index:3;pointer-events:none}
.mt-gl-host .mt-gl {position:absolute;inset:0;width:100%;height:100%;display:block}
.mt-viewer .mt-drawer {
  display:flex;flex-direction:column;gap:7px;position:absolute;top:48px;right:10px;
  width:min(304px,calc(100% - 20px));max-height:calc(100% - 92px);
  padding:8px 11px 11px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;z-index:18;
}
.mt-viewer .mt-drawer-head {justify-content:space-between}
.mt-drawer-head strong {font-weight:600;font-size:13px}
.mt-viewer .mt-drawer-head>button {font-size:17px;color:var(--mt-muted);margin-right:-4px;min-width:24px;height:24px;min-height:24px}
.mt-viewer .mt-grow {flex:1;min-width:0}
.mt-viewer .mt-segment {display:flex;align-items:center;padding:2px;background:var(--mt-slot);border-radius:8px;gap:2px}
.mt-viewer .mt-segment button {padding-inline:6px;font-size:11.5px;height:24px;min-height:24px;min-width:24px}
.mt-viewer .mt-segment button[aria-pressed=true] {background:var(--mt-bg);box-shadow:0 1px 3px rgba(0,0,0,0.16)}
.mt-viewer .mt-layer-list {overflow-y:auto;overscroll-behavior:contain;max-height:min(42vh,320px);min-height:0;display:flex;flex-direction:column;gap:2px}
.mt-viewer .mt-layer {padding:3px 4px;gap:4px;border-bottom:0.5px solid var(--mt-edge)}
.mt-viewer .mt-layer .mt-number {font-size:11px}
.mt-viewer .mt-layer[data-layer-state=hidden] .mt-truncate {opacity:.52;text-decoration:line-through}
.mt-viewer .mt-layer[data-layer-state=dimmed] .mt-truncate {color:var(--mt-muted)}
.mt-ledger-row {
  display:flex;flex-direction:column;gap:4px;padding:6px 7px;border-radius:7px;
  border:0.5px solid transparent;cursor:pointer;
}
@media (hover: hover) {
  .mt-ledger-row:hover {background:var(--mt-hover)}
}
.mt-ledger-row[data-active=true] {
  background:var(--mt-accent-soft);border-color:color-mix(in srgb,var(--mt-accent) 36%,transparent);
}
.mt-formula-box {
  font:11px var(--mt-mono);padding:5px 7px;border-radius:6px;background:var(--mt-slot);
  color:var(--mt-muted);display:flex;align-items:center;justify-content:space-between;gap:6px;
}
.mt-viewer .mt-hit {width:100%;text-align:left;padding:5px 7px;gap:8px;height:auto;min-height:30px}
.mt-viewer .mt-hit small {display:block}
.mt-viewer .mt-measure output {font-size:15px;color:var(--mt-accent);padding-block:2px}
.mt-viewer .mt-notebook {border-top:0.5px solid var(--mt-edge);padding-top:6px}
.mt-viewer .mt-result {padding:9px;background:var(--mt-slot);border-radius:8px;display:grid;gap:5px;grid-template-columns:minmax(0,1fr)}
.mt-viewer .mt-result .mt-secondary {direction:rtl;text-align:left;unicode-bidi:isolate}
.mt-viewer .mt-drawer .mt-line:not(.mt-layer) {flex-wrap:wrap}
.mt-viewer .mt-drawer .mt-line input {flex:1;min-width:60px}
.mt-viewer .mt-path {padding:8px 10px;flex-shrink:0;border-bottom:0.5px solid var(--mt-edge)}
.mt-viewer .mt-status {
  position:relative;z-index:5;padding:0 6px 0 10px;height:28px;min-height:28px;
  flex-shrink:0;font-size:11.5px;border-top:0.5px solid var(--mt-edge);background:var(--mt-base);
}
.mt-status .mt-number {font-size:11px}
.mt-viewer .mt-message {
  position:absolute;top:46px;left:50%;transform:translateX(-50%);width:max-content;
  padding:6px 12px;max-width:94%;font-size:11.5px;z-index:25;
}
.mt-viewer [role=alert] {color:var(--mt-danger)}
.mt-empty-stage {
  flex:1;min-height:320px;display:flex;flex-direction:column;align-items:center;
  justify-content:center;padding:18px 14px;gap:14px;position:relative;overflow-y:auto;
}
.mt-sonar-backdrop {position:absolute;pointer-events:none;opacity:0.13;max-width:92%;height:auto}
.mt-sonar-dropzone {
  width:min(430px,100%);padding:20px 16px;border-radius:13px;border:1px dashed var(--mt-edge-strong);
  background:radial-gradient(circle at 50% 34%,var(--mt-accent-soft),transparent 72%);
  display:flex;flex-direction:column;align-items:center;text-align:center;gap:7px;z-index:1;
}
.mt-sonar-dropzone[data-drag-active=true] {border-color:var(--mt-accent);transform:scale(1.01)}
.mt-empty-title {font-size:14.5px;font-weight:600}
.mt-quick-files {width:min(430px,100%);display:flex;flex-direction:column;gap:5px;z-index:1}
.mt-viewer .mt-quick-file-btn {
  width:100%;height:auto;min-height:34px;padding:7px 10px;border-radius:8px;
  border:0.5px solid var(--mt-edge);background:var(--dsw-alias-card-fill,transparent);
  justify-content:space-between;gap:8px;text-align:left;
}
.mt-quick-file-main {display:flex;align-items:center;gap:7px;min-width:0;flex:1}
.mt-viewer .mt-disclosure-btn {
  width:100%;height:26px;min-height:26px;padding:0 4px;justify-content:flex-start;
  color:var(--mt-tertiary);font-size:12px;
}
@keyframes mtSpinRing {to{transform:rotate(360deg)}}
.mt-spin-ring {
  width:11px;height:11px;border:1.5px solid currentColor;border-right-color:transparent;
  border-radius:50%;display:inline-block;animation:mtSpinRing 560ms linear infinite;
}
@keyframes mtDeepShimmer {0%{background-position:180% 0}100%{background-position:-60% 0}}
.mt-deep-shimmer {
  background:linear-gradient(100deg,var(--dsw-alias-label-deep-diving,#539cfa) 30%,var(--dsw-alias-label-deep-diving-shimmer,#dbeafe) 50%,var(--dsw-alias-label-deep-diving,#539cfa) 70%);
  background-size:220% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;
  animation:mtDeepShimmer 2.1s linear infinite;
}
@keyframes mtEchoRipple {0%{transform:scale(1);opacity:.92;stroke-width:2}100%{transform:scale(7.6);opacity:0;stroke-width:.4}}
@keyframes mtEchoRippleIn {0%{transform:scale(1);opacity:.85;stroke-width:1.6}100%{transform:scale(5.2);opacity:0;stroke-width:.4}}
.mt-echo-ring-outer {animation:mtEchoRipple 520ms cubic-bezier(0.16,1,0.3,1) forwards}
.mt-echo-ring-inner {animation:mtEchoRippleIn 440ms cubic-bezier(0.16,1,0.3,1) 45ms forwards}
@container (max-width: 559px) {
  .mt-wide {display:none}
}
@container (max-width: 440px) {
  .mt-bar {gap:2px;padding:0 4px}
  .mt-bar button {min-width:24px;padding:0 4px;gap:2px}
  .mt-divider {margin:0 1px}
  .mt-count-pip {padding:0 3.5px}
}
@container (max-width: 430px) {
  .mt-hide-xs {display:none!important}
}
@container (max-width: 520px) {
  .mt-drawer {width:min(286px,calc(100% - 16px));right:8px;top:44px;max-height:calc(100% - 82px)}
}
@media (prefers-reduced-motion: reduce) {
  .mt-echo-ring-outer,.mt-echo-ring-inner,.mt-deep-shimmer,.mt-spin-ring {animation:none}
  .mt-scale-ruler {transition:none}
}
@media (prefers-reduced-motion: no-preference) {
  .mt-viewer button {transition:color 120ms ease,background 120ms ease,transform 110ms ease}
}
`;
