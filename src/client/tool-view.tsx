import type { PreviewArtifact, ToolPresentationMeta } from "../shared/types.ts";
import type { ToolCallBlockLike } from "./client-types.ts";
import { StateDot, Tag } from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import { getLocaleBundle } from "./i18n.ts";
import { MiaotuResultCard } from "./result-card.tsx";
import { MiaotuMark, sharedStyles } from "./styles.ts";

export interface MiaotuToolViewProps {
  toolName?: string;
  phase?: "preparing" | "start" | "result";
  block?: ToolCallBlockLike;
  meta?: unknown;
  locale?: string;
  onPreview?: (artifact: PreviewArtifact) => void;
  onOpenDesktop?: (meta: ToolPresentationMeta) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePresentationMeta(raw: unknown): ToolPresentationMeta | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.tool !== "string" ||
    !raw.tool.startsWith("miaotu_") ||
    typeof raw.title !== "string" ||
    typeof raw.kpiLine !== "string" ||
    !Array.isArray(raw.details)
  ) {
    return null;
  }
  const details = raw.details
    .filter(
      (item): item is { label: string; value: string } =>
        isRecord(item) &&
        typeof item.label === "string" &&
        typeof item.value === "string",
    )
    .map((item) => ({ label: item.label, value: item.value }));

  const warningRaw = isRecord(raw.warning) ? raw.warning : null;
  const warning =
    warningRaw &&
    Array.isArray(warningRaw.missingXrefs) &&
    typeof warningRaw.missingFontCount === "number" &&
    typeof warningRaw.truncated === "boolean"
      ? {
          missingXrefs: warningRaw.missingXrefs.filter(
            (item): item is string => typeof item === "string",
          ),
          missingFontCount: warningRaw.missingFontCount,
          truncated: warningRaw.truncated,
        }
      : undefined;

  const previewRaw = isRecord(raw.previewArtifact) ? raw.previewArtifact : null;
  const previewKind =
    previewRaw &&
    (previewRaw.kind === "render" ||
      previewRaw.kind === "diff" ||
      previewRaw.kind === "pdf")
      ? previewRaw.kind
      : null;
  const previewArtifact: PreviewArtifact | undefined =
    previewRaw &&
    previewKind !== null &&
    typeof previewRaw.title === "string" &&
    typeof previewRaw.filePath === "string" &&
    typeof previewRaw.updatedAt === "string"
      ? {
          kind: previewKind,
          title: previewRaw.title,
          filePath: previewRaw.filePath,
          updatedAt: previewRaw.updatedAt,
          ...(typeof previewRaw.sourceDrawing === "string"
            ? { sourceDrawing: previewRaw.sourceDrawing }
            : {}),
          ...(typeof previewRaw.imageDataUrl === "string"
            ? { imageDataUrl: previewRaw.imageDataUrl }
            : {}),
          ...(typeof previewRaw.width === "number"
            ? { width: previewRaw.width }
            : {}),
          ...(typeof previewRaw.height === "number"
            ? { height: previewRaw.height }
            : {}),
          ...(typeof previewRaw.bytes === "number"
            ? { bytes: previewRaw.bytes }
            : {}),
          ...(typeof previewRaw.pages === "number"
            ? { pages: previewRaw.pages }
            : {}),
          ...(typeof previewRaw.rasterImages === "number"
            ? { rasterImages: previewRaw.rasterImages }
            : {}),
          ...(typeof previewRaw.hotspotsCount === "number"
            ? { hotspotsCount: previewRaw.hotspotsCount }
            : {}),
          ...(typeof previewRaw.addedSegments === "number"
            ? { addedSegments: previewRaw.addedSegments }
            : {}),
          ...(typeof previewRaw.removedSegments === "number"
            ? { removedSegments: previewRaw.removedSegments }
            : {}),
          ...(typeof previewRaw.deepLinkUri === "string"
            ? { deepLinkUri: previewRaw.deepLinkUri }
            : {}),
        }
      : undefined;

  return {
    tool: raw.tool,
    title: raw.title,
    kpiLine: raw.kpiLine,
    offline: true,
    details,
    ...(typeof raw.elapsedMs === "number" ? { elapsedMs: raw.elapsedMs } : {}),
    ...(warning ? { warning } : {}),
    ...(previewArtifact ? { previewArtifact } : {}),
    ...(typeof raw.deepLinkUri === "string"
      ? { deepLinkUri: raw.deepLinkUri }
      : {}),
    ...(typeof raw.sourcePath === "string"
      ? { sourcePath: raw.sourcePath }
      : {}),
    ...(typeof raw.handle === "string" ? { handle: raw.handle } : {}),
    ...(typeof raw.sheet === "number" ? { sheet: raw.sheet } : {}),
    ...(typeof raw.layout === "string" ? { layout: raw.layout } : {}),
  };
}

function extractFallbackText(block: ToolCallBlockLike | undefined): string {
  if (!block) return "";
  if (block.error?.reason) return block.error.reason;
  if (block.error?.code) return block.error.code;
  const firstText = block.content?.find(
    (item) => item.type === "text" && typeof item.text === "string",
  );
  return firstText?.text ?? "";
}

export function MiaotuToolView({
  toolName,
  phase,
  block,
  meta,
  locale,
  onPreview,
  onOpenDesktop,
}: MiaotuToolViewProps): React.ReactElement | null {
  const t = React.useMemo(() => getLocaleBundle(locale), [locale]);
  const parsed = parsePresentationMeta(meta ?? block?.meta);
  if (parsed) {
    return (
      <MiaotuResultCard
        meta={parsed}
        locale={locale}
        onPreview={onPreview}
        onOpenDesktop={onOpenDesktop}
      />
    );
  }

  const effectivePhase = phase ?? block?.phase;
  const label = toolName ?? "miaotu";

  if (effectivePhase === "preparing" || effectivePhase === "start") {
    return (
      <div
        data-testid={`miaotu-tool-running-${label}`}
        style={{
          ...sharedStyles.root,
          padding: "8px 12px",
          borderRadius: "10px",
          border:
            "1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.28))",
        }}
      >
        <div style={sharedStyles.rowInline}>
          <MiaotuMark size={15} />
          <span style={{ ...sharedStyles.monoValue, fontWeight: 600 }}>
            {label}
          </span>
          <StateDot state="ongoing" />
          <Tag tone="info">{t.card.offlineTag}</Tag>
        </div>
      </div>
    );
  }

  const fallbackText = extractFallbackText(block);
  if (!block && !toolName) {
    return null;
  }

  return (
    <div
      data-testid={`miaotu-tool-fallback-${label}`}
      style={{
        ...sharedStyles.root,
        padding: "8px 12px",
        borderRadius: "10px",
        border:
          "1px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.28))",
      }}
    >
      <div style={sharedStyles.rowInline}>
        <MiaotuMark size={15} />
        <span style={{ ...sharedStyles.monoValue, fontWeight: 600 }}>
          {label}
        </span>
        {block?.isError ? (
          <Tag tone="danger">Error</Tag>
        ) : (
          <Tag tone="info">{t.card.offlineTag}</Tag>
        )}
      </div>
      {fallbackText ? (
        <div style={sharedStyles.muted}>{fallbackText}</div>
      ) : null}
    </div>
  );
}
