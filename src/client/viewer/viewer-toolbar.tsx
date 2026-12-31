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
import {
  UiMenuItemButton,
  UiMenuSurface,
  UiTooltip,
} from "../shell/ui-kit.tsx";

const paths = {
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6",
  layers: "m12 3 9 4.5-9 4.5-9-4.5ZM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5",
  measure: "m3 15 12-12 6 6-12 12zM7 11l2.5 2.5m1-5.5 2 2m1.5-5 2.5 2.5",
  markup: "m4 16 11.5-11.5 4 4L8 20H4ZM13 20h7",
  export: "M12 3v12m-4.5-4.5L12 15l4.5-4.5M4 16v4h16v-4",
  diff: "M4 4h11v11H4zM9 19h9a1 1 0 0 0 1-1V9",
  chevron: "m4.5 6.5 3.5 3.5 3.5-3.5",
  file: "M3 7V5h7l2 2h9v4M3 7v12h16l3-9H6l-3 9",
};

function Icon({
  name,
  size = 15,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={name === "chevron" ? "0 0 16 16" : "0 0 24 24"}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function ContrastThemeIcon(): React.ReactElement {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
    >
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4v16" />
      <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" fillOpacity="0.28" />
    </svg>
  );
}

function MoreDotsIcon(): React.ReactElement {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}

export interface ToolbarProps {
  artifact: PreviewArtifact;
  t: LocaleBundle;
  busy: boolean;
  copied: boolean;
  panel: ViewerPanel | null;
  unverifiedTakeoffCount?: number;
  openAuditCount?: number;
  canDiff?: boolean;
  diffOpen?: boolean;
  onToggleDiff?: () => void;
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
  unverifiedTakeoffCount = 0,
  openAuditCount = 0,
  canDiff = false,
  diffOpen = false,
  onToggleDiff,
  onPanel,
  onChange,
  onCopy,
  onOpen,
}: ToolbarProps) {
  const labels = t.sidebar;
  const { sheets = [], activeSheet, viewportBounds } = artifact;
  const layouts = artifact.layouts?.length
    ? artifact.layouts
    : artifact.layout
      ? [artifact.layout]
      : [];
  const activeLayout = artifact.layout ?? layouts[0] ?? "Model";
  const hasSpaceNav = Boolean(
    onChange && (layouts.length > 1 || sheets.length > 1),
  );
  const georeferenced = Boolean(
    viewportBounds &&
      viewportBounds.max_x > viewportBounds.min_x &&
      viewportBounds.max_y > viewportBounds.min_y,
  );

  const [openMenu, setOpenMenu] = React.useState<"space" | "more" | null>(null);
  const barRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!openMenu) return;
    const onDown = (event: PointerEvent) => {
      if (!barRef.current?.contains(event.target as Node)) setOpenMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const currentSheet = sheets.find((item) => item.index === activeSheet);
  const sheetText =
    sheets.length > 1
      ? currentSheet
        ? `#${currentSheet.index}`
        : labels.allSheets
      : "";
  const fullSheetTip =
    sheets.length > 1
      ? currentSheet
        ? `#${currentSheet.index}${currentSheet.title ? ` ${currentSheet.title}` : ""}`
        : `${labels.allSheets} (${sheets.length})`
      : "";
  const spaceCaption =
    layouts.length > 1 && sheetText
      ? `${activeLayout} · ${sheetText}`
      : layouts.length > 1
        ? activeLayout
        : sheetText;
  const spaceTooltip = [labels.spaceNav, activeLayout, fullSheetTip]
    .filter(Boolean)
    .join(" · ");

  const isPaper = artifact.theme === "light";
  const nextTheme = isPaper ? "dark" : "light";
  const flipThemeLabel = isPaper
    ? t.settings.renderThemeDark
    : t.settings.renderThemeLight;
  const copyLabel = copied ? labels.copied : labels.copyPath;

  const coreTools: ReadonlyArray<{
    name: "search" | "layers" | "measure" | "markup";
    keys: readonly string[];
    pip?: number;
    warn?: boolean;
  }> = [
    { name: "search", keys: ["⌘", "F"] },
    { name: "layers", keys: ["L"] },
    { name: "measure", keys: ["M"], pip: unverifiedTakeoffCount },
    { name: "markup", keys: ["A"], pip: openAuditCount, warn: true },
  ];

  return (
    <div ref={barRef} className="mt-line mt-bar" data-testid="miaotu-toolbar">
      {hasSpaceNav && onChange ? (
        <>
          <UiTooltip label={spaceTooltip}>
            <button
              type="button"
              data-testid="miaotu-space-trigger"
              aria-label={labels.spaceNav}
              aria-expanded={openMenu === "space"}
              disabled={busy}
              onClick={() =>
                setOpenMenu((prev) => (prev === "space" ? null : "space"))
              }
              style={{
                maxWidth: "152px",
                minWidth: 0,
                flex: "0 1 auto",
                overflow: "hidden",
              }}
            >
              <span
                className="mt-truncate"
                style={{ display: "block", fontWeight: 600 }}
              >
                {spaceCaption}
              </span>
              <Icon name="chevron" size={12} />
            </button>
          </UiTooltip>
          <span className="mt-divider" />
        </>
      ) : null}

      {onChange
        ? coreTools.map(({ name, keys, pip, warn }) => {
            const isDisabled =
              busy ||
              (name === "layers" && !artifact.layers?.length) ||
              ((name === "measure" || name === "markup") && !georeferenced);
            return (
              <UiTooltip key={name} label={labels[name]} shortcutKeys={keys}>
                <button
                  type="button"
                  data-testid={`miaotu-btn-${name}`}
                  aria-label={labels[name]}
                  disabled={isDisabled}
                  aria-expanded={panel === name}
                  onClick={() => {
                    setOpenMenu(null);
                    onPanel(name);
                  }}
                >
                  <Icon name={name} />
                  <span className="mt-wide">{labels[name]}</span>
                  {pip && pip > 0 ? (
                    <span
                      className={`mt-count-pip${warn ? " warn" : ""}`}
                      data-testid={`miaotu-pip-${name}`}
                    >
                      {pip}
                    </span>
                  ) : null}
                </button>
              </UiTooltip>
            );
          })
        : null}

      <div
        className="mt-line"
        style={{ marginLeft: "auto", gap: "2px", flexShrink: 0 }}
      >
        {canDiff && onToggleDiff ? (
          <UiTooltip label={labels.diffToggle}>
            <button
              type="button"
              data-testid="miaotu-btn-diff"
              aria-label={labels.diffToggle}
              aria-pressed={diffOpen}
              onClick={() => {
                setOpenMenu(null);
                onToggleDiff();
              }}
            >
              <Icon name="diff" />
              <span className="mt-wide">{labels.diffToggle}</span>
            </button>
          </UiTooltip>
        ) : null}

        {onChange ? (
          <>
            <UiTooltip label={flipThemeLabel}>
              <button
                type="button"
                data-testid="miaotu-btn-theme"
                aria-label={flipThemeLabel}
                aria-pressed={isPaper}
                disabled={busy}
                onClick={() => onChange({ theme: nextTheme })}
              >
                <ContrastThemeIcon />
              </button>
            </UiTooltip>

            <UiTooltip label={labels.export}>
              <button
                type="button"
                className="mt-hide-xs"
                data-testid="miaotu-btn-export"
                aria-label={labels.export}
                aria-expanded={panel === "export"}
                disabled={busy}
                onClick={() => {
                  setOpenMenu(null);
                  onPanel("export");
                }}
              >
                <Icon name="export" />
              </button>
            </UiTooltip>
          </>
        ) : null}

        <UiTooltip label={labels.moreActions} align="end">
          <button
            type="button"
            data-testid="miaotu-btn-more"
            aria-label={labels.moreActions}
            aria-expanded={openMenu === "more"}
            onClick={() =>
              setOpenMenu((prev) => (prev === "more" ? null : "more"))
            }
          >
            <MoreDotsIcon />
          </button>
        </UiTooltip>
      </div>

      {openMenu === "space" && onChange ? (
        <UiMenuSurface
          role="menu"
          className="mt-menu-popup"
          style={{ left: "6px" }}
          data-testid="miaotu-space-menu"
        >
          {layouts.length > 1 ? (
            <>
              <div className="mt-menu-group-label">{labels.layoutsGroup}</div>
              {layouts.map((ly) => (
                <UiMenuItemButton
                  key={`ly-${ly}`}
                  current={ly === activeLayout}
                  onSelect={() => {
                    onChange({ layout: ly, sheet: undefined, bbox: undefined });
                    setOpenMenu(null);
                  }}
                >
                  <span className="mt-number">{ly}</span>
                </UiMenuItemButton>
              ))}
            </>
          ) : null}
          {sheets.length > 1 ? (
            <>
              <div
                className="mt-menu-group-label"
                style={
                  layouts.length > 1
                    ? {
                        borderTop: "0.5px solid var(--mt-edge)",
                        marginTop: "3px",
                        paddingTop: "6px",
                      }
                    : undefined
                }
              >
                {labels.sheetsGroup} ({sheets.length})
              </div>
              <UiMenuItemButton
                current={activeSheet == null}
                onSelect={() => {
                  onChange({ sheet: undefined, bbox: undefined });
                  setOpenMenu(null);
                }}
              >
                <span>{labels.allSheets}</span>
              </UiMenuItemButton>
              {sheets.map(({ index, title }) => (
                <UiMenuItemButton
                  key={`sh-${index}`}
                  current={activeSheet === index}
                  onSelect={() => {
                    onChange({ sheet: index, bbox: undefined });
                    setOpenMenu(null);
                  }}
                >
                  <span className="mt-number">
                    #{index}
                    {title ? ` ${title}` : ""}
                  </span>
                </UiMenuItemButton>
              ))}
            </>
          ) : null}
        </UiMenuSurface>
      ) : null}

      {openMenu === "more" ? (
        <UiMenuSurface
          role="menu"
          className="mt-menu-popup"
          style={{ right: "6px" }}
          data-testid="miaotu-more-menu"
        >
          <UiMenuItemButton
            icon={<Icon name="file" size={14} />}
            onSelect={() => {
              setOpenMenu(null);
              onPanel("path");
            }}
          >
            <span>{labels.openFile}</span>
          </UiMenuItemButton>

          {onChange ? (
            <UiMenuItemButton
              icon={<Icon name="export" size={14} />}
              onSelect={() => {
                setOpenMenu(null);
                onPanel("export");
              }}
            >
              <span data-testid="miaotu-more-export-btn">
                {labels.exportPdfMenu}
              </span>
            </UiMenuItemButton>
          ) : null}

          <UiMenuItemButton
            separatorBefore
            icon={
              copied ? (
                <IconCheckOutlineRegular size={14} />
              ) : (
                <IconCopyOutlineRegular size={14} />
              )
            }
            onSelect={() => {
              onCopy();
              setOpenMenu(null);
            }}
          >
            <span data-testid="miaotu-sidebar-copy-btn">{copyLabel}</span>
          </UiMenuItemButton>

          {onOpen ? (
            <UiMenuItemButton
              icon={<IconLinkOutlineRegular size={14} />}
              onSelect={() => {
                onOpen();
                setOpenMenu(null);
              }}
            >
              <span data-testid="miaotu-sidebar-open-btn">
                {labels.openDesktop}
              </span>
            </UiMenuItemButton>
          ) : null}

          {onChange &&
          ((artifact.hiddenLayers?.length ?? 0) > 0 ||
            (artifact.dimmedLayers?.length ?? 0) > 0) ? (
            <UiMenuItemButton
              separatorBefore
              onSelect={() => {
                onChange({ hideLayers: [], dimLayers: [] });
                setOpenMenu(null);
              }}
            >
              <span>{labels.resetLayers}</span>
            </UiMenuItemButton>
          ) : null}
        </UiMenuSurface>
      ) : null}
    </div>
  );
}
