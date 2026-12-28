import type { StateDotState } from "@deepseek-ai/dsh-client-ui-primitives/client";
import type { BinaryStatus } from "../shared/types.ts";
import type { LocaleBundle } from "./i18n.ts";
import {
  Button,
  Input,
  StateDot,
  Tag,
} from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import { DEFAULT_CLI_VERSION } from "../shared/types.ts";
import { MiaotuMark, sharedStyles } from "./styles.ts";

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
  const showProgress =
    binary &&
    (binary.state === "downloading" ||
      binary.state === "verifying" ||
      binary.state === "checking");
  const progressPercent = binary?.percent ?? 0;

  return (
    <div style={{ ...sharedStyles.section, paddingTop: "4px" }}>
      <div style={sharedStyles.rowBetween}>
        <div style={sharedStyles.rowInline}>
          <MiaotuMark size={20} />
          <span style={{ fontWeight: 600, fontSize: "14px" }}>
            {t.settings.title}
          </span>
        </div>
        <Tag tone="info" className="miaotu-offline-tag">
          {t.settings.offlineBadge}
        </Tag>
      </div>

      <div style={sharedStyles.rowBetween}>
        <div style={sharedStyles.rowInline}>
          <StateDot
            state={binary ? mapBinaryStateToDot(binary.state) : "idle"}
            size={10}
          />
          <span style={{ fontWeight: 500 }}>
            {t.settings.engineStatusLabel}
          </span>
          <span style={sharedStyles.muted} data-testid="miaotu-binary-state">
            {binary
              ? getBinaryStateLabel(binary.state, t)
              : t.settings.statusIdle}
          </span>
        </div>
        <div style={sharedStyles.rowInline}>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={onRecheck}
            data-testid="miaotu-recheck-btn"
          >
            {t.settings.recheckButton}
          </Button>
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
            {binary.percent !== null ? `${binary.percent}%` : "..."} ·{" "}
            {binary.downloadedBytes.toLocaleString("en-US")} B
          </span>
        </div>
      ) : null}

      <div
        data-testid="miaotu-engine-metrics"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          gap: "8px",
          padding: "8px 10px",
          borderRadius: "8px",
          ...sharedStyles.modulePanel,
        }}
      >
        <div>
          <div style={sharedStyles.muted}>{t.settings.versionLabel}</div>
          <div style={sharedStyles.monoValue}>
            {binary?.version ?? DEFAULT_CLI_VERSION}
          </div>
        </div>
        <div>
          <div style={sharedStyles.muted}>{t.settings.sourceLabel}</div>
          <div style={sharedStyles.monoValue}>{binary?.source ?? "—"}</div>
        </div>
        <div>
          <div style={sharedStyles.muted}>{t.settings.sha256Label}</div>
          <div style={sharedStyles.monoValue}>
            {formatShortSha(binary?.sha256 ?? null)}
          </div>
        </div>
      </div>

      {binary?.binaryPath ? (
        <div style={sharedStyles.rowInline}>
          <span style={sharedStyles.muted}>{t.settings.pathLabel}:</span>
          <code style={sharedStyles.codePill}>{binary.binaryPath}</code>
        </div>
      ) : null}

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
      </div>

      {binary?.error || errorText ? (
        <div style={sharedStyles.warningBar} role="alert">
          <span>{errorText ?? binary?.error}</span>
        </div>
      ) : null}
    </div>
  );
}
