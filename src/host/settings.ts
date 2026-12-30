import type {
  DshPluginContext,
  DshSettingsScope,
  PdfColorMode,
  PluginSettingsState,
  RenderThemeMode,
} from "../shared/types.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  DEFAULT_PLUGIN_SETTINGS,
  LEGACY_PLUGIN_ID,
  PLUGIN_ID,
  readCtxService,
} from "../shared/types.ts";

function isPdfColorMode(value: unknown): value is PdfColorMode {
  return value === "paper" || value === "mono" || value === "color";
}

function isRenderThemeMode(value: unknown): value is RenderThemeMode {
  return value === "dark" || value === "light";
}

export function normalizePluginSettings(raw: unknown): PluginSettingsState {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_PLUGIN_SETTINGS, fontDirs: [] };
  }
  const obj = raw as Record<string, unknown>;
  const customBinaryPath =
    typeof obj.customBinaryPath === "string" ? obj.customBinaryPath.trim() : "";
  const releaseBaseUrl =
    typeof obj.releaseBaseUrl === "string" ? obj.releaseBaseUrl.trim() : "";
  const rawFontDirs = Array.isArray(obj.fontDirs) ? obj.fontDirs : [];
  const fontDirs: string[] = [];
  for (const item of rawFontDirs) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed.length > 0 && !fontDirs.includes(trimmed)) {
        fontDirs.push(trimmed);
      }
    }
  }
  const defaultPdfColor = isPdfColorMode(obj.defaultPdfColor)
    ? obj.defaultPdfColor
    : DEFAULT_PLUGIN_SETTINGS.defaultPdfColor;
  const defaultRenderTheme = isRenderThemeMode(obj.defaultRenderTheme)
    ? obj.defaultRenderTheme
    : DEFAULT_PLUGIN_SETTINGS.defaultRenderTheme;

  return {
    customBinaryPath,
    releaseBaseUrl,
    fontDirs,
    defaultPdfColor,
    defaultRenderTheme,
  };
}

export class PluginSettingsStore {
  private readonly filePath: string;
  private readonly legacyFilePath: string;
  private readonly scope: DshSettingsScope | null;
  private readonly ctx: DshPluginContext | undefined;
  private current: PluginSettingsState;

  constructor(
    dshHome: string,
    ctx?: DshPluginContext,
    initialConfig?: Partial<PluginSettingsState>,
  ) {
    this.ctx = ctx;
    this.filePath = path.join(dshHome, "plugins", PLUGIN_ID, "settings.json");
    this.legacyFilePath = path.join(
      dshHome,
      "plugins",
      LEGACY_PLUGIN_ID,
      "settings.json",
    );
    try {
      const settingsSvc = readCtxService(ctx, "settings");
      const registered = settingsSvc?.register?.(PLUGIN_ID, {
        defaults: DEFAULT_PLUGIN_SETTINGS,
      });
      this.scope =
        registered && typeof registered === "object" ? registered : null;
    } catch {
      this.scope = null;
    }
    this.current = normalizePluginSettings({
      ...DEFAULT_PLUGIN_SETTINGS,
      ...initialConfig,
    });
  }

  getFilePath(): string {
    return this.filePath;
  }

  get(): PluginSettingsState {
    return {
      ...this.current,
      fontDirs: [...this.current.fontDirs],
    };
  }

  async load(): Promise<PluginSettingsState> {
    const fromHost = await this.readFromHost();
    if (fromHost) {
      this.current = normalizePluginSettings({
        ...this.current,
        ...fromHost,
      });
      return this.get();
    }
    try {
      const sourcePath = fs.existsSync(this.filePath)
        ? this.filePath
        : fs.existsSync(this.legacyFilePath)
          ? this.legacyFilePath
          : null;
      if (sourcePath) {
        const text = fs.readFileSync(sourcePath, "utf8");
        const parsed: unknown = JSON.parse(text);
        this.current = normalizePluginSettings({
          ...this.current,
          ...(typeof parsed === "object" && parsed !== null ? parsed : {}),
        });
      }
    } catch {
      return this.get();
    }
    return this.get();
  }

  async update(
    patch: Partial<PluginSettingsState>,
  ): Promise<PluginSettingsState> {
    this.current = normalizePluginSettings({
      ...this.current,
      ...patch,
    });
    await this.persist(this.current);
    return this.get();
  }

  async addFontDir(dir: string): Promise<PluginSettingsState> {
    const trimmed = dir.trim();
    if (trimmed.length === 0) return this.get();
    if (this.current.fontDirs.includes(trimmed)) return this.get();
    return this.update({
      fontDirs: [...this.current.fontDirs, trimmed],
    });
  }

  async removeFontDir(dir: string): Promise<PluginSettingsState> {
    const trimmed = dir.trim();
    return this.update({
      fontDirs: this.current.fontDirs.filter((item) => item !== trimmed),
    });
  }

  private async readFromHost(): Promise<Record<string, unknown> | undefined> {
    try {
      if (typeof this.scope?.get === "function") {
        const value = await this.scope.get();
        if (value && typeof value === "object" && !Array.isArray(value)) {
          return value as Record<string, unknown>;
        }
      }
      const settingsSvc = readCtxService(this.ctx, "settings");
      if (typeof settingsSvc?.get === "function") {
        const value = await settingsSvc.get(PLUGIN_ID);
        if (value && typeof value === "object" && !Array.isArray(value)) {
          return value as Record<string, unknown>;
        }
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private async persist(state: PluginSettingsState): Promise<void> {
    let savedToHost = false;
    try {
      if (typeof this.scope?.replace === "function") {
        await this.scope.replace(state);
        savedToHost = true;
      } else {
        const settingsSvc = readCtxService(this.ctx, "settings");
        if (typeof settingsSvc?.replace === "function") {
          await settingsSvc.replace(PLUGIN_ID, state);
          savedToHost = true;
        } else if (typeof settingsSvc?.set === "function") {
          await settingsSvc.set(PLUGIN_ID, state);
          savedToHost = true;
        }
      }
    } catch {
      savedToHost = false;
    }

    if (!savedToHost) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tempPath = `${this.filePath}.tmp-${process.pid}`;
      fs.writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
      fs.renameSync(tempPath, this.filePath);
    }
  }
}
