import type {
  MiaotuRpcApi,
  PreviewArtifact,
  PreviewDrawingInput,
  SearchMatch,
} from "../shared/types.ts";
import type { LocaleBundle } from "./i18n.ts";
import type { ViewerPanel, ViewerTools } from "./use-viewer-tools.ts";
import * as React from "react";
import { SidebarExport } from "./sidebar-export.tsx";
import { MiaotuSidebarLayers } from "./sidebar-layers.tsx";
import { SidebarMarkup } from "./sidebar-markup.tsx";
import { SidebarMeasure } from "./sidebar-measure.tsx";
import { SidebarSearch } from "./sidebar-search.tsx";

interface Props {
  api: MiaotuRpcApi;
  artifact: PreviewArtifact;
  panel: ViewerPanel | null;
  tools: ViewerTools;
  t: LocaleBundle;
  setPanel: (panel: ViewerPanel | null) => void;
  update: (changes: Partial<PreviewDrawingInput>, focus?: SearchMatch) => void;
}
export function ViewerPanels({
  artifact,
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
        <SidebarSearch
          {...common}
          path={path}
          layout={artifact.layout}
          api={api}
          onFocus={jump}
        />
      );
    case "layers":
      return (
        <MiaotuSidebarLayers
          {...common}
          artifact={artifact}
          onApply={(hideLayers, dimLayers) => update({ hideLayers, dimLayers })}
        />
      );
    case "measure":
      return (
        <SidebarMeasure
          {...common}
          path={path}
          units={artifact.units}
          api={api}
          tools={tools}
        />
      );
    case "markup":
      return (
        <SidebarMarkup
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
        <SidebarExport
          {...common}
          path={path}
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
