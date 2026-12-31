import type {
  DshPluginContext,
  DshSettingsScope,
  PdfColorMode,
  PluginSettingsPatch,
  PluginSettingsState,
  RenderThemeMode,
} from "../../shared/types.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  CURRENT_SETTINGS_SCHEMA_VERSION,
  DEFAULT_PLUGIN_SETTINGS,
  LEGACY_PLUGIN_ID,
  PLUGIN_ID,
  readCtxService,
} from "../../shared/types.ts";

function isPdfColorMode(value: unknown): value is PdfColorMode {
  return value === "paper" || value === "mono" || value === "color";
}

function isRenderThemeMode(value: unknown): value is RenderThemeMode {
  return value === "dark" || value === "light";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function migratePluginSettings(raw: unknown): {
  state: PluginSettingsState;
  migrated: boolean;
} {
  if (!isPlainRecord(raw)) {
    return {
      state: { ...DEFAULT_PLUGIN_SETTINGS, fontDirs: [] },
      migrated: true,
    };
  }
  const version =
    typeof raw.schemaVersion === "number" && Number.isInteger(raw.schemaVersion)
      ? raw.schemaVersion
      : 0;
  const legacyBinary =
    typeof raw.customBinaryPath === "string"
      ? raw.customBinaryPath
      : typeof raw.binaryPath === "string"
        ? raw.binaryPath
        : "";
  const releaseBaseUrl =
    typeof raw.releaseBaseUrl === "string"
      ? raw.releaseBaseUrl.trim()
      : typeof raw.mirrorUrl === "string"
        ? raw.mirrorUrl.trim()
        : "";
  const rawFontDirs = Array.isArray(raw.fontDirs)
    ? raw.fontDirs
    : Array.isArray(raw.fontDirectories)
      ? raw.fontDirectories
      : [];
  const fontDirs: string[] = [];
  for (const item of rawFontDirs) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed.length > 0 && !fontDirs.includes(trimmed)) {
        fontDirs.push(trimmed);
      }
    }
  }
  const defaultPdfColor = isPdfColorMode(raw.defaultPdfColor)
    ? raw.defaultPdfColor
    : DEFAULT_PLUGIN_SETTINGS.defaultPdfColor;
  const defaultRenderTheme = isRenderThemeMode(raw.defaultRenderTheme)
    ? raw.defaultRenderTheme
    : DEFAULT_PLUGIN_SETTINGS.defaultRenderTheme;

  return {
    state: {
      schemaVersion: CURRENT_SETTINGS_SCHEMA_VERSION,
      customBinaryPath: legacyBinary.trim(),
      releaseBaseUrl,
      fontDirs,
      defaultPdfColor,
      defaultRenderTheme,
    },
    migrated: version < CURRENT_SETTINGS_SCHEMA_VERSION,
  };
}

export function normalizePluginSettings(raw: unknown): PluginSettingsState {
  return migratePluginSettings(raw).state;
}

export function hasNonDefaultSettings(raw: Record<string, unknown>): boolean {
  const keys = Object.keys(raw);
  if (keys.length === 0) return false;
  const normalized = normalizePluginSettings(raw);
  return (
    normalized.customBinaryPath.length > 0 ||
    normalized.releaseBaseUrl.length > 0 ||
    normalized.fontDirs.length > 0 ||
    normalized.defaultPdfColor !== DEFAULT_PLUGIN_SETTINGS.defaultPdfColor ||
    normalized.defaultRenderTheme !== DEFAULT_PLUGIN_SETTINGS.defaultRenderTheme
  );
}

function mergeMigratedSettings(
  base: PluginSettingsState,
  rawOverlay: Record<string, unknown>,
): { state: PluginSettingsState; migrated: boolean } {
  const migratedOverlay = migratePluginSettings(rawOverlay);
  const s = migratedOverlay.state;
  const hasKey = (k: string) => Object.hasOwn(rawOverlay, k);
  return {
    state: {
      schemaVersion: CURRENT_SETTINGS_SCHEMA_VERSION,
      customBinaryPath:
        hasKey("customBinaryPath") || hasKey("binaryPath")
          ? s.customBinaryPath
          : base.customBinaryPath,
      releaseBaseUrl:
        hasKey("releaseBaseUrl") || hasKey("mirrorUrl")
          ? s.releaseBaseUrl
          : base.releaseBaseUrl,
      fontDirs:
        hasKey("fontDirs") || hasKey("fontDirectories")
          ? s.fontDirs
          : base.fontDirs,
      defaultPdfColor: hasKey("defaultPdfColor")
        ? s.defaultPdfColor
        : base.defaultPdfColor,
      defaultRenderTheme: hasKey("defaultRenderTheme")
        ? s.defaultRenderTheme
        : base.defaultRenderTheme,
    },
    migrated: migratedOverlay.migrated,
  };
}

