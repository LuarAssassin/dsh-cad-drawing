import type {
  MiaotuRpcApi,
  PreviewArtifact,
  PreviewDrawingInput,
} from "../shared/types.ts";
import * as React from "react";
import { getLocaleBundle } from "./i18n.ts";
import { MiaotuInteractiveCanvas } from "./interactive-canvas.tsx";
import {
  emitActivePreviewArtifact,
  getActivePreviewArtifact,
  subscribeActivePreviewArtifact,
} from "./preview-bus.ts";
import { PdfSummary, StatusBar } from "./sidebar-details.tsx";
import { MiaotuSidebarLayers } from "./sidebar-layers.tsx";
import { copyTextToClipboard, MiaotuMark, sharedStyles } from "./styles.ts";
import { viewerStyles } from "./viewer-styles.ts";
import { ViewerToolbar } from "./viewer-toolbar.tsx";

export interface MiaotuSidebarPreviewProps {
  api?: MiaotuRpcApi | null;
  artifact?: PreviewArtifact | null;
  initialDrawingPath?: string;
  locale?: string;
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function MiaotuSidebarPreview({
  api,
  artifact: explicit,
  initialDrawingPath,
  locale,
}: MiaotuSidebarPreviewProps) {
  const t = getLocaleBundle(locale);
  const labels = t.sidebar;
  const [artifact, setArtifact] = React.useState<PreviewArtifact | null>(() =>
    initialDrawingPath
      ? null
      : explicit === undefined
        ? getActivePreviewArtifact()
        : explicit,
  );
  const [path, setPath] = React.useState(initialDrawingPath ?? "");
  const [panel, setPanel] = React.useState<"path" | "layers" | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState("");
  const revision = React.useRef(0);

  const render = React.useCallback(
    async (input: PreviewDrawingInput, base?: PreviewArtifact) => {
      if (!api) return;
      const request = ++revision.current;
      setPanel(null);
      setBusy(true);
      setError("");
      setNote("");
      try {
        const next = await api.previewDrawing(input);
        if (request !== revision.current) return;
        const combined = base
          ? {
              ...next,
              layers: next.layers ?? base.layers,
              sheets: next.sheets ?? base.sheets,
              layerCount: next.layerCount ?? base.layerCount,
              units: next.units ?? base.units,
            }
          : next;
        setArtifact(combined);
        if (!initialDrawingPath && explicit === undefined)
          emitActivePreviewArtifact(combined);
      } catch (err) {
        if (request === revision.current) {
          setError(messageOf(err));
          if (!base) setPanel("path");
        }
      } finally {
        if (request === revision.current) setBusy(false);
      }
    },
    [api, initialDrawingPath, explicit],
  );

  React.useEffect(() => {
    const request = ++revision.current;
    const accept = (next: PreviewArtifact | null) => {
      revision.current++;
      setArtifact(next);
      setBusy(false);
      setError("");
      setPanel(null);
      setNote("");
    };
    let unsubscribe: (() => void) | undefined;
    if (initialDrawingPath) {
      setPath(initialDrawingPath);
      void render({ path: initialDrawingPath });
    } else if (explicit !== undefined) {
      accept(explicit);
    } else {
      unsubscribe = subscribeActivePreviewArtifact(accept);
      void api
        ?.getLastPreview()
        .then((next) => {
          if (next && request === revision.current) accept(next);
        })
        .catch((err) => {
          if (request === revision.current) setError(messageOf(err));
        });
    }
    return () => {
      revision.current++;
      unsubscribe?.();
    };
  }, [api, explicit, initialDrawingPath, render]);

  React.useEffect(() => {
    if (!copied && !note) return;
    const timer = setTimeout(() => {
      setCopied(false);
      setNote("");
    }, 2500);
    return () => clearTimeout(timer);
  }, [copied, note]);

  function update(changes: Partial<PreviewDrawingInput>) {
    if (!artifact?.sourceDrawing) return;
    const input: PreviewDrawingInput = {
      path: artifact.sourceDrawing,
      theme: artifact.theme,
      sheet: artifact.activeSheet ?? undefined,
      layout: artifact.layout,
      hideLayers: artifact.hiddenLayers,
      bbox: artifact.bbox,
      includeMetadata: !artifact.layers && !artifact.sheets,
      ...changes,
    };
    if (input.bbox) {
      const [x0, y0, x1, y1] = input.bbox;
      const ratio = (x1 - x0) / (y1 - y0);
      input.width = Math.max(256, Math.round(2560 * Math.min(ratio, 1)));
      input.height = Math.max(256, Math.round(2560 * Math.min(1 / ratio, 1)));
    }
    void render(input, artifact);
  }

  const canRender = Boolean(
    api && artifact?.kind === "render" && artifact.sourceDrawing,
  );
  const openPath = !artifact || panel === "path";
  const message = busy ? labels.rendering : error || note;
  return (
    <div
      className="mt-viewer"
      style={sharedStyles.root}
      data-testid={artifact ? "miaotu-sidebar-preview" : "miaotu-sidebar-empty"}
      aria-busy={busy}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setPanel(null);
          setError("");
        }
      }}
    >
      <style>{viewerStyles}</style>
      {artifact ? (
        <ViewerToolbar
          artifact={artifact}
          t={t}
          panel={panel}
          busy={busy}
          copied={copied}
          onPanel={(next) => {
            setError("");
            if (next === "path") setPath(artifact.sourceDrawing ?? "");
            setPanel(panel === next ? null : next);
          }}
          onChange={canRender ? update : undefined}
          onCopy={() =>
            void copyTextToClipboard(artifact.filePath).then((ok) =>
              ok ? setCopied(true) : setError(labels.copyFailed),
            )
          }
          onOpen={
            api && artifact.sourceDrawing
              ? () => {
                  void api
                    .openInDesktop({
                      path: artifact.sourceDrawing ?? artifact.filePath,
                      sheet: artifact.activeSheet ?? undefined,
                      layout: artifact.layout,
                    })
                    .then((res) => setNote(res.message))
                    .catch((err) => setError(messageOf(err)));
                }
              : undefined
          }
        />
      ) : (
        <div style={{ padding: "20px 12px 0" }}>
          <div className="mt-line">
            <MiaotuMark />
            <strong>{labels.emptyTitle}</strong>
          </div>
          <p className="mt-secondary">
            {api ? labels.emptyHint : labels.noRpc}
          </p>
        </div>
      )}
      {openPath && api && (
        <form
          className="mt-line mt-path"
          onSubmit={(event) => {
            event.preventDefault();
            if (path.trim() && !busy) void render({ path: path.trim() });
          }}
        >
          <input
            type="text"
            aria-label={labels.pathPlaceholder}
            placeholder={labels.pathPlaceholder}
            value={path}
            data-testid="miaotu-drawing-path"
            onChange={(event) => setPath(event.target.value)}
          />
          <button
            type="submit"
            className="mt-primary"
            disabled={busy || !path.trim()}
          >
            {labels.open}
          </button>
        </form>
      )}
      {artifact &&
        (artifact.kind === "pdf" ? (
          <PdfSummary artifact={artifact} t={t} />
        ) : (
          <>
            {artifact.imageDataUrl ? (
              <MiaotuInteractiveCanvas
                key={JSON.stringify([
                  artifact.sourceDrawing ?? artifact.filePath,
                  artifact.activeSheet,
                  artifact.bbox,
                  artifact.kind,
                ])}
                artifact={artifact}
                t={t}
                canResample={canRender && !busy}
                onResampleBbox={(bbox) => update({ bbox })}
              />
            ) : (
              <p style={{ padding: 14 }}>{labels.imageMissing}</p>
            )}
            <StatusBar artifact={artifact} t={t} />
          </>
        ))}
      {artifact && panel === "layers" && (
        <MiaotuSidebarLayers
          artifact={artifact}
          t={t}
          onClose={() => setPanel(null)}
          onApply={(hideLayers) => update({ hideLayers })}
        />
      )}
      {message && (
        <div
          role={error ? "alert" : "status"}
          className={artifact && !openPath ? "mt-message mt-panel" : ""}
          style={openPath ? { padding: 10 } : undefined}
        >
          {message}
        </div>
      )}
    </div>
  );
}
