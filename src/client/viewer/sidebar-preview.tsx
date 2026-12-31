import type { MiaotuRpcApi, PreviewArtifact } from "../../shared/types.ts";
import type { ReconnectSubscribe } from "./use-viewer-sync.ts";
import * as React from "react";
import { MiaotuInteractiveCanvas } from "../canvas/interactive-canvas.tsx";
import { getLocaleBundle } from "../shell/i18n.ts";
import { isRemoteBrowserClient } from "../shell/remote-api.ts";
import { copyTextToClipboard, sharedStyles } from "../shell/styles.ts";
import { DiffRestoreBar } from "./diff-restore-bar.tsx";
import { SilentDepthsEmptyStage } from "./empty-stage.tsx";
import { DrawingPathForm, PdfSummary, StatusBar } from "./panel-details.tsx";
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

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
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

  const { baseArtifact, tools, activeVector, rasterUrl, effectiveLedger } =
    ctrl;
  const canRender = Boolean(
    api && baseArtifact?.kind === "render" && baseArtifact.sourceDrawing,
  );
  const hasSurface = Boolean(activeVector || rasterUrl);
  const openSwitchPath = Boolean(baseArtifact && ctrl.panel === "path" && api);
  const alertOrNote = ctrl.error || ctrl.note;

  const unverifiedTakeoffCount =
    effectiveLedger?.takeoffItems.filter((i) => !i.verifiedByHuman).length ?? 0;
  const openAuditCount =
    effectiveLedger?.auditIssues.filter((i) => i.status === "open").length ?? 0;
  const canDiff = Boolean(
    baseArtifact &&
      (baseArtifact.hasOriginalBackup ||
        baseArtifact.kind === "diff" ||
        ctrl.diffMode === "original"),
  );
  const hotspotsCount =
    ctrl.diffHotspots.length || (baseArtifact?.hotspotsCount ?? 0);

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
          if (tools.points.length > 0 && !tools.done) {
            event.stopPropagation();
            tools.clear();
            return;
          }
          if (
            tools.selectedEntities.length > 0 ||
            tools.inspectedEntity ||
            ctrl.activeTakeoffId ||
            ctrl.activeAuditId
          ) {
            event.stopPropagation();
            tools.clearSelection();
            ctrl.clearSpotlight();
            return;
          }
          if (ctrl.panel !== null || ctrl.error) {
            ctrl.setPanel(null);
            ctrl.setError("");
          }
          return;
        }
        if (!baseArtifact || !canRender) return;
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "f"
        ) {
          event.preventDefault();
          ctrl.setPanel("search");
          return;
        }
        if (
          isEditableTarget(event.target) ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey
        ) {
          return;
        }
        const k = event.key.toLowerCase();
        if (k === "l" && baseArtifact.layers?.length) {
          event.preventDefault();
          ctrl.setPanel(ctrl.panel === "layers" ? null : "layers");
        } else if (k === "m") {
          event.preventDefault();
          ctrl.setPanel(ctrl.panel === "measure" ? null : "measure");
        } else if (k === "a") {
          event.preventDefault();
          ctrl.setPanel(ctrl.panel === "markup" ? null : "markup");
        }
      }}
    >
      <style>{viewerStyles}</style>

      {baseArtifact ? (
        <>
          <ViewerToolbar
            artifact={baseArtifact}
            t={t}
            panel={ctrl.panel}
            busy={ctrl.busy}
            copied={ctrl.copied}
            unverifiedTakeoffCount={unverifiedTakeoffCount}
            openAuditCount={openAuditCount}
            canDiff={canDiff}
            diffOpen={ctrl.diffBarOpen}
            onToggleDiff={() => ctrl.setDiffBarOpen((prev) => !prev)}
            onPanel={(next) => {
              ctrl.setError("");
              if (next === "path")
                ctrl.setPath(baseArtifact.sourceDrawing ?? "");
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
                        path:
                          baseArtifact.sourceDrawing ?? baseArtifact.filePath,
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

          {openSwitchPath && (
            <DrawingPathForm
              path={ctrl.path}
              busy={ctrl.busy}
              t={t}
              onChangePath={ctrl.setPath}
              onSubmitPath={(trimmed) =>
                void ctrl.openSession({ path: trimmed })
              }
            />
          )}

          {baseArtifact.kind === "pdf" ? (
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
                  soloLayer={ctrl.soloLayer}
                  onSoloLayer={canRender ? ctrl.handleSoloLayer : undefined}
                  onHideLayer={
                    canRender ? ctrl.handleHideSingleLayer : undefined
                  }
                  topOverlay={
                    <DiffRestoreBar
                      visible={canDiff && ctrl.diffBarOpen}
                      drawerOpen={ctrl.panel !== null}
                      hasSelection={tools.selectedEntities.length > 0}
                      mode={ctrl.diffMode}
                      hasOriginalBackup={Boolean(
                        baseArtifact.hasOriginalBackup ||
                          ctrl.diffMode === "original",
                      )}
                      hotspotsCount={hotspotsCount}
                      activeHotspotIndex={ctrl.activeHotspotIndex}
                      busy={ctrl.diffBusy}
                      t={t}
                      onModeChange={ctrl.handleDiffModeChange}
                      onStepHotspot={ctrl.stepDiffHotspot}
                      onRestoreOriginal={ctrl.handleRestoreOriginalBackup}
                    />
                  }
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
                loadingShimmer={ctrl.showBusyShimmer}
              />
            </>
          )}

          {api && canRender && (
            <ViewerPanels
              key={`${baseArtifact.sourceDrawing ?? ""}:${baseArtifact.layout ?? ""}`}
              api={api}
              sessionId={sessionId}
              artifact={baseArtifact}
              ledger={effectiveLedger}
              soloLayer={ctrl.soloLayer}
              activeTakeoffId={ctrl.activeTakeoffId}
              activeAuditId={ctrl.activeAuditId}
              t={t}
              tools={tools}
              panel={ctrl.panel}
              setPanel={ctrl.setPanel}
              update={ctrl.update}
              onLiveLayers={ctrl.handleLiveLayerChanges}
              onSoloLayer={ctrl.handleSoloLayer}
              onSelectTakeoff={ctrl.selectTakeoffItem}
              onToggleVerifyTakeoff={ctrl.toggleVerifyTakeoffItem}
              onSelectAuditIssue={ctrl.selectAuditIssue}
              onRuleAuditIssue={ctrl.ruleAuditIssue}
              onFocusMark={ctrl.focusRedlineMark}
            />
          )}
        </>
      ) : (
        <SilentDepthsEmptyStage
          api={api}
          sessionId={sessionId}
          path={ctrl.path}
          busy={ctrl.busy}
          showBusyShimmer={ctrl.showBusyShimmer}
          t={t}
          onChangePath={ctrl.setPath}
          onOpenPath={(targetPath) =>
            void ctrl.openSession({ path: targetPath })
          }
        />
      )}

      {alertOrNote ? (
        <div
          role={ctrl.error ? "alert" : "status"}
          className="mt-message mt-panel"
        >
          {alertOrNote}
        </div>
      ) : null}
    </div>
  );
}
