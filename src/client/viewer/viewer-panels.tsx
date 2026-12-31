import type {
  MiaotuRpcApi,
  OpenDrawingSessionInput,
  PreviewArtifact,
  SearchMatch,
} from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { ViewerPanel, ViewerTools } from "./use-viewer-tools.ts";
import * as React from "react";
import { PanelExport } from "./panel-export.tsx";
import { PanelLayers } from "./panel-layers.tsx";
import { PanelMarkup } from "./panel-markup.tsx";
import { PanelMeasure } from "./panel-measure.tsx";
import { PanelSearch } from "./panel-search.tsx";

interface Props {
  api: MiaotuRpcApi;
  sessionId?: string;
  artifact: PreviewArtifact;
  panel: ViewerPanel | null;
  tools: ViewerTools;
  t: LocaleBundle;
  setPanel: (panel: ViewerPanel | null) => void;
  update: (
    changes: Partial<OpenDrawingSessionInput>,
    focus?: SearchMatch,
  ) => void;
}

export function ViewerPanels({
  artifact,
  sessionId,
  api,
  t,
  tools,
  panel,
  setPanel,
  update,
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
    } else
      tools.setFocus((prev) => ({
        bounds: hit.bounds,
        token: (prev?.token ?? 0) + 1,
      }));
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
          onApply={(hideLayers, dimLayers) => update({ hideLayers, dimLayers })}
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
        />
      );
    case "markup":
      return (
        <PanelMarkup
          {...common}
          tools={tools}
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
