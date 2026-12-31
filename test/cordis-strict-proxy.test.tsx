import type { DshClientContext, SlotViewProps } from "../src/client/index.tsx";
import type { DshPluginContext } from "../src/index.ts";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  apply as applyClient,
  inject as clientInject,
  PREVIEW_SIDEBAR_TAB_KIND,
} from "../src/client/index.tsx";
import { clearActivePreviewArtifacts } from "../src/client/shell/preview-bus.ts";
import { createMiaotuPlugin, inject as hostInject } from "../src/index.ts";
import { createMockApi, createMockSnapshot } from "./helpers/client-mocks.ts";

vi.mock("@deepseek-ai/dsh-client-ui-primitives/client", async () => {
  const { createPrimitivesMock } = await import("./helpers/client-mocks.ts");
  return createPrimitivesMock();
});

const cleanups: Array<() => void> = [];
const tempDirs: string[] = [];

function mountElement(element: React.ReactElement): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  act(() => {
    root.render(element);
  });
  return host;
}

beforeAll(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  clearActivePreviewArtifacts();
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
  clearActivePreviewArtifacts();
});

describe("strict Cordis Context proxy enforcement & cold-init race safety", () => {
  it("mounts SidebarPreviewSlot, reconnect observer, and bridge auto-open under a strict Cordis Context proxy", async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi(createMockSnapshot(true));
      let generationSnapshot: { id: number } | undefined = { id: 1 };
      const genListeners = new Set<() => void>();
      const openResourceIn = vi.fn();
      let mountedSid: string | undefined;

      let pendingCommandRev = 0;
      let pendingCommandSessionId: string | undefined;
      vi.mocked(api.getSessionViewer).mockImplementation(async () => ({
        ...(pendingCommandSessionId
          ? { sessionId: pendingCommandSessionId }
          : {}),
        bridgeRevision: pendingCommandRev,
        open: pendingCommandRev > 0,
        filePath: pendingCommandRev > 0 ? "/tmp/strict-proxy.dwg" : null,
        command:
          pendingCommandRev > 0
            ? {
                revision: pendingCommandRev,
                filePath: "/tmp/strict-proxy.dwg",
                requestedAt: new Date().toISOString(),
              }
            : null,
        updatedAt: new Date().toISOString(),
      }));

      const slotsMap = new Map<string, React.ComponentType<SlotViewProps>>();
      const store: Record<string, unknown> = {
        locale: { getLocale: () => "zh", register: () => () => {} },
        remote: { $mount: async () => () => {}, miaotu: api },
        slots: {
          inject(_name: string, factory: () => (() => void) | void) {
            return factory();
          },
          register(
            opts: Record<string, unknown>,
            comp: React.ComponentType<SlotViewProps>,
          ) {
            slotsMap.set(`${opts.name}:${opts.key ?? ""}`, comp);
            return () => {};
          },
        },
        connection: {
          generation: {
            getSnapshot: () => generationSnapshot,
            subscribe: (fn: () => void) => {
              genListeners.add(fn);
              return () => genListeners.delete(fn);
            },
          },
        },
        sidebarRight: {
          mounted: { getSnapshot: () => mountedSid },
          tabsIn: (sid: string) =>
            sid === "sess-adopted" ? [{ id: "g" }] : [],
          openResourceIn,
        },
        sidebarRightTabs: {
          register: () => () => {},
        },
      };

      const allowedRootProps = new Set<string>([
        ...clientInject,
        "get",
        "on",
        "inject",
        "effect",
      ]);

      const buildCordisProxy = (
        allowed: ReadonlySet<string>,
      ): DshClientContext =>
        new Proxy<DshClientContext>(
          {},
          {
            get(_target, prop) {
              if (typeof prop === "symbol" || prop === "then") return undefined;
              if (!allowed.has(prop)) {
                throw new Error(
                  `cannot get property "${String(prop)}" without inject`,
                );
              }
              if (prop === "get") {
                return (key: string) => store[key];
              }
              if (prop === "on") {
                return () => () => {};
              }
              if (prop === "effect") {
                return () => {};
              }
              if (prop === "inject") {
                return (
                  deps: readonly string[],
                  cb: (sub: DshClientContext) => (() => void) | void,
                ) => cb(buildCordisProxy(new Set([...allowed, ...deps])));
              }
              return store[prop];
            },
          },
        );

      const strictCtx = buildCordisProxy(allowedRootProps);
      const dispose = await applyClient(strictCtx);
      const SidebarSlot = slotsMap.get(
        "sidebar.right.pane.tab:dsh-cad-drawing#preview",
      )!;
      expect(SidebarSlot).toBeDefined();

      const address =
        "dsh-resource://file/session/sess-adopted//tmp/strict-proxy.dwg";
      const host = mountElement(
        <SidebarSlot
          useTabInfo={() => ({
            tab: {
              kind: PREVIEW_SIDEBAR_TAB_KIND,
              visible: true,
              navigation: { address },
            },
          })}
        />,
      );

      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      expect(api.openDrawingSession).toHaveBeenCalledWith(
        expect.objectContaining({
          path: "/tmp/strict-proxy.dwg",
          sessionId: "sess-adopted",
        }),
      );
      expect(
        host.querySelector('[data-testid="miaotu-sidebar-preview"]'),
      ).not.toBeNull();

      const syncCallsBeforeGen = vi.mocked(api.syncSessionViewer).mock.calls
        .length;
      generationSnapshot = { id: 2 };
      await act(async () => {
        for (const fn of genListeners) fn();
      });
      expect(
        vi.mocked(api.syncSessionViewer).mock.calls.length,
      ).toBeGreaterThan(syncCallsBeforeGen);

      pendingCommandRev = 1;
      pendingCommandSessionId = "subagent-unadopted";
      await act(async () => {
        vi.advanceTimersByTime(1600);
      });
      expect(openResourceIn).not.toHaveBeenCalled();

      mountedSid = "sess-adopted";
      await act(async () => {
        vi.advanceTimersByTime(1600);
      });
      expect(openResourceIn).toHaveBeenCalledWith(
        "sess-adopted",
        "dsh-resource://file/session/sess-adopted//tmp/strict-proxy.dwg",
        { kind: PREVIEW_SIDEBAR_TAB_KIND },
      );

      await dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("boots host plugin under strict Cordis proxy and waits for async settings load before resolving binary", async () => {
    const dshHome = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-strict-host-"));
    tempDirs.push(dshHome);

    const customBin = path.join(dshHome, "custom-miaotu-cli");
    fs.writeFileSync(customBin, "#!/bin/sh\necho '{}'\n", { mode: 0o755 });

    let releaseSettings!: () => void;
    const settingsGate = new Promise<void>((resolve) => {
      releaseSettings = resolve;
    });

    const hostStore: Record<string, unknown> = {
      dshHomePath: () => dshHome,
      settings: {
        register: () => ({
          get: async () => {
            await settingsGate;
            return {
              schemaVersion: 2,
              customBinaryPath: customBin,
              releaseBaseUrl: "",
              fontDirs: [],
              defaultPdfColor: "paper",
              defaultRenderTheme: "dark",
            };
          },
        }),
      },
    };

    const allowedHost = new Set<string>([
      ...hostInject,
      "get",
      "provide",
      "inject",
      "effect",
      "on",
    ]);

    const buildHostProxy = (allowed: ReadonlySet<string>): DshPluginContext =>
      new Proxy<DshPluginContext>(
        {},
        {
          get(_target, prop) {
            if (typeof prop === "symbol" || prop === "then") return undefined;
            if (!allowed.has(prop)) {
              throw new Error(
                `cannot get property "${String(prop)}" without inject`,
              );
            }
            if (prop === "get") return (k: string) => hostStore[k];
            if (prop === "provide") return () => () => {};
            if (prop === "effect") return () => {};
            if (prop === "on") return () => () => {};
            if (prop === "inject") {
              return (
                deps: readonly string[],
                cb: (sub: DshPluginContext) => (() => void) | void,
              ) => cb(buildHostProxy(new Set([...allowed, ...deps])));
            }
            return hostStore[prop];
          },
        },
      );

    const fetchSpy = vi.fn(async () => {
      throw new Error("should not download before settings load");
    });

    const controller = createMiaotuPlugin(buildHostProxy(allowedHost), {
      autoInit: true,
      fetchImpl: fetchSpy,
    });

    const binPromise = controller.cliRunner.resolveBinary();
    releaseSettings();
    const resolvedBin = await binPromise;
    expect(resolvedBin).toBe(customBin);
    expect(fetchSpy).not.toHaveBeenCalled();
    await controller.dispose();
  });
});
