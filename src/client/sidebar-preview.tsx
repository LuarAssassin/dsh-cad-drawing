import type {
  MiaotuRpcApi,
  PreviewArtifact,
  PreviewDrawingInput,
  SearchMatch,
} from "../shared/types.ts";
import type { DetailRequest } from "../shared/viewport-camera.ts";
import type { ReconnectSubscribe } from "./use-viewer-sync.ts";
import type { ViewerPanel } from "./use-viewer-tools.ts";
import * as React from "react";
import { getLocaleBundle } from "./i18n.ts";
import { MiaotuInteractiveCanvas } from "./interactive-canvas.tsx";
import {
  emitActivePreviewArtifact,
  getActivePreviewArtifact,
  subscribeActivePreviewArtifact,
} from "./preview-bus.ts";
import {
  DrawingPathForm,
  PdfSummary,
  SidebarEmptyHeader,
  StatusBar,
} from "./sidebar-details.tsx";
import { copyTextToClipboard, sharedStyles } from "./styles.ts";
import { useVectorScene } from "./use-vector-scene.ts";
import {
  applyWebglStyleChanges,
  buildCanvasResetKey,
  buildDetailPreviewInput,
  buildPreviewUpdateInput,
  mergePreviewMetadata,
  restoreSessionViewer,
  useViewerSync,
} from "./use-viewer-sync.ts";
import { useViewerTools } from "./use-viewer-tools.ts";
import { ViewerPanels } from "./viewer-panels.tsx";
import { viewerStyles } from "./viewer-styles.ts";
import { ViewerToolbar } from "./viewer-toolbar.tsx";

