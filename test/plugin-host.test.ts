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
  createMiaotuPlugin,
  MIAOTU_TOOL_NAMES,
  PLUGIN_ID,
  name as pluginName,
  readCtxService,
  SKILL_NAME,
} from "../src/index.ts";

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

describe("dsh-miaotu host plugin lifecycle, Skill provider & settings", () => {
  it("registers 12 tools, miaotu-cad Skill, Typert RPC, and cleans up on dispose", async () => {
    const dshHome = makeTempDir();
    const registeredTools: DshToolDefinition[] = [];
    const skillProviders: DshSkillProvider[] = [];
    let providedKey = "";
    let typertRegistered = false;
    let disposedCount = 0;
    let effectCleanup: (() => void | Promise<void>) | undefined;
    const settingsBucket = new Map<string, unknown>();

    const ctx: DshPluginContext = {
      dshHomePath: dshHome,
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
      provide(key) {
        providedKey = key;
        return () => {
          disposedCount += 1;
        };
      },
      effect(setup) {
        const res = setup();
        if (typeof res === "function") effectCleanup = res;
      },
    };

    expect(pluginName).toBe(PLUGIN_ID);
    const controller = createMiaotuPlugin(ctx, {
      desktopOptions: { existsSyncFn: () => false },
    });

    expect(registeredTools.map((t) => t.name)).toEqual([...MIAOTU_TOOL_NAMES]);
    expect(skillProviders).toHaveLength(1);
    expect(providedKey).toBe("miaotu");
    expect(typertRegistered).toBe(true);

    const candidates = await skillProviders[0]!.list();
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.name).toBe(SKILL_NAME);
    expect(candidates[0]!.invocation).toEqual({
      modelInvocable: true,
      userInvocable: true,
    });
    const skillDef = await skillProviders[0]!.get(candidates[0]!);
    expect(skillDef.content).toContain("miaotu_inspect");
    expect(skillDef.content).toContain("NEVER upload drawings");

    const snap1 = await controller.init();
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
    expect(disposedCount).toBe(MIAOTU_TOOL_NAMES.length + 3);
  });

  it("degrades gracefully when optional DSH services are missing and persists settings to file", async () => {
    const dshHome = makeTempDir();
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

    expect(() => apply({ dshHomePath: dshHome })).not.toThrow();
    await controller.dispose();
    await reloaded.dispose();
  });
});
