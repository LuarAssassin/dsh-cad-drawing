import type {
  MiaotuRpcApi,
  PdfColorMode,
  PdfRange,
  PreviewArtifact,
  ViewerExportResult,
  ViewerMarkup,
} from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { ViewerTools } from "./use-viewer-tools.ts";
import type { DrawerProps } from "./viewer-drawer.tsx";
import * as React from "react";
import { downloadExportedAsset } from "../shell/asset-url.ts";
import { copyTextToClipboard } from "../shell/styles.ts";
import { ActionMorphButton, DeepDiveShimmer } from "../shell/ui-kit.tsx";
import { Drawer, Segments } from "./viewer-drawer.tsx";

export function useViewerExport(api: MiaotuRpcApi, t: LocaleBundle) {
  const [result, setResult] = React.useState<ViewerExportResult>();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const l = t.sidebar;

  const triggerDownload = React.useCallback(
    (item: ViewerExportResult) => {
      const fallback = item.outPath.split(/[\\/]/).at(-1) ?? "export.bin";
      void downloadExportedAsset(api, item.asset, fallback).catch(() => {});
    },
    [api],
  );

  async function run(
    request: () => Promise<ViewerExportResult>,
  ): Promise<ViewerExportResult | undefined> {
    if (busy) return undefined;
    setError("");
    setBusy(true);
    setResult(undefined);
    setCopied(false);
    try {
      const file = await request();
      setResult(file);
      triggerDownload(file);
      return file;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  const status = (
    <>
      {busy && (
        <span role="status" style={{ fontSize: "11.5px" }}>
          <DeepDiveShimmer active>{l.exporting}</DeepDiveShimmer>
        </span>
      )}
      {error && <div role="alert">{error}</div>}
      {result && (
        <div className="mt-result" data-testid="miaotu-export-result">
          <div
            className="mt-number"
            data-pages={result.kind === "pdf" ? result.pages : undefined}
            data-rasters={
              result.kind === "pdf" ? result.rasterImages : undefined
            }
          >
            {result.kind === "pdf"
              ? `${result.pages} ${l.pages} · ${l.vectorPdf}`
              : `${result.format.toUpperCase()} · ${result.recordCount}`}{" "}
            · {(result.bytes / 1024).toFixed(1)} KB
          </div>
          <div
            className="mt-truncate mt-secondary"
            aria-label={l.saved}
            data-testid="miaotu-export-path"
            title={result.outPath}
          >
            <span dir="ltr">{result.outPath}</span>
          </div>
          <div className="mt-line">
            <button
              type="button"
              className="mt-outline-btn"
              onClick={async () => {
                if (await copyTextToClipboard(result.outPath)) setCopied(true);
                else setError(l.copyFailed);
              }}
            >
              {copied ? l.copied : l.copyPath}
            </button>
            <button
              className="mt-outline-btn"
              type="button"
              onClick={() => triggerDownload(result)}
            >
              {l.download}
            </button>
          </div>
        </div>
      )}
    </>
  );

  return { run, status, busy };
}

interface ExportPanelProps extends DrawerProps {
  path: string;
  sessionId?: string;
  api: MiaotuRpcApi;
  artifact: PreviewArtifact;
  marks: ViewerMarkup[];
  bbox: ViewerTools["bbox"];
}

export function PanelExport({
  path,
  sessionId,
  api,
  artifact,
  marks,
  bbox,
  t,
  onClose,
}: ExportPanelProps) {
  const l = t.sidebar;
  const { hiddenLayers, dimmedLayers, layout } = artifact;
  const [mode, setMode] = React.useState<PdfRange>(
    bbox.current ? "view" : "all",
  );
  const [color, setColor] = React.useState<PdfColorMode>("paper");
  const { run, status, busy } = useViewerExport(api, t);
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
        id="miaotu-export-range"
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
        id="miaotu-export-color"
        label={l.color}
        values={["paper", "mono", "color"]}
        current={color}
        labels={colors}
        onSelect={setColor}
      />
      {overrides.length > 0 ? (
        <div className="mt-number mt-secondary">{overrides.join(" · ")}</div>
      ) : null}
      <ActionMorphButton
        primary
        testId="miaotu-export-pdf-btn"
        idleLabel={l.exportPdf}
        doneLabel={l.saved}
        disabled={busy}
        onAction={() =>
          run(() =>
            api.exportFromViewer({
              kind: "pdf",
              path,
              ...(sessionId ? { sessionId } : {}),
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
      />
      {status}
    </Drawer>
  );
}
