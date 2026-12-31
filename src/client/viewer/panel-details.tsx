import type { PreviewArtifact } from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { InfoRow } from "../shell/info-popover.tsx";
import * as React from "react";
import { InfoPopover } from "../shell/info-popover.tsx";
import { MiaotuMark, sharedStyles } from "../shell/styles.ts";

function formatSize(bytes?: number): string {
  if (bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SidebarEmptyHeader({
  hasApi,
  t,
}: {
  hasApi: boolean;
  t: LocaleBundle;
}) {
  const labels = t.sidebar;
  return (
    <div style={{ padding: "20px 12px 0" }}>
      <div className="mt-line">
        <MiaotuMark />
        <strong>{labels.emptyTitle}</strong>
      </div>
      <p className="mt-secondary">{hasApi ? labels.emptyHint : labels.noRpc}</p>
    </div>
  );
}

export function DrawingPathForm({
  path,
  busy,
  t,
  onChangePath,
  onSubmitPath,
}: {
  path: string;
  busy: boolean;
  t: LocaleBundle;
  onChangePath: (next: string) => void;
  onSubmitPath: (trimmed: string) => void;
}) {
  const labels = t.sidebar;
  return (
    <form
      className="mt-line mt-path"
      onSubmit={(event) => {
        event.preventDefault();
        if (path.trim() && !busy) onSubmitPath(path.trim());
      }}
    >
      <input
        type="text"
        aria-label={labels.pathPlaceholder}
        placeholder={labels.pathPlaceholder}
        value={path}
        data-testid="miaotu-drawing-path"
        onChange={(e) => onChangePath(e.target.value)}
      />
      <button
        type="submit"
        className="mt-primary"
        disabled={busy || !path.trim()}
      >
        {labels.open}
      </button>
    </form>
  );
}

export function PdfSummary({
  artifact,
  t,
}: {
  artifact: PreviewArtifact;
  t: LocaleBundle;
}) {
  return (
    <div
      data-testid="miaotu-sidebar-pdf-card"
      style={{
        ...sharedStyles.modulePanel,
        margin: 12,
        padding: 14,
        borderRadius: 10,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <strong>{artifact.title}</strong>
      {[
        [t.sidebar.pagesLabel, artifact.pages ?? 1],
        [t.sidebar.sizeLabel, formatSize(artifact.bytes)],
      ].map(([name, value]) => (
        <div key={name} style={sharedStyles.rowBetween}>
          <span style={sharedStyles.muted}>{name}</span>
          <span style={sharedStyles.monoValue}>{value}</span>
        </div>
      ))}
      <code data-testid="miaotu-sidebar-path" style={sharedStyles.codePill}>
        {artifact.filePath}
      </code>
    </div>
  );
}

export function StatusBar({
  refining,
  artifact,
  t,
  selectedCount = 0,
  onClearSelection,
}: {
  artifact: PreviewArtifact;
  t: LocaleBundle;
  refining: boolean;
  selectedCount?: number;
  onClearSelection?: () => void;
}) {
  const sheet = artifact.sheets?.find(
    (item) => item.index === artifact.activeSheet,
  );
  const bounds = artifact.viewportBounds;
  const coordinates = bounds
    ? `[${bounds.min_x.toFixed(1)}, ${bounds.min_y.toFixed(1)}] → [${bounds.max_x.toFixed(1)}, ${bounds.max_y.toFixed(1)}]`
    : undefined;
  const warning = artifact.warning;
  const diagnostics = [
    warning?.missingXrefs.length &&
      `${t.card.missingXrefs} ${warning.missingXrefs.join(", ")}`,
    warning?.missingFontCount &&
      `${t.card.missingFonts} ${warning.missingFontCount}`,
    warning?.truncated && t.card.truncated,
  ]
    .filter(Boolean)
    .join(" · ");

  const infoRows: InfoRow[] = [
    {
      label: t.sidebar.filePathLabel,
      value: artifact.sourceDrawing ?? artifact.filePath,
      mono: true,
    },
    ...(artifact.units
      ? [{ label: t.sidebar.unitsLabel, value: artifact.units, mono: true }]
      : []),
    ...(artifact.entityCount !== undefined
      ? [
          {
            label: t.sidebar.entities,
            value: artifact.entityCount.toLocaleString(),
            mono: true,
          },
        ]
      : []),
    ...(artifact.layerCount !== undefined
      ? [
          {
            label: t.sidebar.layers,
            value: artifact.layerCount.toLocaleString(),
            mono: true,
          },
        ]
      : []),
    ...(artifact.sheets && artifact.sheets.length > 0
      ? [
          {
            label: t.sidebar.sheets,
            value: String(artifact.sheets.length),
            mono: true,
          },
        ]
      : []),
    ...(coordinates
      ? [{ label: t.sidebar.viewportLabel, value: coordinates, mono: true }]
      : []),
  ];

  return (
    <div className="mt-line mt-status">
      <MiaotuMark size={16} />
      <span
        className="mt-truncate"
        style={{ flex: 1 }}
        title={artifact.sourceDrawing ?? artifact.filePath}
        data-testid="miaotu-sidebar-path"
      >
        {artifact.title}
        {sheet?.title ? ` · ${sheet.title}` : ""}
      </span>
      {selectedCount > 0 && (
        <button
          type="button"
          className="mt-number"
          data-testid="miaotu-selected-pill"
          onClick={onClearSelection}
          style={{
            minHeight: 24,
            padding: "0 8px",
            fontSize: 11,
            color: "var(--mt-accent)",
            background: "var(--mt-hover)",
          }}
        >
          #{selectedCount} ×
        </button>
      )}
      {diagnostics && (
        <span
          className="mt-truncate"
          title={diagnostics}
          style={{ color: "light-dark(#b45309,#fbbf24)", maxWidth: "45%" }}
        >
          ⚠ {diagnostics}
        </span>
      )}
      {refining ? (
        <span role="status" className="mt-sharpening-inline">
          {t.sidebar.sharpening}
        </span>
      ) : artifact.kind === "diff" ? (
        <span className="mt-number mt-secondary" style={{ flexShrink: 0 }}>
          +{artifact.addedSegments ?? 0} / −{artifact.removedSegments ?? 0} ·{" "}
          {t.sidebar.hotspotsLabel} {artifact.hotspotsCount ?? 0}
        </span>
      ) : null}
      <InfoPopover
        label={t.sidebar.drawingInfo}
        rows={infoRows}
        placement="top"
        align="end"
        buttonTestId="miaotu-drawing-info-btn"
        panelTestId="miaotu-drawing-info-panel"
      />
    </div>
  );
}
