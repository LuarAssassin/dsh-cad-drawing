import type {
  AuditIssueStatus,
  DrawingLedger,
  LedgerAuditIssue,
  LedgerTakeoffItem,
  MiaotuRpcApi,
  OpenDrawingSessionInput,
  PreviewArtifact,
  SearchMatch,
  ViewerMarkup,
} from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { LayerLiveChanges } from "./panel-layers.tsx";
import type { ViewerPanel, ViewerTools } from "./use-viewer-tools.ts";
import * as React from "react";
import { PanelExport } from "./panel-export.tsx";
import { PanelLayers } from "./panel-layers.tsx";
import { PanelMarkup } from "./panel-markup.tsx";
import { PanelMeasure } from "./panel-measure.tsx";
import { PanelSearch } from "./panel-search.tsx";
import { boundsCenter } from "./use-viewer-tools.ts";

interface Props {
  api: MiaotuRpcApi;
  sessionId?: string;
  artifact: PreviewArtifact;
  ledger?: DrawingLedger | null;
  soloLayer?: string | null;
  activeTakeoffId?: string | null;
  activeAuditId?: string | null;
  panel: ViewerPanel | null;
  tools: ViewerTools;
  t: LocaleBundle;
  setPanel: (panel: ViewerPanel | null) => void;
  update: (
    changes: Partial<OpenDrawingSessionInput>,
    focus?: SearchMatch,
  ) => void;
  onLiveLayers: (changes: LayerLiveChanges) => void;
  onSoloLayer: (layer: string | null) => void;
  onSelectTakeoff: (item: LedgerTakeoffItem | null) => void;
  onToggleVerifyTakeoff: (item: LedgerTakeoffItem) => void;
  onSelectAuditIssue: (issue: LedgerAuditIssue | null, index: number) => void;
  onRuleAuditIssue: (issue: LedgerAuditIssue, status: AuditIssueStatus) => void;
  onFocusMark: (mark: ViewerMarkup) => void;
}

export function ViewerPanels({
  artifact,
  ledger,
  soloLayer,
  activeTakeoffId,
  activeAuditId,
  sessionId,
  api,
  t,
  tools,
  panel,
  setPanel,
  update,
  onLiveLayers,
  onSoloLayer,
  onSelectTakeoff,
  onToggleVerifyTakeoff,
  onSelectAuditIssue,
  onRuleAuditIssue,
  onFocusMark,
}: Props) {
  const path = artifact.sourceDrawing;
  if (!path) return null;
  const common = { t, onClose: () => setPanel(null) };

  function jump(hit?: SearchMatch) {
    tools.pendingFocus.current = hit;
    if (!hit) {
      tools.setFocus(undefined);
      return;
    }
    const sheet = hit.sheetIndex ?? undefined;
    if (
      artifact.bbox ||
      ((artifact.activeSheet ?? null) !== hit.sheetIndex &&
        (artifact.activeSheet != null ||
          artifact.sheets?.some((item) => item.index === sheet)))
    ) {
      tools.setFocus(undefined);
      update({ sheet, bbox: undefined }, hit);
    } else {
      tools.setFocus((prev) => ({
        bounds: hit.bounds,
        token: (prev?.token ?? 0) + 1,
      }));
      tools.triggerPing(boundsCenter(hit.bounds));
    }
  }

  switch (panel) {
    case "search":
      return (
        <PanelSearch
          {...common}
          path={path}
          layout={artifact.layout}
          api={api}
          onFocus={jump}
        />
      );
    case "layers":
      return (
        <PanelLayers
          {...common}
          artifact={artifact}
          soloLayer={soloLayer}
          onLiveChange={onLiveLayers}
          onSoloLayer={onSoloLayer}
        />
      );
    case "measure":
      return (
        <PanelMeasure
          {...common}
          path={path}
          sessionId={sessionId}
          units={artifact.units}
          api={api}
          tools={tools}
          takeoffItems={ledger?.takeoffItems}
          activeTakeoffId={activeTakeoffId}
          onSelectTakeoff={onSelectTakeoff}
          onToggleVerifyTakeoff={onToggleVerifyTakeoff}
        />
      );
    case "markup":
      return (
        <PanelMarkup
          {...common}
          tools={tools}
          auditIssues={ledger?.auditIssues}
          ledgerAnnotations={ledger?.annotations}
          activeAuditId={activeAuditId}
          onSelectAuditIssue={onSelectAuditIssue}
          onRuleAuditIssue={onRuleAuditIssue}
          onFocusMark={onFocusMark}
          onReduceMarks={() => {
            if (artifact.marks?.length) update({ marks: undefined });
          }}
          onExport={() => setPanel("export")}
        />
      );
    case "export":
      return (
        <PanelExport
          {...common}
          path={path}
          sessionId={sessionId}
          api={api}
          marks={tools.marks}
          artifact={artifact}
          bbox={tools.bbox}
        />
      );
    default:
      return null;
  }
}
