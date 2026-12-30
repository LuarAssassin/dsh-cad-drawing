import type {
  DshPluginContext,
  DshSkillProvider,
  DshToolDefinition,
} from "../src/index.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  apply,
  CAD_TOOL_NAMES,
  createMiaotuPlugin,
  inject as hostInject,
  PLUGIN_ID,
  PLUGIN_VERSION,
  name as pluginName,
  readCtxService,
  SKILL_NAME,
  TYPERT,
  TYPERT_REMOTE,
} from "../src/index.ts";
import { unwrapRemoteResult } from "../src/remote.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-miaotu-host-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("dsh-cad-drawing host plugin lifecycle, Skill provider & settings", () => {
  it("exports valid Cordis inject array and host Typert manifest", () => {
    expect(pluginName).toBe(PLUGIN_ID);
    expect(PLUGIN_VERSION).toBe("1.1.2");
    expect(Array.isArray(hostInject)).toBe(true);
    expect(hostInject).toEqual(["dshHomePath"]);
    expect(TYPERT.package).toBe(PLUGIN_ID);
    expect(TYPERT.face).toBe("host");
    expect(Array.isArray(TYPERT.schemas)).toBe(true);
    expect(Array.isArray(TYPERT.invocations)).toBe(true);
    expect(TYPERT.invocations).toHaveLength(20);
    expect(TYPERT_REMOTE.package).toBe(PLUGIN_ID);
    expect(TYPERT_REMOTE.descriptors).toHaveLength(20);
    expect(unwrapRemoteResult({ ok: true, value: 42 })).toBe(42);
    expect(unwrapRemoteResult({ ok: true, data: "legacy" })).toBe("legacy");
  });

  it("registers 13 cad_* tools, cad-drawing Skill, systemPrompt, Typert RPC via ctx.inject, and cleans up on dispose", async () => {
    const dshHome = makeTempDir();
    const registeredTools: DshToolDefinition[] = [];
    const skillProviders: DshSkillProvider[] = [];
    let providedKey = "";
    let providedValue: unknown;
    let typertRegistered = false;
    let disposedCount = 0;
    let effectCleanup: (() => void | Promise<void>) | undefined;
    const settingsBucket = new Map<string, unknown>();

    const ctx: DshPluginContext = {
      dshHomePath: () => dshHome,
      tools: {
        register(def) {
          registeredTools.push(def);
          return () => {
            disposedCount += 1;
          };
        },
      },
      skills: {
        registerProvider(factory) {
          skillProviders.push(factory({}));
          return () => {
            disposedCount += 1;
          };
        },
      },
      settings: {
        register(ns) {
          return {
            get: () => settingsBucket.get(ns),
            replace: (val) => {
              settingsBucket.set(ns, val);
            },
          };
        },
      },
      typert: {
        register() {
          typertRegistered = true;
          return () => {
            disposedCount += 1;
          };
        },
      },
      inject(_deps, callback) {
        const subDisposers: Array<() => void> = [];
        const subCtx: DshPluginContext = {
          ...ctx,
          effect(setup) {
            const clean = setup();
            if (typeof clean === "function") {
              subDisposers.push(() => {
                void clean();
              });
            }
          },
        };
        const direct = callback(subCtx);
        if (typeof direct === "function") subDisposers.push(direct);
        return {
          dispose() {
            while (subDisposers.length > 0) subDisposers.pop()?.();
          },
        };
      },
      provide(key, value) {
        providedKey = key;
        providedValue = value;
        return () => {
          disposedCount += 1;
        };
      },
      effect(setup) {
        const res = setup();
        if (typeof res === "function") effectCleanup = res;
      },
    };

    const controller = createMiaotuPlugin(ctx, {
      desktopOptions: { existsSyncFn: () => false },
    });

    expect(registeredTools.map((t) => t.name)).toEqual([...CAD_TOOL_NAMES]);
    expect(skillProviders).toHaveLength(1);
    expect(providedKey).toBe("miaotu");
    expect(providedValue).toMatchObject({
      typertRemote: { serviceKey: "miaotu", namespace: "miaotu" },
    });
    expect(typertRegistered).toBe(true);

    const candidates = await skillProviders[0]!.list();
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.name).toBe(SKILL_NAME);
    expect(SKILL_NAME).toBe("cad-drawing");
    expect(candidates[0]!.description).toContain("Use when");
    expect(candidates[0]!.description).toContain("Do not use cua");
    expect(candidates[0]!.invocation).toEqual({
      modelInvocable: true,
      userInvocable: true,
    });
    const skillDef = await skillProviders[0]!.get(candidates[0]!);
    expect(skillDef.content).toContain("cad_inspect");
    expect(skillDef.content).toContain("NEVER upload drawings");

    const snap1 = await controller.init();
    expect(snap1.pluginVersion).toBe(PLUGIN_VERSION);
    expect(snap1.settings.defaultPdfColor).toBe("paper");
    const snap2 = await controller.rpc.addFontDir("/Library/Fonts/CAD");
    expect(snap2.settings.fontDirs).toEqual(["/Library/Fonts/CAD"]);
    const snap3 = await controller.rpc.updateSettings({
      defaultPdfColor: "mono",
      defaultRenderTheme: "light",
    });
    expect(snap3.settings.defaultPdfColor).toBe("mono");
    expect(snap3.settings.defaultRenderTheme).toBe("light");
    expect(settingsBucket.get(PLUGIN_ID)).toMatchObject({
      defaultPdfColor: "mono",
      fontDirs: ["/Library/Fonts/CAD"],
    });

    const snap4 = await controller.rpc.removeFontDir("/Library/Fonts/CAD");
    expect(snap4.settings.fontDirs).toEqual([]);

    expect(effectCleanup).toBeDefined();
    await effectCleanup?.();
    expect(disposedCount).toBe(CAD_TOOL_NAMES.length + 3);
  });

  it("skips manual typert registration when loader is present and degrades when services are missing", async () => {
    const dshHome = makeTempDir();
    let manualTypertCalled = false;
    const loaderCtrl = createMiaotuPlugin(
      {
        dshHomePath: () => dshHome,
        loader: {},
        typert: {
          register() {
            manualTypertCalled = true;
          },
        },
      },
      { desktopOptions: { existsSyncFn: () => false } },
    );
    expect(manualTypertCalled).toBe(false);
    await loaderCtrl.dispose();

    const throwingProxy = new Proxy<DshPluginContext>(
      {},
      {
        get(_target, prop) {
          if (prop === "get") {
            return () => {
              throw new Error("uninjected service");
            };
          }
          throw new Error("cordis proxy access blocked");
        },
      },
    );
    expect(readCtxService(throwingProxy, "tools")).toBeUndefined();

    const minimalCtx: DshPluginContext = {};
    const controller = createMiaotuPlugin(minimalCtx, {
      dshHome,
      desktopOptions: { existsSyncFn: () => false },
    });
    await controller.rpc.addFontDir("/opt/shx");
    expect(fs.existsSync(controller.settingsStore.getFilePath())).toBe(true);

    const reloaded = createMiaotuPlugin(
      {},
      {
        dshHome,
        desktopOptions: { existsSyncFn: () => false },
      },
    );
    const snap = await reloaded.init();
    expect(snap.settings.fontDirs).toEqual(["/opt/shx"]);

    expect(() => apply({ dshHomePath: () => dshHome })).not.toThrow();
    await controller.dispose();
    await reloaded.dispose();
  });
});
