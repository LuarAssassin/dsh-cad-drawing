import type { MiaotuRpcApi, PreviewArtifact } from "../shared/types.ts";
import {
  Button,
  IconCheckOutlineRegular,
  IconCopyOutlineRegular,
  IconLinkOutlineRegular,
  Tag,
} from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import { getLocaleBundle } from "./i18n.ts";
import {
  getActivePreviewArtifact,
  subscribeActivePreviewArtifact,
} from "./preview-bus.ts";
import {
  COBALT_WASH,
  copyTextToClipboard,
  MiaotuMark,
  sharedStyles,
} from "./styles.ts";

export interface MiaotuSidebarPreviewProps {
  api?: MiaotuRpcApi | null;
  artifact?: PreviewArtifact | null;
  locale?: string;
}

function formatSize(bytes?: number): string {
  if (bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatBounds(
  bounds: PreviewArtifact["viewportBounds"],
): string | null {
  if (!bounds) return null;
  return `[${bounds.min_x.toFixed(1)}, ${bounds.min_y.toFixed(1)}] → [${bounds.max_x.toFixed(1)}, ${bounds.max_y.toFixed(1)}]`;
}

export function MiaotuSidebarPreview({
  api,
  artifact: explicitArtifact,
  locale,
}: MiaotuSidebarPreviewProps): React.ReactElement {
  const t = React.useMemo(() => getLocaleBundle(locale), [locale]);
  const [subscribedArtifact, setSubscribedArtifact] =
    React.useState<PreviewArtifact | null>(() => getActivePreviewArtifact());
  const artifact =
    explicitArtifact !== undefined ? explicitArtifact : subscribedArtifact;
  const [copiedPath, setCopiedPath] = React.useState(false);
  const [desktopNote, setDesktopNote] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (explicitArtifact !== undefined) {
      return;
    }
    const unsub = subscribeActivePreviewArtifact((next) =>
      setSubscribedArtifact(next),
    );
    if (api) {
      void api
        .getLastPreview()
        .then((remote) => {
          if (remote) setSubscribedArtifact((prev) => prev ?? remote);
        })
        .catch(() => {});
    }
    return unsub;
  }, [api, explicitArtifact]);

  const handleCopyPath = () => {
    if (!artifact) return;
    void copyTextToClipboard(artifact.filePath).then(() => {
      setCopiedPath(true);
      setTimeout(setCopiedPath, 1800, false);
    });
  };

  const handleOpenDesktop = () => {
    const drawingPath = artifact?.sourceDrawing ?? artifact?.filePath;
    if (!drawingPath || !api) return;
    void api
      .openInDesktop({ path: drawingPath })
      .then((res) => {
        setDesktopNote(res.message);
      })
      .catch((err) => {
        setDesktopNote(err instanceof Error ? err.message : String(err));
      });
  };

  if (!artifact) {
    return (
      <div
        data-testid="miaotu-sidebar-empty"
        style={{
          ...sharedStyles.root,
          padding: "20px 14px",
          gap: "8px",
        }}
      >
        <div style={sharedStyles.rowInline}>
          <MiaotuMark size={18} />
          <span style={{ fontWeight: 600 }}>{t.sidebar.emptyTitle}</span>
        </div>
        <p style={sharedStyles.muted}>{t.sidebar.emptyHint}</p>
      </div>
    );
  }

  const boundsLabel = formatBounds(artifact.viewportBounds);

  return (
    <div
      data-testid="miaotu-sidebar-preview"
      style={{
        ...sharedStyles.root,
        padding: "14px",
        gap: "12px",
      }}
    >
      <div style={sharedStyles.rowBetween}>
        <div style={sharedStyles.rowInline}>
          <MiaotuMark size={18} />
          <span style={{ fontWeight: 600 }}>{artifact.title}</span>
        </div>
        <Tag tone="info">{artifact.kind.toUpperCase()}</Tag>
      </div>

      {artifact.kind === "pdf" ? (
        <div
          style={{
            padding: "14px",
            borderRadius: "10px",
            background: COBALT_WASH,
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
          data-testid="miaotu-sidebar-pdf-card"
        >
          <div style={sharedStyles.rowBetween}>
            <span style={sharedStyles.muted}>{t.sidebar.pagesLabel}</span>
            <span style={sharedStyles.monoValue}>{artifact.pages ?? 1}</span>
          </div>
          <div style={sharedStyles.rowBetween}>
            <span style={sharedStyles.muted}>{t.sidebar.rasterLabel}</span>
            <span style={sharedStyles.monoValue}>
              {artifact.rasterImages ?? 0}
            </span>
          </div>
          <div style={sharedStyles.rowBetween}>
            <span style={sharedStyles.muted}>{t.sidebar.sizeLabel}</span>
            <span style={sharedStyles.monoValue}>
              {formatSize(artifact.bytes)}
            </span>
          </div>
        </div>
      ) : (
        <div
          style={{
            borderRadius: "10px",
            overflow: "hidden",
            border:
              "1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.28))",
            background: "#0B1120",
          }}
        >
          {artifact.imageDataUrl ? (
            <img
              src={artifact.imageDataUrl}
              alt={artifact.title}
              style={{
                display: "block",
                width: "100%",
                height: "auto",
                maxHeight: "320px",
                objectFit: "contain",
              }}
            />
          ) : (
            <div style={{ padding: "20px 14px", color: "#CBD5E1" }}>
              <div style={{ fontWeight: 600, marginBottom: "4px" }}>
                {artifact.title}
              </div>
              <div style={{ fontSize: "12px", opacity: 0.8 }}>
                {artifact.width && artifact.height
                  ? `${artifact.width}×${artifact.height} · ${formatSize(artifact.bytes)}`
                  : artifact.filePath}
              </div>
            </div>
          )}
        </div>
      )}

      {artifact.kind === "diff" &&
      (artifact.addedSegments !== undefined ||
        artifact.removedSegments !== undefined) ? (
        <div style={sharedStyles.rowBetween}>
          <span style={sharedStyles.muted}>{t.sidebar.hotspotsLabel}</span>
          <span style={sharedStyles.monoValue}>
            +{artifact.addedSegments ?? 0} / -{artifact.removedSegments ?? 0} ·{" "}
            {artifact.hotspotsCount ?? 0}
          </span>
        </div>
      ) : null}

      {boundsLabel ? (
        <div style={sharedStyles.rowBetween}>
          <span style={sharedStyles.muted}>{t.sidebar.viewportLabel}</span>
          <span style={sharedStyles.monoValue}>{boundsLabel}</span>
        </div>
      ) : null}

      <code style={sharedStyles.codePill} data-testid="miaotu-sidebar-path">
        {artifact.filePath}
      </code>

      <div style={sharedStyles.rowInline}>
        <Button
          variant="outline"
          size="sm"
          icon={
            copiedPath ? (
              <IconCheckOutlineRegular size={13} />
            ) : (
              <IconCopyOutlineRegular size={13} />
            )
          }
          onClick={handleCopyPath}
          data-testid="miaotu-sidebar-copy-btn"
        >
          {copiedPath ? t.sidebar.copied : t.sidebar.copyPath}
        </Button>
        {api && (artifact.sourceDrawing || artifact.filePath) ? (
          <Button
            variant="primary"
            size="sm"
            icon={<IconLinkOutlineRegular size={13} />}
            onClick={handleOpenDesktop}
            data-testid="miaotu-sidebar-open-btn"
          >
            {t.sidebar.openDesktop}
          </Button>
        ) : null}
      </div>

      {desktopNote ? (
        <div style={sharedStyles.muted} role="status">
          {desktopNote}
        </div>
      ) : null}
    </div>
  );
}
