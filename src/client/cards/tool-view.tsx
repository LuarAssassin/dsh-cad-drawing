import type {
  PreviewArtifact,
  ToolPresentationMeta,
} from "../../shared/types.ts";
import type { ToolCallBlockLike } from "../shell/client-types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import * as React from "react";
import { PreviewArtifactSchema } from "../../typert/contract.ts";
import { getLocaleBundle } from "../shell/i18n.ts";
import { EchoMark, sharedStyles } from "../shell/styles.ts";
import { DeepDiveShimmer, UiTag } from "../shell/ui-kit.tsx";
import { MiaotuResultCard } from "./result-card.tsx";

export interface MiaotuToolViewProps {
  toolName?: string;
  phase?: "preparing" | "start" | "result";
  block?: ToolCallBlockLike;
  meta?: unknown;
  locale?: string;
  sessionId?: string;
  onPreview?: (artifact: PreviewArtifact) => void;
  onOpenDesktop?: (meta: ToolPresentationMeta) => void;
}

const AUTO_FOCUS_FRESH_WINDOW_MS = 15_000;
const autoFocusedKeys = new Set<string>();

function rememberAutoFocusedKey(key: string): void {
  if (autoFocusedKeys.size >= 200) {
    const oldest = autoFocusedKeys.values().next().value;
    if (oldest !== undefined) autoFocusedKeys.delete(oldest);
  }
  autoFocusedKeys.add(key);
}

export function resetAutoFocusedToolViews(): void {
  autoFocusedKeys.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveRunningVerb(
  toolName: string | undefined,
  t: LocaleBundle,
): string {
  const key = (toolName ?? "").toLowerCase();
  if (
    key.includes("viewer") ||
    key.endsWith("_open") ||
    key.includes("desktop")
  ) {
    return t.card.verbViewer;
  }
  if (key.includes("inspect")) return t.card.verbInspect;
  if (
    key.includes("query") ||
    key.includes("layer") ||
    key.includes("sheet") ||
    key.includes("block") ||
    key.includes("search")
  ) {
    return t.card.verbQuery;
  }
  if (key.includes("audit") || key.includes("diff")) return t.card.verbAudit;
  if (key.includes("annotate")) return t.card.verbAnnotate;
  if (
    key.includes("export") ||
    key.includes("render") ||
    key.includes("batch")
  ) {
    return t.card.verbExport;
  }
  return t.card.verbDefault;
}

function parsePresentationMeta(raw: unknown): ToolPresentationMeta | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.tool !== "string" ||
    !(raw.tool.startsWith("cad_") || raw.tool.startsWith("miaotu_")) ||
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

  let previewArtifact = PreviewArtifactSchema.safeParse(
    raw.previewArtifact,
  ).data;
  if (!previewArtifact && isRecord(raw.previewArtifact)) {
    const legacy = { ...raw.previewArtifact };
    delete legacy.imageDataUrl;
    previewArtifact = PreviewArtifactSchema.safeParse(legacy).data;
  }

  return {
    tool: raw.tool,
    title: raw.title,
    kpiLine: raw.kpiLine,
    details,
    ...(typeof raw.elapsedMs === "number" ? { elapsedMs: raw.elapsedMs } : {}),
    ...(warning ? { warning } : {}),
    ...(previewArtifact ? { previewArtifact } : {}),
    ...(raw.autoFocusSidebar === true ? { autoFocusSidebar: true } : {}),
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
  sessionId,
  onPreview,
  onOpenDesktop,
}: MiaotuToolViewProps): React.ReactElement | null {
  const t = React.useMemo(() => getLocaleBundle(locale), [locale]);
  const effectivePhase = phase ?? block?.phase;
  const sawLivePendingRef = React.useRef(false);
  if (effectivePhase === "preparing" || effectivePhase === "start") {
    sawLivePendingRef.current = true;
  }
  const parsed = parsePresentationMeta(meta ?? block?.meta);
  React.useEffect(() => {
    const artifact = parsed?.previewArtifact;
    if (!parsed?.autoFocusSidebar || !artifact || !onPreview) return;
    const callToken = block?.callId ?? block?.id ?? artifact.updatedAt;
    const dedupKey = `${sessionId ?? ""}:${callToken}:${artifact.filePath}`;
    if (autoFocusedKeys.has(dedupKey)) return;
    const updatedMs = Date.parse(artifact.updatedAt);
    const isFresh =
      Number.isFinite(updatedMs) &&
      Math.abs(Date.now() - updatedMs) < AUTO_FOCUS_FRESH_WINDOW_MS;
    if (!sawLivePendingRef.current && !isFresh) return;
    rememberAutoFocusedKey(dedupKey);
    onPreview(artifact);
  }, [parsed, block?.callId, block?.id, sessionId, onPreview]);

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

  const label = toolName ?? "cad";

  if (effectivePhase === "preparing" || effectivePhase === "start") {
    const verb = resolveRunningVerb(toolName, t);
    return (
      <div
        data-testid={`miaotu-tool-running-${label}`}
        style={{
          ...sharedStyles.root,
          ...sharedStyles.tonalCard,
          padding: "6px 10px",
          borderRadius: "8px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "7px",
            minWidth: 0,
            color: "var(--dsw-alias-label-deep-diving, rgb(86, 134, 254))",
            fontSize: "12px",
          }}
        >
          <EchoMark size={14} tone="mono" />
          <DeepDiveShimmer active>{verb}</DeepDiveShimmer>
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
        ...sharedStyles.tonalCard,
        padding: "8px 11px",
        gap: "4px",
      }}
    >
      <div style={sharedStyles.rowInline}>
        <EchoMark size={14} tone="mono" />
        <span style={{ ...sharedStyles.monoValue, fontWeight: 600 }}>
          {label}
        </span>
        {block?.isError ? <UiTag tone="danger">Error</UiTag> : null}
      </div>
      {fallbackText ? (
        <div style={sharedStyles.muted}>{fallbackText}</div>
      ) : null}
    </div>
  );
}
