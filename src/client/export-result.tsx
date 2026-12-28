import type { ExportPdfResult, ExportTableResult } from "../shared/types.ts";
import type { LocaleBundle } from "./i18n.ts";
import * as React from "react";
import { copyTextToClipboard } from "./styles.ts";

type Result = ExportPdfResult | ExportTableResult;
function download(file: Result) {
  const data = "pages" in file ? file.pdfBase64 : file.fileBase64;
  if (!data) return;
  const type =
    "pages" in file
      ? "application/pdf"
      : file.format === "csv"
        ? "text/csv"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const content = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([content], { type }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = file.outPath.split(/[\\/]/).at(-1) ?? "";
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function useExport(t: LocaleBundle) {
  const [result, setResult] = React.useState<Result>();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const l = t.sidebar;
  async function run(request: () => Promise<Result>) {
    if (busy) return;
    setError("");
    setBusy(true);
    setResult(undefined);
    setCopied(false);
    try {
      const file = await request();
      setResult(file);
      download(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  const status = (
    <>
      {busy && <span role="status">{l.exporting}</span>}
      {error && <div role="alert">{error}</div>}
      {result && (
        <div className="mt-result" data-testid="miaotu-export-result">
          <div
            className="mt-number"
            data-pages={"pages" in result ? result.pages : undefined}
            data-rasters={"pages" in result ? result.rasterImages : undefined}
          >
            {"pages" in result
              ? `${result.pages} ${l.pages} · ${result.rasterImages} ${l.rasters}`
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
              onClick={async () => {
                if (await copyTextToClipboard(result.outPath)) setCopied(true);
                else setError(l.copyFailed);
              }}
            >
              {copied ? l.copied : l.copyPath}
            </button>
            {("pages" in result ? result.pdfBase64 : result.fileBase64) && (
              <button
                className="mt-apply"
                type="button"
                onClick={() => download(result)}
              >
                {l.download}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
  return { run, status, busy };
}
