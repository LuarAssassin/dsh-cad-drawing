import type {
  MiaotuRpcApi,
  PdfColorMode,
  PluginStateSnapshot,
  RenderThemeMode,
} from "../shared/types.ts";
import {
  Button,
  IconCheckOutlineRegular,
  IconCopyOutlineRegular,
  Input,
  SegmentedControl,
  StateDot,
  Tag,
} from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import { getLocaleBundle } from "./i18n.ts";
import { SettingsEngineSection } from "./settings-engine-section.tsx";
import { copyTextToClipboard, sharedStyles } from "./styles.ts";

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
      .getState()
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
    void runAction("add-font", () => api.addFontDir(trimmed));
  };

  const handleCopyInstall = () => {
    const text = snapshot?.desktopApp.installPrompt ?? "";
    if (!text) return;
    void copyTextToClipboard(text).then(() => {
      setCopiedInstall(true);
      setTimeout(setCopiedInstall, 1800, false);
    });
  };

  const settings = snapshot?.settings;
  const desktop = snapshot?.desktopApp;

  return (
    <div
      style={sharedStyles.root}
      data-testid="miaotu-settings-page"
      className="miaotu-settings"
    >
      <style>{`.miaotu-settings button,.miaotu-settings [role=tablist],.miaotu-settings input{min-height:36px}`}</style>
      <SettingsEngineSection
        t={t}
        binary={snapshot?.binary}
        customPath={customPath}
        onCustomPathChange={setCustomPath}
        onSaveCustomPath={() =>
          void runAction("save-path", () =>
            api.updateSettings({ customBinaryPath: customPath.trim() }),
          )
        }
        onRecheck={() => void runAction("check", () => api.checkBinary())}
        onDownload={() =>
          void runAction("download", () => api.downloadBinary())
        }
        busy={busyAction !== null}
        errorText={errorText}
      />

      <div style={{ ...sharedStyles.section, ...sharedStyles.sectionDivider }}>
        <h4 style={sharedStyles.sectionHeading}>{t.settings.fontsGroup}</h4>
        <p style={sharedStyles.muted}>{t.settings.fontsHint}</p>

        <div style={sharedStyles.rowInline}>
          <div style={sharedStyles.inputColumn}>
            <Input
              value={fontInput}
              onChange={(event) => setFontInput(event.target.value)}
              placeholder={t.settings.fontInputPlaceholder}
              aria-label={t.settings.fontInputPlaceholder}
              data-testid="miaotu-font-input"
              style={{ width: "100%", boxSizing: "border-box" }}
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={busyAction !== null || fontInput.trim().length === 0}
            onClick={handleAddFontDir}
            data-testid="miaotu-add-font-btn"
          >
            {t.settings.addFontButton}
          </Button>
        </div>

        {settings && settings.fontDirs.length > 0 ? (
          <div
            style={{ display: "flex", flexDirection: "column", gap: "6px" }}
            data-testid="miaotu-font-list"
          >
            {settings.fontDirs.map((dir) => (
              <div key={dir} style={sharedStyles.rowBetween}>
                <code style={sharedStyles.codePill}>{dir}</code>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction("remove-font", () => api.removeFontDir(dir))
                  }
                  data-testid={`miaotu-remove-font-${dir}`}
                >
                  {t.settings.removeFontButton}
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p style={sharedStyles.muted}>{t.settings.noFontDirs}</p>
        )}
      </div>

      <div style={{ ...sharedStyles.section, ...sharedStyles.sectionDivider }}>
        <h4 style={sharedStyles.sectionHeading}>{t.settings.deliveryGroup}</h4>

        <div style={sharedStyles.rowBetween}>
          <span>{t.settings.pdfColorLabel}</span>
          <SegmentedControl<PdfColorMode>
            id="miaotu-pdf-color"
            label={t.settings.pdfColorLabel}
            value={settings?.defaultPdfColor ?? "paper"}
            onChange={(next) =>
              void runAction("pdf-color", () =>
                api.updateSettings({ defaultPdfColor: next }),
              )
            }
            options={[
              { value: "paper", label: t.settings.pdfColorPaper },
              { value: "mono", label: t.settings.pdfColorMono },
              { value: "color", label: t.settings.pdfColorColor },
            ]}
          />
        </div>

        <div style={sharedStyles.rowBetween}>
          <span>{t.settings.renderThemeLabel}</span>
          <SegmentedControl<RenderThemeMode>
            id="miaotu-render-theme"
            label={t.settings.renderThemeLabel}
            value={settings?.defaultRenderTheme ?? "dark"}
            onChange={(next) =>
              void runAction("render-theme", () =>
                api.updateSettings({ defaultRenderTheme: next }),
              )
            }
            options={[
              { value: "dark", label: t.settings.renderThemeDark },
              { value: "light", label: t.settings.renderThemeLight },
            ]}
          />
        </div>

        <div style={sharedStyles.rowBetween}>
          <div style={sharedStyles.rowInline}>
            <StateDot state={desktop?.installed ? "done" : "idle"} size={10} />
            <span>{t.settings.desktopAppLabel}</span>
            <Tag tone={desktop?.installed ? "success" : "neutral"}>
              {desktop?.installed
                ? t.settings.desktopInstalled
                : t.settings.desktopMissing}
            </Tag>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={busyAction !== null}
            onClick={() =>
              void runAction("detect-desktop", () => api.detectDesktopApp())
            }
            data-testid="miaotu-detect-desktop-btn"
          >
            {t.settings.desktopDetectButton}
          </Button>
        </div>

        {desktop && !desktop.installed ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              padding: "8px 10px",
              borderRadius: "8px",
              background:
                "var(--dsw-alias-bg-module-platform, rgba(148, 163, 184, 0.12))",
            }}
            data-testid="miaotu-install-guide"
          >
            <div style={sharedStyles.rowBetween}>
              <span style={sharedStyles.muted}>
                {t.settings.installPromptHint}
              </span>
              <Button
                variant="outline"
                size="sm"
                icon={
                  copiedInstall ? (
                    <IconCheckOutlineRegular size={14} />
                  ) : (
                    <IconCopyOutlineRegular size={14} />
                  )
                }
                onClick={handleCopyInstall}
                data-testid="miaotu-copy-install-btn"
              >
                {copiedInstall
                  ? t.settings.copied
                  : t.settings.copyInstallButton}
              </Button>
            </div>
            <code style={sharedStyles.codePill}>{desktop.installUrl}</code>
          </div>
        ) : desktop?.appPath ? (
          <code style={sharedStyles.codePill}>{desktop.appPath}</code>
        ) : null}
      </div>
    </div>
  );
}
