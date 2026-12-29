import type {
  MiaotuRpcApi,
  PdfColorMode,
  PdfRange,
  PreviewArtifact,
  ViewerMarkup,
} from "../shared/types.ts";
import type { ViewerTools } from "./use-viewer-tools.ts";
import type { DrawerProps } from "./viewer-drawer.tsx";
import * as React from "react";
import { useExport } from "./export-result.tsx";
import { Drawer, Segments } from "./viewer-drawer.tsx";

interface Props extends DrawerProps {
  path: string;
  api: MiaotuRpcApi;
  artifact: PreviewArtifact;
  marks: ViewerMarkup[];
  bbox: ViewerTools["bbox"];
}
export function SidebarExport({
  path,
  api,
  artifact,
  marks,
  bbox,
  t,
  onClose,
}: Props) {
  const l = t.sidebar;
  const { hiddenLayers, dimmedLayers, layout } = artifact;
  const [mode, setMode] = React.useState<PdfRange>(
    bbox.current ? "view" : "all",
  );
  const [color, setColor] = React.useState<PdfColorMode>("paper");
  const { run, status, busy } = useExport(t);
  const colors = {
    paper: t.settings.pdfColorPaper,
    mono: t.settings.pdfColorMono,
    color: t.settings.pdfColorColor,
  };
  const overrides = [
    hiddenLayers?.length ? `${l.hideCount} ${hiddenLayers.length}` : "",
    dimmedLayers?.length ? `${l.dimCount} ${dimmedLayers.length}` : "",
    marks.length ? `${l.markup} ${marks.length}` : "",
  ].filter(Boolean);

  return (
    <Drawer name="export" title={l.export} t={t} onClose={onClose}>
      <span className="mt-secondary">{l.range}</span>
      <Segments
        label={l.range}
        values={["view", "sheets", "all"]}
        current={mode}
        labels={{ view: l.view, sheets: l.sheetsRange, all: l.all }}
        onSelect={setMode}
        disabled={
          !bbox.current
            ? "view"
            : artifact.sheets?.length === 0
              ? "sheets"
              : undefined
        }
      />
      <span className="mt-secondary">{l.color}</span>
      <Segments
        label={l.color}
        values={["paper", "mono", "color"]}
        current={color}
        labels={colors}
        onSelect={setColor}
      />
      {overrides.length > 0 ? (
        <div className="mt-number mt-secondary">{overrides.join(" · ")}</div>
      ) : null}
      <button
        type="button"
        className="mt-primary"
        data-testid="miaotu-export-pdf-btn"
        disabled={busy}
        onClick={() =>
          void run(() =>
            api.exportDrawingPdf({
              path,
              layout,
              mode,
              color,
              bbox: mode === "view" ? (bbox.current ?? undefined) : undefined,
              hideLayers: hiddenLayers,
              dimLayers: dimmedLayers,
              marks,
            }),
          )
        }
      >
        {l.exportPdf}
      </button>
      {status}
    </Drawer>
  );
}