let tempCounter = 0;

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
    const diskRecord = this.readFromDisk();

    if (fromHost && hasNonDefaultSettings(fromHost)) {
      const diskBase = diskRecord
        ? mergeMigratedSettings(this.current, diskRecord.raw).state
        : this.current;
      const { state, migrated } = mergeMigratedSettings(diskBase, fromHost);
      this.current = state;
      if (migrated) await this.persist(this.current);
      return this.get();
    }

    if (diskRecord) {
      const { state, migrated } = mergeMigratedSettings(
        this.current,
        diskRecord.raw,
      );
      this.current = state;
      if (migrated || diskRecord.fromLegacy || fromHost) {
        await this.persist(this.current);
      }
      return this.get();
    }

    if (fromHost) {
      this.current = mergeMigratedSettings(this.current, fromHost).state;
    }
    return this.get();
  }

  async update(patch: PluginSettingsPatch): Promise<PluginSettingsState> {
    let nextFontDirs = patch.fontDirs ?? this.current.fontDirs;
    if (patch.addFontDir !== undefined) {
      const trimmed = patch.addFontDir.trim();
      if (trimmed.length > 0 && !nextFontDirs.includes(trimmed)) {
        nextFontDirs = [...nextFontDirs, trimmed];
      }
    }
    if (patch.removeFontDir !== undefined) {
      const trimmed = patch.removeFontDir.trim();
      nextFontDirs = nextFontDirs.filter((item) => item !== trimmed);
    }
    this.current = normalizePluginSettings({
      ...this.current,
      ...(patch.customBinaryPath !== undefined
        ? { customBinaryPath: patch.customBinaryPath }
        : {}),
      ...(patch.releaseBaseUrl !== undefined
        ? { releaseBaseUrl: patch.releaseBaseUrl }
        : {}),
      ...(patch.defaultPdfColor !== undefined
        ? { defaultPdfColor: patch.defaultPdfColor }
        : {}),
      ...(patch.defaultRenderTheme !== undefined
        ? { defaultRenderTheme: patch.defaultRenderTheme }
        : {}),
      fontDirs: nextFontDirs,
      schemaVersion: CURRENT_SETTINGS_SCHEMA_VERSION,
    });
    await this.persist(this.current);
    return this.get();
  }

  async addFontDir(dir: string): Promise<PluginSettingsState> {
    return this.update({ addFontDir: dir });
  }

  async removeFontDir(dir: string): Promise<PluginSettingsState> {
    return this.update({ removeFontDir: dir });
  }

  private readFromDisk(): {
    raw: Record<string, unknown>;
    fromLegacy: boolean;
  } | null {
    try {
      const hasPrimary = fs.existsSync(this.filePath);
      const sourcePath = hasPrimary
        ? this.filePath
        : fs.existsSync(this.legacyFilePath)
          ? this.legacyFilePath
          : null;
      if (!sourcePath) return null;
      const parsed: unknown = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
      if (!isPlainRecord(parsed)) return null;
      return { raw: parsed, fromLegacy: !hasPrimary };
    } catch {
      return null;
    }
  }

  private async readFromHost(): Promise<Record<string, unknown> | undefined> {
    try {
      if (typeof this.scope?.get === "function") {
        const value = await this.scope.get();
        if (isPlainRecord(value)) return value;
      }
      const settingsSvc = readCtxService(this.ctx, "settings");
      if (typeof settingsSvc?.get === "function") {
        const value = await settingsSvc.get(PLUGIN_ID);
        if (isPlainRecord(value)) return value;
      }
      if (typeof settingsSvc?.get === "function") {
        const legacy = await settingsSvc.get(LEGACY_PLUGIN_ID);
        if (isPlainRecord(legacy) && hasNonDefaultSettings(legacy)) {
          return legacy;
        }
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private async persist(state: PluginSettingsState): Promise<void> {
    try {
      if (typeof this.scope?.replace === "function") {
        await this.scope.replace(state);
      } else {
        const settingsSvc = readCtxService(this.ctx, "settings");
        if (typeof settingsSvc?.replace === "function") {
          await settingsSvc.replace(PLUGIN_ID, state);
        } else if (typeof settingsSvc?.set === "function") {
          await settingsSvc.set(PLUGIN_ID, state);
        }
      }
    } catch {}

    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      tempCounter += 1;
      const tempPath = `${this.filePath}.tmp-${process.pid}-${tempCounter}`;
      fs.writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
      fs.renameSync(tempPath, this.filePath);
    } catch {}
  }
}
