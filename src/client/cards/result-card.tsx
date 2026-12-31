import type {
  PreviewArtifact,
  ToolPresentationMeta,
} from "../../shared/types.ts";
import { IconLinkOutlineRegular } from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import { getLocaleBundle } from "../shell/i18n.ts";
import { EchoMark, sharedStyles } from "../shell/styles.ts";
import { UiButton } from "../shell/ui-kit.tsx";

export interface MiaotuResultCardProps {
  meta: ToolPresentationMeta;
  locale?: string;
  onPreview?: (artifact: PreviewArtifact) => void;
  onOpenDesktop?: (meta: ToolPresentationMeta) => void;
}

export function MiaotuResultCard({
  meta,
  locale,
  onPreview,
  onOpenDesktop,
}: MiaotuResultCardProps): React.ReactElement {
  const t = React.useMemo(() => getLocaleBundle(locale), [locale]);
  const [expanded, setExpanded] = React.useState(false);

  const warningParts: string[] = [];
  if (meta.warning) {
    if (meta.warning.missingXrefs.length > 0) {
      warningParts.push(
        `${t.card.missingXrefs}: ${meta.warning.missingXrefs.join(", ")}`,
      );
    }
    if (meta.warning.missingFontCount > 0) {
      warningParts.push(
        `${t.card.missingFonts}: ${meta.warning.missingFontCount}`,
      );
    }
    if (meta.warning.truncated) {
      warningParts.push(t.card.truncated);
    }
  }

  const canPreview = Boolean(meta.previewArtifact && onPreview);
  const canOpenDesktop = Boolean(
    (meta.deepLinkUri || meta.sourcePath) && onOpenDesktop,
  );

  return (
    <div
      data-testid={`miaotu-result-card-${meta.tool}`}
      style={{
        ...sharedStyles.root,
        ...sharedStyles.tonalCard,
        padding: "9px 11px",
        gap: "7px",
        transition: "background 140ms ease",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          flexWrap: "nowrap",
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            minWidth: 0,
            flex: 1,
            color: "var(--dsw-alias-label-secondary, currentColor)",
          }}
        >
          <EchoMark size={15} tone="mono" />
          <span
            style={{
              fontWeight: 600,
              fontSize: "12.5px",
              color: "var(--dsw-alias-label-primary, currentColor)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
            }}
          >
            {meta.title}
          </span>
        </div>
        {meta.details.length > 0 ? (
          <UiButton
            variant="ghost"
            size="sm"
            onClick={() => setExpanded((prev) => !prev)}
            data-testid="miaotu-card-toggle-details"
            style={{ flexShrink: 0 }}
          >
            {expanded ? t.card.hideDetails : t.card.showDetails}
          </UiButton>
        ) : null}
      </div>

      <div
        style={{
          ...sharedStyles.monoValue,
          fontSize: "11.5px",
          color: "var(--dsw-alias-label-secondary, rgb(97, 102, 107))",
        }}
        data-testid="miaotu-card-kpi"
      >
        {meta.kpiLine}
      </div>

      {warningParts.length > 0 ? (
        <div
          style={sharedStyles.warningBar}
          role="status"
          data-testid="miaotu-card-warning"
        >
          <span>
            {t.card.warningPrefix}: {warningParts.join(" · ")}
          </span>
        </div>
      ) : null}

      {expanded && meta.details.length > 0 ? (
        <div
          data-testid="miaotu-card-details"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            paddingTop: "6px",
            borderTop:
              "0.5px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.2))",
          }}
        >
          {meta.details.map((row) => (
            <div
              key={`${row.label}-${row.value}`}
              style={sharedStyles.rowBetween}
            >
              <span style={sharedStyles.muted}>{row.label}</span>
              <span style={sharedStyles.monoValue}>{row.value}</span>
            </div>
          ))}
        </div>
      ) : null}

      {canPreview || canOpenDesktop ? (
        <div style={sharedStyles.rowInline} data-testid="miaotu-card-actions">
          {canPreview && meta.previewArtifact ? (
            <UiButton
              variant="outline"
              size="sm"
              onClick={() =>
                onPreview?.(meta.previewArtifact as PreviewArtifact)
              }
              data-testid="miaotu-card-preview-btn"
            >
              {t.card.previewAction}
            </UiButton>
          ) : null}
          {canOpenDesktop ? (
            <UiButton
              variant="ghost"
              size="sm"
              icon={<IconLinkOutlineRegular size={13} />}
              onClick={() => onOpenDesktop?.(meta)}
              data-testid="miaotu-card-open-btn"
            >
              {t.card.openDesktopAction}
            </UiButton>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
