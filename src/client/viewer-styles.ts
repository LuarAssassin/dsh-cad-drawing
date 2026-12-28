export const viewerStyles = `
.mt-viewer {
  --mt-bg:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-surface,Canvas));
  --mt-muted:var(--dsw-alias-label-secondary,#64748b);
  --mt-edge:var(--dsw-alias-border-l2,#94a3b84d);
  --mt-hover:var(--dsw-alias-bg-module-platform,#94a3b822);
  --mt-accent:var(--miaotu-cobalt,light-dark(#2563eb,#60a5fa));
  container-type:inline-size;
  position:relative;
  flex:1 1 auto;
  height:100%;
  min-height:230px;
  overflow:hidden;
}
.mt-viewer * {box-sizing:border-box}
.mt-viewer button, .mt-viewer input {
  font:inherit; color:inherit; margin:0; accent-color:#2563eb;
}
.mt-viewer button, .mt-viewer .mt-line {
  display:flex; align-items:center; gap:6px;
}
.mt-viewer button {
  background:none; border:0; padding:0 8px; min-width:36px; min-height:36px;
  justify-content:center; cursor:pointer; border-radius:8px; flex-shrink:0;
  white-space:nowrap; font-weight:500;
}
.mt-viewer :focus-visible {outline:2px solid var(--mt-accent);outline-offset:-2px}
.mt-viewer button:not(:disabled):hover, .mt-layer-list label:hover {background:var(--mt-hover)}
.mt-viewer button:disabled {opacity:.45; cursor:default}
.mt-viewer button[aria-pressed=true], .mt-viewer button[aria-expanded=true] {
  color:var(--mt-accent); background:color-mix(in srgb, var(--mt-accent) 13%, transparent);
}
.mt-viewer button.mt-primary {background:#2563eb;color:white;padding-inline:14px}
.mt-viewer button.mt-primary:not(:disabled):hover {background:#1d4ed8}
.mt-viewer input:not([type=checkbox]) {
  width:100%; min-width:0; background:var(--mt-hover); min-height:36px;
  padding:0 10px; border-radius:8px; border:1px solid var(--mt-edge);
}
.mt-viewer input::placeholder {color:var(--mt-muted)}
.mt-viewer .mt-bar {
  padding:6px 8px; gap:3px; flex-shrink:0; overflow-x:auto;
  border-bottom:1px solid var(--mt-edge); scrollbar-width:none;
}
.mt-bar fieldset {display:flex; padding:0; border:0; margin:0; flex-shrink:0; gap:2px}
.mt-viewer .mt-number {
  font:12px var(--ds-font-family-code,ui-monospace,monospace); font-variant-numeric:tabular-nums;
}
.mt-secondary {color:var(--mt-muted); font-size:12px}
.mt-truncate {min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.mt-divider {width:1px;height:18px;background:var(--mt-edge);flex-shrink:0;margin:0 4px}
.mt-viewer .mt-sheets {
  flex:1; min-width:42px; overflow-x:auto; scrollbar-width:none; gap:2px;
  scroll-snap-type:x proximity;
  mask-image:linear-gradient(to right,black calc(100% - 10px),transparent);
}
.mt-sheets button {scroll-snap-align:start}
.mt-viewer .mt-choose {
  position:relative; display:grid; place-items:center; flex:0 0 36px; height:36px; border-radius:8px;
}
.mt-choose select {
  position:absolute; inset:0; width:100%; opacity:0; cursor:pointer;
}
.mt-viewer .mt-choose:hover,.mt-viewer .mt-choose:focus-within {background:var(--mt-hover)}
.mt-viewer .mt-choose:focus-within {outline:2px solid var(--mt-accent)}
.mt-viewer .mt-apply {color:var(--mt-accent);border:1px solid var(--mt-edge)}

.mt-stage {
  position:relative; background:#0a0e14; flex:1; min-height:0; isolation:isolate;
}
.mt-stage[data-paper=true] {background:#f5f6f8}
.mt-panel {
  background:var(--mt-bg); border:1px solid var(--mt-edge);
  box-shadow:0 4px 20px #0002,0 1px 3px #0001; border-radius:14px;
}
.mt-viewer .mt-controls {
  display:flex;align-items:center; justify-content:center; flex-wrap:wrap;
  position:absolute; left:50%; transform:translateX(-50%); bottom:14px;
  width:max-content; max-width:calc(100% - 16px); padding:4px; border-radius:24px;
}
.mt-controls output {text-align:center; min-width:46px}
.mt-controls button {border-radius:20px}
.mt-controls .mt-primary {margin-left:3px}
.mt-controls button[aria-label] {font-size:19px;font-weight:400}
.mt-viewer .mt-layers {
  display:flex; flex-direction:column; gap:8px; position:absolute;
  top:58px; right:10px; width:min(244px,calc(100% - 20px)); max-height:min(max(52%,226px),calc(100% - 66px),404px);
  padding:6px 12px 12px;
}
.mt-layers .mt-layer-list {overflow-y:auto; overscroll-behavior:contain; min-height:0}
.mt-layer-list label {min-height:36px; cursor:pointer; padding:0 4px; border-radius:6px}
.mt-layer-list label:has(input:disabled) {opacity:.55;cursor:default}
.mt-layer-list input {width:15px;height:15px;cursor:inherit}
.mt-viewer .mt-path {padding:10px;flex-shrink:0}
.mt-viewer .mt-status {padding:0 12px; height:36px; flex-shrink:0; font-size:12px}
.mt-status .mt-number {font-size:11px}
.mt-viewer .mt-message {
  position:absolute;top:58px;left:50%;transform:translateX(-50%);width:max-content;
  padding:8px 14px;max-width:94%;font-size:12px;
}
.mt-viewer [role=alert] {color:light-dark(#b91c1c,#fca5a5)}
@container (max-width: 695px) {
  .mt-viewer .mt-wide {display:none}
  .mt-viewer .mt-bar {gap:1px;padding:4px}
  .mt-viewer .mt-divider {margin-inline:2px}
}
@container (max-width: 388px) {
  .mt-viewer .mt-details {display:none}
  .mt-viewer .mt-controls {border-radius:16px}
  .mt-viewer .mt-controls button.mt-primary {padding-inline:8px}
}
@media (prefers-reduced-motion: no-preference) {
  .mt-viewer button {transition:color 140ms,background 140ms}
}
`;
