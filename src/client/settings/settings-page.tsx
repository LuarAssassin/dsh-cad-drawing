import type {
  MiaotuRpcApi,
  PdfColorMode,
  PluginStateSnapshot,
  RenderThemeMode,
} from "../../shared/types.ts";
import {
  IconCheckOutlineRegular,
  IconCopyOutlineRegular,
} from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import { getLocaleBundle } from "../shell/i18n.ts";
import { InfoPopover } from "../shell/info-popover.tsx";
import {
  copyTextToClipboard,
  EchoMark,
  sharedStyles,
} from "../shell/styles.ts";
import {
  UiButton,
  UiInput,
  UiSegmentedControl,
  UiStateDot,
} from "../shell/ui-kit.tsx";
import { SettingsEngineSection } from "./settings-engine-section.tsx";

export interface MiaotuSettingsPageProps {
  api: MiaotuRpcApi;
  locale?: string;
  initialSnapshot?: PluginStateSnapshot;
}

export function MiaotuSettingsPage({
  api,
  locale,
  initialSnapshot,
}: MiaotuSettingsPageProps): React.ReactElement {
  const t = React.useMemo(() => getLocaleBundle(locale), [locale]);
  const [snapshot, setSnapshot] = React.useState<PluginStateSnapshot | null>(
    initialSnapshot ?? null,
  );
  const [customPath, setCustomPath] = React.useState<string>(
    initialSnapshot?.settings.customBinaryPath ?? "",
  );
  const [fontInput, setFontInput] = React.useState("");
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [copiedInstall, setCopiedInstall] = React.useState(false);
  const [errorText, setErrorText] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (initialSnapshot) return;
    let active = true;
    void api
      .getPluginState()
      .then((next) => {
        if (!active) return;
        setSnapshot(next);
        setCustomPath(next.settings.customBinaryPath);
      })
      .catch((err) => {
        if (active) {
          setErrorText(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      active = false;
    };
  }, [api, initialSnapshot]);

  React.useEffect(() => {
    if (!copiedInstall) return;
    const timer = setTimeout(setCopiedInstall, 1800, false);
    return () => clearTimeout(timer);
  }, [copiedInstall]);

  const runAction = async (
    actionKey: string,
    fn: () => Promise<PluginStateSnapshot>,
  ) => {
    setBusyAction(actionKey);
    setErrorText(null);
    try {
      const next = await fn();
      setSnapshot(next);
      setCustomPath(next.settings.customBinaryPath);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddFontDir = () => {
    const trimmed = fontInput.trim();
    if (!trimmed) return;
    setFontInput("");
    void runAction("add-font", () =>
      api.updatePluginSettings({ addFontDir: trimmed }),
    );
  };

  const handleCopyInstall = () => {
    const text = snapshot?.desktopApp.installPrompt ?? "";
    if (!text) return;
    void copyTextToClipboard(text).then((ok) => {
      if (ok) setCopiedInstall(true);
    });
  };

  const settings = snapshot?.settings;
  const desktop = snapshot?.desktopApp;
  const desktopRows = desktop
    ? desktop.installed && desktop.appPath
      ? [{ label: t.settings.pathLabel, value: desktop.appPath, mono: true }]
      : [
          {
            label: t.settings.installUrlLabel,
            value: desktop.installUrl,
            mono: true,
          },
        ]
    : [];

  return (
    <div
      style={sharedStyles.root}
      data-testid="miaotu-settings-page"
      className="miaotu-settings"
    >
      <style>{`.miaotu-settings button,.miaotu-settings [role=tablist],.miaotu-settings input{min-height:36px}`}</style>

      <div style={{ ...sharedStyles.section, paddingTop: "4px" }}>
        <div style={{ ...sharedStyles.rowInline, marginBottom: "4px" }}>
          <EchoMark size={20} tone="mono" />
          <span style={{ fontWeight: 600, fontSize: "14px" }}>
            {t.settings.title}
          </span>
        </div>

        <h4 style={sharedStyles.sectionHeading}>
          {t.settings.preferencesGroup}
        </h4>

        <div style={sharedStyles.rowBetween}>
          <span>{t.settings.renderThemeLabel}</span>
          <UiSegmentedControl<RenderThemeMode>
            id="miaotu-render-theme"
            label={t.settings.renderThemeLabel}
            value={settings?.defaultRenderTheme ?? "dark"}
            onChange={(next) =>
              void runAction("render-theme", () =>
                api.updatePluginSettings({ defaultRenderTheme: next }),
              )
            }
            options={[
              { value: "dark", label: t.settings.renderThemeDark },
              { value: "light", label: t.settings.renderThemeLight },
            ]}
          />
        </div>

        <div style={sharedStyles.rowBetween}>
          <span>{t.settings.pdfColorLabel}</span>
          <UiSegmentedControl<PdfColorMode>
            id="miaotu-pdf-color"
            label={t.settings.pdfColorLabel}
            value={settings?.defaultPdfColor ?? "paper"}
            onChange={(next) =>
              void runAction("pdf-color", () =>
                api.updatePluginSettings({ defaultPdfColor: next }),
              )
            }
            options={[
              { value: "paper", label: t.settings.pdfColorPaper },
              { value: "mono", label: t.settings.pdfColorMono },
              { value: "color", label: t.settings.pdfColorColor },
            ]}
          />
        </div>
      </div>

      <div style={{ ...sharedStyles.section, ...sharedStyles.sectionDivider }}>
        <h4 style={sharedStyles.sectionHeading}>{t.settings.fontsGroup}</h4>
        <p style={sharedStyles.muted}>{t.settings.fontsHint}</p>

        <div style={sharedStyles.rowInline}>
          <div style={sharedStyles.inputColumn}>
            <UiInput
              value={fontInput}
              onChange={(event) => setFontInput(event.target.value)}
              placeholder={t.settings.fontInputPlaceholder}
              aria-label={t.settings.fontInputPlaceholder}
              data-testid="miaotu-font-input"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <UiButton
            variant="outline"
            size="sm"
            disabled={busyAction !== null || fontInput.trim().length === 0}
            onClick={handleAddFontDir}
            data-testid="miaotu-add-font-btn"
          >
            {t.settings.addFontButton}
          </UiButton>
        </div>

        {settings && settings.fontDirs.length > 0 ? (
          <div
            style={{ display: "flex", flexDirection: "column", gap: "6px" }}
            data-testid="miaotu-font-list"
          >
            {settings.fontDirs.map((dir) => (
              <div key={dir} style={sharedStyles.rowBetween}>
                <code style={sharedStyles.codePill}>{dir}</code>
                <UiButton
                  variant="ghost"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction("remove-font", () =>
                      api.updatePluginSettings({ removeFontDir: dir }),
                    )
                  }
                  data-testid={`miaotu-remove-font-${dir}`}
                >
                  {t.settings.removeFontButton}
                </UiButton>
              </div>
            ))}
          </div>
        ) : (
          <p style={sharedStyles.muted}>{t.settings.noFontDirs}</p>
        )}
      </div>

      <div style={{ ...sharedStyles.section, ...sharedStyles.sectionDivider }}>
        <h4 style={sharedStyles.sectionHeading}>{t.settings.runtimeGroup}</h4>

        <SettingsEngineSection
          t={t}
          binary={snapshot?.binary}
          customPath={customPath}
          onCustomPathChange={setCustomPath}
          onSaveCustomPath={() =>
            void runAction("save-path", () =>
              api.updatePluginSettings({ customBinaryPath: customPath.trim() }),
            )
          }
          onRecheck={() =>
            void runAction("check", () => api.manageBinary({ action: "check" }))
          }
          onDownload={() =>
            void runAction("download", () =>
              api.manageBinary({ action: "download" }),
            )
          }
          busy={busyAction !== null || snapshot === null}
          errorText={errorText}
        />

        <div style={sharedStyles.rowBetween} data-testid="miaotu-desktop-row">
          <div style={{ ...sharedStyles.rowInline, gap: "6px" }}>
            <UiStateDot
              state={desktop?.installed ? "done" : "idle"}
              size={10}
            />
            <span>{t.settings.desktopAppLabel}</span>
            <span style={sharedStyles.muted}>
              {desktop?.installed
                ? t.settings.desktopInstalled
                : t.settings.desktopMissing}
            </span>
            {desktopRows.length > 0 ? (
              <InfoPopover
                label={t.settings.desktopInfoLabel}
                rows={desktopRows}
                placement="top"
                align="center"
                buttonTestId="miaotu-desktop-info-btn"
                panelTestId="miaotu-desktop-info-panel"
              />
            ) : null}
          </div>
          {desktop && !desktop.installed ? (
            <UiButton
              variant="outline"
              size="sm"
              icon={
                copiedInstall ? (
                  <IconCheckOutlineRegular size={14} />
                ) : (
                  <IconCopyOutlineRegular size={14} />
                )
              }
              title={desktop.installUrl}
              onClick={handleCopyInstall}
              data-testid="miaotu-copy-install-btn"
            >
              {copiedInstall ? t.settings.copied : t.settings.copyInstallButton}
            </UiButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}
