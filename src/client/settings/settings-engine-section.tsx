import type { StateDotState } from "@deepseek-ai/dsh-client-ui-primitives/client";
import type { BinaryStatus } from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { InfoRow } from "../shell/info-popover.tsx";
import {
  Button,
  Input,
  StateDot,
} from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import { DEFAULT_CLI_VERSION } from "../../shared/types.ts";
import { InfoPopover } from "../shell/info-popover.tsx";
import { sharedStyles } from "../shell/styles.ts";

export interface EngineSectionProps {
  t: LocaleBundle;
  binary?: BinaryStatus;
  customPath: string;
  onCustomPathChange: (next: string) => void;
  onSaveCustomPath: () => void;
  onRecheck: () => void;
  onDownload: () => void;
  busy: boolean;
  errorText: string | null;
}

function mapBinaryStateToDot(state: BinaryStatus["state"]): StateDotState {
  switch (state) {
    case "ready":
      return "done";
    case "checking":
    case "downloading":
    case "verifying":
      return "ongoing";
    case "error":
      return "error";
    case "idle":
      return "idle";
  }
}

function getBinaryStateLabel(
  state: BinaryStatus["state"],
  t: LocaleBundle,
): string {
  switch (state) {
    case "ready":
      return t.settings.statusReady;
    case "checking":
      return t.settings.statusChecking;
    case "downloading":
      return t.settings.statusDownloading;
    case "verifying":
      return t.settings.statusVerifying;
    case "error":
      return t.settings.statusError;
    case "idle":
      return t.settings.statusIdle;
  }
}

function formatShortSha(sha: string | null): string {
  if (!sha) return "—";
  return sha.length > 16 ? `${sha.slice(0, 12)}…${sha.slice(-4)}` : sha;
}

export function SettingsEngineSection({
  t,
  binary,
  customPath,
  onCustomPathChange,
  onSaveCustomPath,
  onRecheck,
  onDownload,
  busy,
  errorText,
}: EngineSectionProps): React.ReactElement {
  const [showAdvanced, setShowAdvanced] = React.useState(
    () => customPath.trim().length > 0,
  );
  const showProgress =
    binary &&
    (binary.state === "downloading" ||
      binary.state === "verifying" ||
      binary.state === "checking");
  const progressPercent = binary?.percent ?? 0;

  const infoRows: InfoRow[] = [
    {
      label: t.settings.versionLabel,
      value: binary?.version ?? DEFAULT_CLI_VERSION,
      mono: true,
    },
    {
      label: t.settings.sourceLabel,
      value: binary?.source ?? "—",
      mono: true,
    },
    {
      label: t.settings.sha256Label,
      value: formatShortSha(binary?.sha256 ?? null),
      mono: true,
    },
    ...(binary?.binaryPath
      ? [{ label: t.settings.pathLabel, value: binary.binaryPath, mono: true }]
      : []),
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <div style={sharedStyles.rowBetween}>
        <div style={{ ...sharedStyles.rowInline, gap: "6px" }}>
          <StateDot
            state={binary ? mapBinaryStateToDot(binary.state) : "idle"}
            size={10}
          />
          <span>{t.settings.engineStatusLabel}</span>
          <span style={sharedStyles.muted} data-testid="miaotu-binary-state">
            {binary
              ? getBinaryStateLabel(binary.state, t)
              : t.settings.statusIdle}
          </span>
          <InfoPopover
            label={t.settings.engineInfoLabel}
            rows={infoRows}
            placement="top"
            align="center"
            buttonTestId="miaotu-engine-info-btn"
            panelTestId="miaotu-engine-metrics"
          />
        </div>
        <div style={sharedStyles.rowInline}>
          {binary?.state !== "ready" ? (
            <Button
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={onDownload}
              data-testid="miaotu-download-btn"
            >
              {t.settings.downloadButton}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((prev) => !prev)}
            data-testid="miaotu-engine-advanced-btn"
          >
            {t.settings.advancedButton}
          </Button>
        </div>
      </div>

      {showProgress ? (
        <div
          style={{ display: "flex", flexDirection: "column", gap: "4px" }}
          data-testid="miaotu-download-progress"
        >
          <div style={sharedStyles.progressTrack}>
            <div
              style={{
                ...sharedStyles.progressFill,
                width: `${Math.max(4, Math.min(100, progressPercent))}%`,
              }}
            />
          </div>
          <span style={sharedStyles.monoValue}>
            {binary.percent !== null ? `${binary.percent}%` : "…"} ·{" "}
            {binary.downloadedBytes.toLocaleString("en-US")} B
          </span>
        </div>
      ) : null}

      {showAdvanced ? (
        <div
          data-testid="miaotu-engine-advanced"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            padding: "10px",
            borderRadius: "8px",
            ...sharedStyles.modulePanel,
          }}
        >
          <div style={sharedStyles.rowInline}>
            <div style={sharedStyles.inputColumn}>
              <Input
                value={customPath}
                onChange={(event) => onCustomPathChange(event.target.value)}
                placeholder={t.settings.customPathPlaceholder}
                aria-label={t.settings.customPathPlaceholder}
                data-testid="miaotu-custom-path-input"
                style={{ width: "100%", boxSizing: "border-box" }}
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onSaveCustomPath}
              data-testid="miaotu-save-path-btn"
            >
              {t.settings.saveCustomPath}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={onRecheck}
              data-testid="miaotu-recheck-btn"
            >
              {t.settings.recheckButton}
            </Button>
          </div>
        </div>
      ) : null}

      {binary?.error || errorText ? (
        <div style={sharedStyles.warningBar} role="alert">
          <span>{errorText ?? binary?.error}</span>
        </div>
      ) : null}
    </div>
  );
}
