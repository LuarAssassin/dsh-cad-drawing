import type { MiaotuRpcApi, PreviewArtifact } from "../../shared/types.ts";
import type { ReconnectSubscribe } from "./use-viewer-sync.ts";
import * as React from "react";
import { MiaotuInteractiveCanvas } from "../canvas/interactive-canvas.tsx";
import { getLocaleBundle } from "../shell/i18n.ts";
import { isRemoteBrowserClient } from "../shell/remote-api.ts";
import { copyTextToClipboard, sharedStyles } from "../shell/styles.ts";
import {
  DrawingPathForm,
  PdfSummary,
  SidebarEmptyHeader,
  StatusBar,
} from "./panel-details.tsx";
import {
  messageOf,
  useDrawingSessionController,
} from "./use-drawing-session.ts";
import { buildCanvasResetKey } from "./use-viewer-sync.ts";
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
  hibernateDelayMs?: number;
  tabSignal?: AbortSignal;
  subscribeReconnect?: ReconnectSubscribe;
}

export function MiaotuSidebarPreview({
  api,
  artifact: explicit,
  initialDrawingPath,
  locale,
  sessionId,
  visible = true,
  hibernateDelayMs,
  tabSignal,
  subscribeReconnect,
}: MiaotuSidebarPreviewProps) {
  const t = getLocaleBundle(locale);
  const labels = t.sidebar;
  const ctrl = useDrawingSessionController({
    api,
    explicit,
    initialDrawingPath,
    t,
    sessionId,
    visible,
    hibernateDelayMs,
    tabSignal,
    subscribeReconnect,
  });

  const { baseArtifact, tools, activeVector, rasterUrl } = ctrl;
  const canRender = Boolean(
    api && baseArtifact?.kind === "render" && baseArtifact.sourceDrawing,
  );
  const hasSurface = Boolean(activeVector || rasterUrl);
  const openPath = !baseArtifact || ctrl.panel === "path";
  const message = ctrl.busy ? labels.rendering : ctrl.error || ctrl.note;

  return (
    <div
      className="mt-viewer"
      style={sharedStyles.root}
      data-testid={
        baseArtifact ? "miaotu-sidebar-preview" : "miaotu-sidebar-empty"
      }
      aria-busy={ctrl.busy}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          ctrl.setPanel(null);
          ctrl.setError("");
        }
      }}
    >
      <style>{viewerStyles}</style>
      {baseArtifact ? (
        <ViewerToolbar
          artifact={baseArtifact}
          t={t}
          panel={ctrl.panel}
          busy={ctrl.busy}
          copied={ctrl.copied}
          onPanel={(next) => {
            ctrl.setError("");
            if (next === "path") ctrl.setPath(baseArtifact.sourceDrawing ?? "");
            ctrl.setPanel(ctrl.panel === next ? null : next);
          }}
          onChange={canRender ? ctrl.update : undefined}
          onCopy={() =>
            void copyTextToClipboard(baseArtifact.filePath).then((ok) =>
              ok ? ctrl.setCopied(true) : ctrl.setError(labels.copyFailed),
            )
          }
          onOpen={
            api && baseArtifact.sourceDrawing
              ? () => {
                  void api
                    .openDesktopCompanion({
                      path: baseArtifact.sourceDrawing ?? baseArtifact.filePath,
                      sheet: baseArtifact.activeSheet ?? undefined,
                      layout: baseArtifact.layout,
                      isRemoteClient: isRemoteBrowserClient(),
                    })
                    .then((res) => ctrl.setNote(res.message))
                    .catch((err) => ctrl.setError(messageOf(err)));
                }
              : undefined
          }
        />
      ) : (
        <SidebarEmptyHeader hasApi={Boolean(api)} t={t} />
      )}
      {openPath && api && (
        <DrawingPathForm
          path={ctrl.path}
          busy={ctrl.busy}
          t={t}
          onChangePath={ctrl.setPath}
          onSubmitPath={(trimmed) => void ctrl.openSession({ path: trimmed })}
        />
      )}
      {baseArtifact &&
        (baseArtifact.kind === "pdf" ? (
          <PdfSummary artifact={baseArtifact} t={t} />
        ) : (
          <>
            {hasSurface ? (
              <MiaotuInteractiveCanvas
                key={buildCanvasResetKey(baseArtifact)}
                artifact={baseArtifact}
                rasterUrl={rasterUrl}
                tools={canRender ? tools : undefined}
                t={t}
                hibernated={ctrl.hibernated}
                onRequestDetail={
                  canRender && !ctrl.busy && !activeVector
                    ? ctrl.requestDetail
                    : undefined
                }
                onRefining={ctrl.setRefining}
                onViewportChange={ctrl.setLiveBbox}
                vector={canRender ? activeVector : null}
                onRendererChange={ctrl.setRenderer}
                onVectorFailed={ctrl.onVectorFailed}
              />
            ) : ctrl.busy ? (
              <div className="mt-stage" />
            ) : (
              <p style={{ padding: 14 }}>{labels.imageMissing}</p>
            )}
            <StatusBar
              artifact={baseArtifact}
              t={t}
              refining={ctrl.refining}
              selectedCount={tools.selectedHandles.length}
              onClearSelection={tools.clearSelection}
            />
          </>
        ))}
      {baseArtifact && api && canRender && (
        <ViewerPanels
          key={`${baseArtifact.sourceDrawing ?? ""}:${baseArtifact.layout ?? ""}`}
          api={api}
          sessionId={sessionId}
          artifact={baseArtifact}
          t={t}
          tools={tools}
          panel={ctrl.panel}
          setPanel={ctrl.setPanel}
          update={ctrl.update}
        />
      )}
      {message && (
        <div
          role={ctrl.error ? "alert" : "status"}
          className={baseArtifact && !openPath ? "mt-message mt-panel" : ""}
          style={openPath ? { padding: 10 } : undefined}
        >
          {message}
        </div>
      )}
    </div>
  );
}