export interface MiaotuSidebarPreviewProps {
  api?: MiaotuRpcApi | null;
  artifact?: PreviewArtifact | null;
  initialDrawingPath?: string;
  locale?: string;
  sessionId?: string;
  visible?: boolean;
  tabSignal?: AbortSignal;
  subscribeReconnect?: ReconnectSubscribe;
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function MiaotuSidebarPreview({
  api,
  artifact: explicit,
  initialDrawingPath,
  locale,
  sessionId,
  visible = true,
  tabSignal,
  subscribeReconnect,
}: MiaotuSidebarPreviewProps) {
  const t = getLocaleBundle(locale);
  const labels = t.sidebar;
  const [hydrating, setHydrating] = React.useState(() =>
    Boolean(
      !initialDrawingPath &&
        explicit === undefined &&
        !getActivePreviewArtifact(sessionId) &&
        api,
    ),
  );
  const [externalRevision, setExternalRevision] = React.useState(0);
  const [baseArtifact, setBaseArtifact] =
    React.useState<PreviewArtifact | null>(() =>
      initialDrawingPath
        ? null
        : explicit === undefined
          ? getActivePreviewArtifact(sessionId)
          : explicit,
    );
  const [refining, setRefining] = React.useState(false);
  const [liveBbox, setLiveBbox] = React.useState<
    [number, number, number, number] | null
  >(null);
  const requestKey = React.useId();
  const [path, setPath] = React.useState(initialDrawingPath ?? "");
  const [panel, setPanel] = React.useState<ViewerPanel | null>(null);
  const tools = useViewerTools(
    baseArtifact,
    api,
    panel,
    labels.general,
    externalRevision,
  );
  useViewerSync(
    api,
    sessionId,
    baseArtifact,
    liveBbox,
    { visible, hydrating, tabSignal, subscribeReconnect },
    tools.marks,
    tools.syncedMeasurements,
  );
  const { setFocus, pendingFocus } = tools;
  const published = React.useRef<PreviewArtifact | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState("");
  const revision = React.useRef(0);
  const staleRaster = React.useRef(false);
  const [renderer, setRenderer] = React.useState<"webgl2" | "raster">("raster");
  const vector = useVectorScene(
    api,
    baseArtifact?.kind === "render" ? baseArtifact.sourceDrawing : undefined,
    baseArtifact?.layout,
    Boolean(api && baseArtifact?.kind === "render"),
  );

  const render = React.useCallback(
    async (
      input: PreviewDrawingInput,
      base?: PreviewArtifact,
      focus?: SearchMatch,
    ) => {
      if (!api) return;
      const request = ++revision.current;
      if (!focus) setPanel(null);
      setBusy(true);
      setError("");
      setNote("");
      try {
        const next = await api.previewDrawing(input);
        if (
          request !== revision.current ||
          (focus && focus !== pendingFocus.current)
        )
          return;
        const combined = mergePreviewMetadata(next, base);
        setBaseArtifact(combined);
        staleRaster.current = false;
        if (combined.kind !== "render" || !combined.imageDataUrl)
          setRenderer("raster");
        if (focus) {
          setFocus((prev) => ({
            bounds: focus.bounds,
            token: (prev?.token ?? 0) + 1,
          }));
        }
        if (!initialDrawingPath && explicit === undefined) {
          published.current = combined;
          emitActivePreviewArtifact(combined, sessionId);
          published.current = null;
        }
      } catch (err) {
        if (request === revision.current) {
          setError(messageOf(err));
          if (!base) setPanel("path");
        }
      } finally {
        if (request === revision.current) setBusy(false);
      }
    },
    [api, initialDrawingPath, explicit, sessionId, setFocus, pendingFocus],
  );

  React.useEffect(() => {
    const request = ++revision.current;
    const accept = (next: PreviewArtifact | null) => {
      if (next && next === published.current) return;
      revision.current++;
      setHydrating(false);
      setBaseArtifact(next);
      setExternalRevision((n) => n + 1);
      setLiveBbox(null);
      staleRaster.current = false;
      setRefining(false);
      if (next?.kind !== "render" || !next.imageDataUrl) setRenderer("raster");
      setBusy(false);
      setError("");
      setPanel(null);
      setNote("");
    };
    let unsubscribe: (() => void) | undefined;
    if (initialDrawingPath) {
      setHydrating(false);
      setPath(initialDrawingPath);
      void render({ path: initialDrawingPath });
    } else if (explicit !== undefined) {
      accept(explicit);
    } else {
      unsubscribe = subscribeActivePreviewArtifact(accept, sessionId);
      if (!getActivePreviewArtifact(sessionId) && api) {
        setHydrating(true);
        void restoreSessionViewer(api, sessionId)
          .then(({ artifact: restored, reopenInput }) => {
            if (request !== revision.current) return;
            setHydrating(false);
            if (restored) accept(restored);
            else if (reopenInput) void render(reopenInput);
          })
          .catch((err) => {
            if (request === revision.current) {
              setHydrating(false);
              setError(messageOf(err));
            }
          });
      } else {
        setHydrating(false);
      }
    }
    return () => {
      revision.current++;
      unsubscribe?.();
    };
  }, [api, explicit, initialDrawingPath, render, sessionId]);

  React.useEffect(() => {
    if (!copied && !note) return;
    const timer = setTimeout(() => {
      setCopied(false);
      setNote("");
    }, 2500);
    return () => clearTimeout(timer);
  }, [copied, note]);

  function update(changes: Partial<PreviewDrawingInput>, focus?: SearchMatch) {
    if (!baseArtifact?.sourceDrawing) return;
    const styled =
      renderer === "webgl2" && !focus
        ? applyWebglStyleChanges(baseArtifact, changes)
        : null;
    if (styled) {
      revision.current++;
      staleRaster.current = true;
      setPanel(null);
      setBusy(false);
      setBaseArtifact(styled);
      if (!initialDrawingPath && explicit === undefined) {
        published.current = styled;
        emitActivePreviewArtifact(styled, sessionId);
        published.current = null;
      }
      return;
    }
    void render(
      buildPreviewUpdateInput(baseArtifact, requestKey, changes),
      baseArtifact,
      focus,
    );
  }

  const requestDetail = React.useCallback(
    async (detail: DetailRequest) => {
      if (!api || !baseArtifact?.sourceDrawing) throw new Error(labels.noRpc);
      return api.previewDrawing(
        buildDetailPreviewInput(baseArtifact, requestKey, detail),
      );
    },
    [api, baseArtifact, labels.noRpc, requestKey],
  );

  const canRender = Boolean(
    api && baseArtifact?.kind === "render" && baseArtifact.sourceDrawing,
  );
  const openPath = !baseArtifact || panel === "path";
  const message = busy ? labels.rendering : error || note;
  return (
    <div
      className="mt-viewer"
      style={sharedStyles.root}
      data-testid={
        baseArtifact ? "miaotu-sidebar-preview" : "miaotu-sidebar-empty"
      }
      aria-busy={busy}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setPanel(null);
          setError("");
        }
      }}
    >
      <style>{viewerStyles}</style>
      {baseArtifact ? (
        <ViewerToolbar
          artifact={baseArtifact}
          t={t}
          panel={panel}
          busy={busy}
          copied={copied}
          onPanel={(next) => {
            setError("");
            if (next === "path") setPath(baseArtifact.sourceDrawing ?? "");
            setPanel(panel === next ? null : next);
          }}
          onChange={canRender ? update : undefined}
          onCopy={() =>
            void copyTextToClipboard(baseArtifact.filePath).then((ok) =>
              ok ? setCopied(true) : setError(labels.copyFailed),
            )
          }
          onOpen={
            api && baseArtifact.sourceDrawing
              ? () => {
                  void api
                    .openInDesktop({
                      path: baseArtifact.sourceDrawing ?? baseArtifact.filePath,
                      sheet: baseArtifact.activeSheet ?? undefined,
                      layout: baseArtifact.layout,
                    })
                    .then((res) => setNote(res.message))
                    .catch((err) => setError(messageOf(err)));
                }
              : undefined
          }
        />
      ) : (
        <SidebarEmptyHeader hasApi={Boolean(api)} t={t} />
      )}
      {openPath && api && (
        <DrawingPathForm
          path={path}
          busy={busy}
          t={t}
          onChangePath={setPath}
          onSubmitPath={(trimmed) => void render({ path: trimmed })}
        />
      )}
      {baseArtifact &&
        (baseArtifact.kind === "pdf" ? (
          <PdfSummary artifact={baseArtifact} t={t} />
        ) : (
          <>
            {baseArtifact.imageDataUrl ? (
              <MiaotuInteractiveCanvas
                key={buildCanvasResetKey(baseArtifact)}
                artifact={baseArtifact}
                tools={canRender ? tools : undefined}
                t={t}
                onRequestDetail={canRender && !busy ? requestDetail : undefined}
                onRefining={setRefining}
                onViewportChange={setLiveBbox}
                vector={canRender ? vector.scene : null}
                onRendererChange={setRenderer}
                onVectorFailed={(reason) => {
                  vector.fail(reason);
                  if (!staleRaster.current) return;
                  staleRaster.current = false;
                  update({});
                }}
              />
            ) : (
              <p style={{ padding: 14 }}>{labels.imageMissing}</p>
            )}
            <StatusBar artifact={baseArtifact} t={t} refining={refining} />
          </>
        ))}
      {baseArtifact && api && canRender && (
        <ViewerPanels
          key={`${baseArtifact.sourceDrawing ?? ""}:${baseArtifact.layout ?? ""}`}
          api={api}
          artifact={baseArtifact}
          t={t}
          tools={tools}
          panel={panel}
          setPanel={setPanel}
          update={update}
        />
      )}
      {message && (
        <div
          role={error ? "alert" : "status"}
          className={baseArtifact && !openPath ? "mt-message mt-panel" : ""}
          style={openPath ? { padding: 10 } : undefined}
        >
          {message}
        </div>
      )}
    </div>
  );
}
