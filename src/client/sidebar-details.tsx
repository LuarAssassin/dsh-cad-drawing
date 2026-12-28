import type { PreviewArtifact } from "../shared/types.ts";
import type { LocaleBundle } from "./i18n.ts";
import * as React from "react";
import { MiaotuMark, sharedStyles } from "./styles.ts";

function formatSize(bytes?: number): string {
  if (bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
      }}
    >
      <strong>{artifact.title}</strong>
      {[
        [t.sidebar.pagesLabel, artifact.pages ?? 1],
        [t.sidebar.rasterLabel, artifact.rasterImages ?? 0],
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
}: {
  artifact: PreviewArtifact;
  t: LocaleBundle;
  refining: boolean;
}) {
  const sheet = artifact.sheets?.find(
    (item) => item.index === artifact.activeSheet,
  );
  const bounds = artifact.viewportBounds;
  const coordinates = bounds
    ? `${t.sidebar.viewportLabel} [${bounds.min_x.toFixed(1)}, ${bounds.min_y.toFixed(1)}] → [${bounds.max_x.toFixed(1)}, ${bounds.max_y.toFixed(1)}]`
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
  return (
    <div className="mt-line mt-status">
      <MiaotuMark size={16} />
      <span
        className="mt-truncate"
        style={{ flex: 1 }}
        title={artifact.filePath}
        data-testid="miaotu-sidebar-path"
      >
        {artifact.title}
        {sheet?.title ? ` · ${sheet.title}` : ""}
      </span>
      {diagnostics && (
        <span
          className="mt-truncate"
          title={diagnostics}
          style={{ color: "light-dark(#b45309,#fbbf24)", maxWidth: "45%" }}
        >
          ⚠ {diagnostics}
        </span>
      )}
      <span className="mt-readout">
        <span role="status" className="mt-sharpening">
          {refining ? t.sidebar.sharpening : ""}
        </span>
        <span
          className="mt-number mt-secondary"
          style={{ visibility: refining ? "hidden" : "visible" }}
          title={coordinates}
        >
          {artifact.kind === "diff" ? (
            `+${artifact.addedSegments ?? 0} / −${artifact.removedSegments ?? 0} · ${t.sidebar.hotspotsLabel} ${artifact.hotspotsCount ?? 0}`
          ) : (
            <>
              {artifact.entityCount !== undefined && (
                <span className="mt-details">
                  {artifact.entityCount.toLocaleString()} {t.sidebar.entities} ·{" "}
                </span>
              )}
              {artifact.width}×{artifact.height}
              {artifact.elapsedMs !== undefined && (
                <> · {Math.round(artifact.elapsedMs)} ms</>
              )}
            </>
          )}
        </span>
      </span>
    </div>
  );
}
