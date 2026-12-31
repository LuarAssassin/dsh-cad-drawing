import type {
  OpenDrawingSessionInput,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { ViewerPanel } from "./use-viewer-tools.ts";
import {
  IconCheckOutlineRegular,
  IconCopyOutlineRegular,
  IconLinkOutlineRegular,
} from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";

const paths = {
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6",
  measure: "m3 15 12-12 6 6-12 12zM7 11l3 3m0-6 2 2m1-5 3 3",
  markup: "m4 16 12-12 4 4-12 12-5 1zM14 6l4 4M13 20h8",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  choose: "m6 9 6 6 6-6",
  file: "M3 7V5h7l2 2h9v4M3 7v12h16l3-9H6l-3 9",
  layers: "m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  light:
    "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
  dark: "M20 14a9 9 0 0 1-10-11A9 9 0 1 0 20 14Z",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

interface ToolbarProps {
  artifact: PreviewArtifact;
  t: LocaleBundle;
  busy: boolean;
  copied: boolean;
  panel: ViewerPanel | null;
  onPanel: (panel: ViewerPanel) => void;
  onChange?: (changes: Partial<OpenDrawingSessionInput>) => void;
  onCopy: () => void;
  onOpen?: () => void;
}

export function ViewerToolbar({
  artifact,
  t,
  busy,
  copied,
  panel,
  onPanel,
  onChange,
  onCopy,
  onOpen,
}: ToolbarProps) {
  const labels = t.sidebar;
  const { sheets, activeSheet, viewportBounds } = artifact;
  const georeferenced =
    viewportBounds &&
    viewportBounds.max_x > viewportBounds.min_x &&
    viewportBounds.max_y > viewportBounds.min_y;
  const copyLabel = copied ? labels.copied : labels.copyPath;
  const currentSheet = sheets?.find((item) => item.index === activeSheet);
  const sheetCaption = currentSheet
    ? `#${currentSheet.index}${currentSheet.title ? ` ${currentSheet.title}` : ""}`
    : `${labels.sheets} (${sheets?.length ?? 0})`;

  return (
    <div className="mt-line mt-bar">
      <button
        type="button"
        title={labels.openFile}
        aria-label={labels.openFile}
        aria-expanded={panel === "path"}
        onClick={() => onPanel("path")}
      >
        <Icon name="file" />
      </button>
      {onChange && (
        <>
          <span className="mt-divider" />
          {(["search", "layers", "measure", "markup", "export"] as const).map(
            (name) => (
              <button
                key={name}
                type="button"
                data-testid={`miaotu-btn-${name}`}
                title={labels[name]}
                aria-label={labels[name]}
                disabled={
                  busy ||
                  (name === "layers" && !artifact.layers?.length) ||
                  ((name === "measure" || name === "markup") && !georeferenced)
                }
                aria-expanded={panel === name}
                onClick={() => onPanel(name)}
              >
                <Icon name={name} />
                <span className="mt-wide">{labels[name]}</span>
              </button>
            ),
          )}
          {sheets && sheets.length > 1 && (
            <>
              <span className="mt-divider" />
              {sheets.length <= 3 ? (
                <div
                  className="mt-line mt-sheets"
                  role="group"
                  aria-label={labels.sheets}
                >
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={activeSheet == null}
                    onClick={() =>
                      onChange({ sheet: undefined, bbox: undefined })
                    }
                  >
                    {labels.allSheets}
                  </button>
                  {sheets.map(({ index, title }) => (
                    <button
                      type="button"
                      className="mt-number"
                      key={index}
                      disabled={busy}
                      aria-pressed={activeSheet === index}
                      title={title ?? `#${index}`}
                      onClick={() =>
                        onChange({ sheet: index, bbox: undefined })
                      }
                    >
                      #{index}
                    </button>
                  ))}
                </div>
              ) : (
                <label className="mt-sheet-picker" title={sheetCaption}>
                  <span className="mt-truncate mt-number">{sheetCaption}</span>
                  <Icon name="choose" />
                  <select
                    aria-label={labels.sheets}
                    data-testid="miaotu-sheet-select"
                    value={activeSheet ?? ""}
                    disabled={busy}
                    onChange={(event) =>
                      onChange({
                        sheet:
                          event.target.value === ""
                            ? undefined
                            : Number(event.target.value),
                        bbox: undefined,
                      })
                    }
                  >
                    <option value="">{labels.allSheets}</option>
                    {sheets.map(({ index, title }) => (
                      <option key={index} value={index}>
                        #{index} {title ?? ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          <span className="mt-divider" />
          <fieldset disabled={busy} aria-label={t.settings.renderThemeLabel}>
            {(["dark", "light"] as const).map((theme) => {
              const label =
                theme === "dark"
                  ? t.settings.renderThemeDark
                  : t.settings.renderThemeLight;
              return (
                <button
                  type="button"
                  key={theme}
                  aria-label={label}
                  title={label}
                  aria-pressed={(artifact.theme ?? "dark") === theme}
                  onClick={() => onChange({ theme })}
                >
                  <Icon name={theme} />
                  <span className="mt-wide">{label}</span>
                </button>
              );
            })}
          </fieldset>
        </>
      )}
      <span className="mt-divider" style={{ marginLeft: "auto" }} />
      <button
        type="button"
        data-testid="miaotu-sidebar-copy-btn"
        onClick={onCopy}
        title={copyLabel}
        aria-label={copyLabel}
      >
        {copied ? (
          <IconCheckOutlineRegular size={16} />
        ) : (
          <IconCopyOutlineRegular size={16} />
        )}
      </button>
      {onOpen && (
        <button
          type="button"
          data-testid="miaotu-sidebar-open-btn"
          onClick={onOpen}
          title={labels.openDesktop}
          aria-label={labels.openDesktop}
        >
          <IconLinkOutlineRegular size={16} />
          <span className="mt-wide">{labels.openDesktop}</span>
        </button>
      )}
    </div>
  );
}
