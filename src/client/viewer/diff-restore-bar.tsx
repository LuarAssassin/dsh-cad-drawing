import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";
import {
  InlineConfirmButton,
  UiSegmentedControl,
  UiTooltip,
} from "../shell/ui-kit.tsx";

export type DiffViewMode = "current" | "original" | "overlay";

export interface DiffRestoreBarProps {
  visible: boolean;
  drawerOpen?: boolean;
  hasSelection?: boolean;
  mode: DiffViewMode;
  hasOriginalBackup: boolean;
  hotspotsCount: number;
  activeHotspotIndex: number;
  busy?: boolean;
  t: LocaleBundle;
  onModeChange: (next: DiffViewMode) => void;
  onStepHotspot: (delta: -1 | 1) => void;
  onRestoreOriginal: () => void;
}

export function DiffRestoreBar({
  visible,
  drawerOpen = false,
  hasSelection = false,
  mode,
  hasOriginalBackup,
  hotspotsCount,
  activeHotspotIndex,
  busy = false,
  t,
  onModeChange,
  onStepHotspot,
  onRestoreOriginal,
}: DiffRestoreBarProps): React.ReactElement | null {
  if (!visible) return null;
  const l = t.sidebar;

  return (
    <div
      className="mt-diff-bar mt-panel"
      data-testid="miaotu-diff-restore-bar"
      data-drawer-open={drawerOpen ? "true" : "false"}
      data-has-selection={hasSelection ? "true" : "false"}
      role="toolbar"
      aria-label={l.diffToggle}
    >
      <UiSegmentedControl<DiffViewMode>
        id="miaotu-diff-mode"
        label={l.diffToggle}
        value={mode}
        disabled={busy}
        onChange={onModeChange}
        options={[
          { value: "current", label: l.diffCurrent },
          {
            value: "original",
            label: l.diffOriginal,
            disabled: !hasOriginalBackup,
          },
          { value: "overlay", label: l.diffOverlay },
        ]}
      />

      {hotspotsCount > 0 ? (
        <div className="mt-line" style={{ gap: 1, flexShrink: 0 }}>
          <UiTooltip label={l.prev}>
            <button
              type="button"
              data-testid="miaotu-diff-hotspot-prev"
              aria-label={l.prev}
              onClick={() => onStepHotspot(-1)}
            >
              ‹
            </button>
          </UiTooltip>
          <UiTooltip label={l.hotspotsLabel}>
            <button
              type="button"
              className="mt-number"
              data-testid="miaotu-diff-hotspot-next"
              aria-label={`${l.hotspotsLabel} ${activeHotspotIndex + 1}/${hotspotsCount}`}
              onClick={() => onStepHotspot(1)}
            >
              {activeHotspotIndex + 1}/{hotspotsCount} ›
            </button>
          </UiTooltip>
        </div>
      ) : null}

      {hasOriginalBackup ? (
        <InlineConfirmButton
          dangerOutline
          idleLabel={l.restoreOriginal}
          confirmLabel={l.restoreConfirm}
          timeoutMs={2500}
          disabled={busy}
          testId="miaotu-restore-backup-btn"
          onConfirm={onRestoreOriginal}
        />
      ) : null}
    </div>
  );
}
