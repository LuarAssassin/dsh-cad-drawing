import type {
  PreviewArtifact,
  ToolPresentationMeta,
} from "../../shared/types.ts";
import type {
  DshClientConnectionServiceLike,
  DshClientContext,
  DshSidebarRightServiceLike,
  DshSidebarRightTabsServiceLike,
  SlotViewProps,
} from "./client-types.ts";
import {
  IconCopyOutlineRegular,
  IconLinkOutlineRegular,
} from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import {
  buildDshFileResourceAddress,
  isCadDrawingPath,
  parseDshFileResourceAddress,
} from "../../shared/file-resource.ts";
import { ALL_SUPPORTED_TOOLVIEW_NAMES, PLUGIN_ID } from "../../shared/types.ts";
import { TYPERT_REMOTE } from "../../typert/contract.ts";
import { MiaotuResultCard } from "../cards/result-card.tsx";
import { MiaotuToolView } from "../cards/tool-view.tsx";
import { MiaotuSettingsPage } from "../settings/settings-page.tsx";
import { MiaotuSidebarPreview } from "../viewer/sidebar-preview.tsx";
import { buildSyncPayload } from "../viewer/use-viewer-sync.ts";
import { FLAT_LOCALE_BUNDLES, getLocaleBundle } from "./i18n.ts";
import {
  emitActivePreviewArtifact,
  getActivePreviewArtifact,
} from "./preview-bus.ts";
import {
  isRemoteBrowserClient,
  readOptionalClientService,
  resolveRemoteApi,
} from "./remote-api.ts";
import { copyTextToClipboard, EchoGuideIcon, EchoMark } from "./styles.ts";
import { UiMenuItemButton } from "./ui-kit.tsx";

export type { DshClientContext, SlotViewProps } from "./client-types.ts";

export const PREVIEW_SIDEBAR_TAB_KIND = `${PLUGIN_ID}:preview`;
export const PREVIEW_TAB_DEFINITION_ID = `${PLUGIN_ID}#preview`;
export const name = PLUGIN_ID;
export const inject = ["remote", "slots", "locale"] as const;

function readActiveLocale(ctx: DshClientContext): string {
  const raw = ctx.locale?.getLocale?.();
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object" && typeof raw.active === "string") {
    return raw.active;
  }
  return typeof navigator !== "undefined" ? navigator.language : "en";
}

function useActiveLocale(ctx: DshClientContext, override?: string): string {
  const [activeLocale, setActiveLocale] = React.useState<string>(
    () => override ?? readActiveLocale(ctx),
  );

  React.useEffect(() => {
    if (override) {
      setActiveLocale(override);
      return;
    }
    setActiveLocale(readActiveLocale(ctx));
    if (typeof ctx.locale?.subscribe !== "function") return;
    const unsub = ctx.locale.subscribe(() => {
      setActiveLocale(readActiveLocale(ctx));
    });
    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, [ctx, override]);

  return activeLocale;
}

function createReconnectSubscriber(
  ctx: DshClientContext,
): (listener: () => void) => () => void {
  return (listener) => {
    const cleanups: Array<() => void> = [];
    const conn =
      ctx.connection ??
      readOptionalClientService<DshClientConnectionServiceLike>(
        ctx,
        "connection",
      );
    const gen = conn?.generation;
    if (typeof gen?.subscribe === "function") {
      let lastGen = gen.getSnapshot?.();
      const offGen = gen.subscribe(() => {
        const nextGen = gen.getSnapshot?.();
        const becameReady = nextGen !== undefined && nextGen !== lastGen;
        lastGen = nextGen;
        if (becameReady) listener();
      });
      if (typeof offGen === "function") cleanups.push(offGen);
    }
    if (typeof ctx.on === "function") {
      const offReset = ctx.on("connection/reset", listener);
      if (typeof offReset === "function") cleanups.push(offReset);
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  };
}

export function openDrawingResourceInSidebar(
  ctx: DshClientContext,
  drawingPath: string | undefined,
  sessionId: string | undefined,
): void {
  const sidebarRight = readOptionalClientService<DshSidebarRightServiceLike>(
    ctx,
    "sidebarRight",
  );
  if (!sidebarRight) return;
  if (drawingPath && isCadDrawingPath(drawingPath)) {
    const address = buildDshFileResourceAddress(drawingPath, sessionId);
    if (sessionId && typeof sidebarRight.openResourceIn === "function") {
      sidebarRight.openResourceIn(sessionId, address, {
        kind: PREVIEW_SIDEBAR_TAB_KIND,
      });
      return;
    }
    if (typeof sidebarRight.openResource === "function") {
      sidebarRight.openResource(address, { kind: PREVIEW_SIDEBAR_TAB_KIND });
      return;
    }
  }
  sidebarRight.openTab?.(PREVIEW_SIDEBAR_TAB_KIND);
}

export async function apply(
  ctx: DshClientContext,
): Promise<() => Promise<void>> {
  const disposers: Array<() => void | Promise<void>> = [];
  const subscribeReconnect = createReconnectSubscriber(ctx);

  if (typeof ctx.locale?.register === "function") {
    const offEn = ctx.locale.register(PLUGIN_ID, "en", FLAT_LOCALE_BUNDLES.en);
    const offZh = ctx.locale.register(PLUGIN_ID, "zh", FLAT_LOCALE_BUNDLES.zh);
    if (typeof offEn === "function") disposers.push(offEn);
    if (typeof offZh === "function") disposers.push(offZh);
  }

  if (typeof ctx.remote?.$mount === "function") {
    const offRemote = await ctx.remote.$mount(TYPERT_REMOTE);
    if (typeof offRemote === "function") disposers.push(offRemote);
  }

  const globalCommandRevBySession = new Map<string, number>();
  const bridgeTimer = setInterval(() => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "hidden"
    ) {
      return;
    }
    const api = resolveRemoteApi(ctx);
    if (!api) return;
    void api
      .getSessionViewer()
      .then((state) => {
        const cmd = state?.command;
        if (!cmd) return;
        const sessionKey = state?.sessionId?.trim() || "__default__";
        const prevRev = globalCommandRevBySession.get(sessionKey) ?? 0;
        if (cmd.revision <= prevRev) return;
        globalCommandRevBySession.set(sessionKey, cmd.revision);
        openDrawingResourceInSidebar(ctx, cmd.filePath, state?.sessionId);
      })
      .catch(() => {});
  }, 1500);
  disposers.push(() => clearInterval(bridgeTimer));

  const SettingsSlot = (props: SlotViewProps) => {
    const activeLocale = useActiveLocale(ctx, props.locale);
    const bundle = getLocaleBundle(activeLocale);
    const api = React.useMemo(
      () => props.api ?? resolveRemoteApi(ctx),
      [props.api],
    );
    if (props.view === "summary") {
      return React.createElement(
        "span",
        { "data-testid": "miaotu-summary" },
        bundle.meta.description,
      );
    }
    if (!api) {
      return React.createElement(
        "div",
        { "data-testid": "miaotu-no-rpc" },
        bundle.sidebar.noRpc,
      );
    }
    return React.createElement(MiaotuSettingsPage, {
      api,
      locale: activeLocale,
    });
  };

  const SidebarPreviewSlot = (props: SlotViewProps) => {
    const tab = props.useTabInfo?.()?.tab;
    const tabKind = tab?.kind ?? props.tab?.kind ?? props.kind;
    const drawing = parseDshFileResourceAddress(tab?.navigation?.address ?? "");
    const initialDrawingPath =
      drawing && !drawing.isRemoteHost && isCadDrawingPath(drawing.path)
        ? drawing.path
        : undefined;
    const sessionId = props.sessionId ?? drawing?.sessionId;
    const visible = tab?.visible ?? props.tab?.visible ?? true;
    const tabSignal = tab?.signal ?? props.tab?.signal;
    const activeLocale = useActiveLocale(ctx, props.locale);
    const api = React.useMemo(
      () => props.api ?? resolveRemoteApi(ctx),
      [props.api],
    );
    if (tabKind && tabKind !== PREVIEW_SIDEBAR_TAB_KIND) return null;
    return React.createElement(MiaotuSidebarPreview, {
      key: initialDrawingPath,
      initialDrawingPath,
      api,
      locale: activeLocale,
      sessionId,
      visible,
      tabSignal,
      subscribeReconnect,
    });
  };

  const SidebarTabTitleSlot = (props: SlotViewProps) => {
    const tab = props.useTabInfo?.()?.tab ?? props.tab;
    const activeLocale = useActiveLocale(ctx, props.locale);
    const bundle = getLocaleBundle(activeLocale);
    const address =
      (tab && "navigation" in tab ? tab.navigation?.address : undefined) ??
      tab?.contentId ??
      "";
    const parsedName = parseDshFileResourceAddress(address)
      ?.path.split("/")
      .at(-1);
    const titleText = tab?.title || parsedName || bundle.sidebar.tabTitle;
    return React.createElement(
      React.Fragment,
      null,
      React.createElement(EchoMark, { size: 14, tone: "mono" }),
      titleText,
    );
  };

  const SidebarTabMenuItemSlot = (props: SlotViewProps) => {
    const tab = props.tab ?? props.useTabInfo?.()?.tab;
    const activeLocale = useActiveLocale(ctx, props.locale);
    const bundle = getLocaleBundle(activeLocale);
    if (tab?.kind !== PREVIEW_SIDEBAR_TAB_KIND) return null;
    const parsed = parseDshFileResourceAddress(tab.contentId ?? "");
    const busActive = getActivePreviewArtifact(
      props.sessionId ?? parsed?.sessionId,
    );
    const targetPath =
      (parsed && !parsed.isRemoteHost ? parsed.path : undefined) ??
      busActive?.sourceDrawing ??
      busActive?.filePath;
    if (!targetPath) return null;
    const api = props.api ?? resolveRemoteApi(ctx);
    return React.createElement(
      React.Fragment,
      null,
      React.createElement(
        UiMenuItemButton,
        {
          separatorBefore: true,
          icon: React.createElement(IconCopyOutlineRegular, { size: 14 }),
          onSelect: () => {
            void copyTextToClipboard(targetPath);
            props.dismiss?.();
          },
        },
        bundle.sidebar.copyPath,
      ),
      api
        ? React.createElement(
            UiMenuItemButton,
            {
              icon: React.createElement(IconLinkOutlineRegular, { size: 14 }),
              onSelect: () => {
                void api
                  .openDesktopCompanion({
                    path: targetPath,
                    isRemoteClient: isRemoteBrowserClient(),
                  })
                  .catch(() => {});
                props.dismiss?.();
              },
            },
            bundle.sidebar.openDesktop,
          )
        : null,
    );
  };

  const ToolViewSlot = (props: SlotViewProps) => {
    const activeLocale = useActiveLocale(ctx, props.locale);
    const api = props.api ?? resolveRemoteApi(ctx);
    const handlePreview = (artifact: PreviewArtifact) => {
      emitActivePreviewArtifact(artifact, props.sessionId);
      const targetDrawing =
        artifact.kind === "render"
          ? (artifact.sourceDrawing ?? artifact.filePath)
          : undefined;
      openDrawingResourceInSidebar(ctx, targetDrawing, props.sessionId);
      if (props.sessionId && artifact.kind !== "pdf") {
        void api
          ?.syncSessionViewer(buildSyncPayload(props.sessionId, artifact, null))
          .catch(() => {});
      }
    };
    const handleOpenDesktop = (target: ToolPresentationMeta) => {
      if (!target.sourcePath || !api) return;
      void api
        .openDesktopCompanion({
          path: target.sourcePath,
          layout: target.layout,
          sheet: target.sheet,
          handle: target.handle,
          isRemoteClient: isRemoteBrowserClient(),
        })
        .catch(() => {});
    };
    return React.createElement(MiaotuToolView, {
      toolName: props.toolName,
      phase: props.phase,
      block: props.block,
      meta: props.presentationMeta ?? props.meta,
      locale: activeLocale,
      sessionId: props.sessionId,
      onPreview: handlePreview,
      onOpenDesktop: handleOpenDesktop,
    });
  };

  const registerSidebarTab = (targetCtx: DshClientContext) => {
    const tabsSvc = readOptionalClientService<DshSidebarRightTabsServiceLike>(
      targetCtx,
      "sidebarRightTabs",
    );
    if (typeof tabsSvc?.register !== "function") return undefined;
    return tabsSvc.register({
      id: PREVIEW_TAB_DEFINITION_ID,
      kind: PREVIEW_SIDEBAR_TAB_KIND,
      keepMounted: true,
      multiple: false,
      priority: "extension",
      patterns: [
        "*.dwg",
        "*.dxf",
        "*.ncad",
        "*.dwg..octet-stream",
        "dsh-resource://file/[\\s\\S]+",
      ],
      canOpen(address) {
        const resource = parseDshFileResourceAddress(address);
        return (
          resource !== null &&
          !resource.isRemoteHost &&
          isCadDrawingPath(resource.path)
        );
      },
      title(address) {
        return (
          parseDshFileResourceAddress(address)?.path.split("/").at(-1) ||
          getLocaleBundle(readActiveLocale(ctx)).sidebar.tabTitle
        );
      },
      guide: [
        {
          id: "miaotu-cad-preview",
          order: 35,
          title: () =>
            getLocaleBundle(readActiveLocale(ctx)).sidebar.guideTitle,
          description: () =>
            getLocaleBundle(readActiveLocale(ctx)).sidebar.guideDescription,
          icon: EchoGuideIcon,
        },
      ],
    });
  };

  if (typeof ctx.inject === "function") {
    const offInject = ctx.inject(["sidebarRightTabs"], (subCtx) => {
      const off = registerSidebarTab(subCtx);
      if (off && typeof subCtx.effect === "function") {
        subCtx.effect(() => off);
        return;
      }
      return off;
    });
    if (typeof offInject === "function") {
      disposers.push(offInject);
    } else if (offInject && typeof offInject.dispose === "function") {
      disposers.push(() => {
        offInject.dispose?.();
      });
    }
  } else {
    const offTab = registerSidebarTab(ctx);
    if (typeof offTab === "function") disposers.push(offTab);
  }

  if (ctx.slots) {
    const slots = ctx.slots;
    const offConfig = slots.inject("plugins.bundle.config", () =>
      slots.register(
        { name: "plugins.bundle.config", key: PLUGIN_ID },
        SettingsSlot,
      ),
    );
    if (typeof offConfig === "function") disposers.push(offConfig);

    const offSidebar = slots.inject("sidebar.right.pane.tab", () =>
      slots.register(
        { name: "sidebar.right.pane.tab", key: PREVIEW_TAB_DEFINITION_ID },
        SidebarPreviewSlot,
      ),
    );
    if (typeof offSidebar === "function") disposers.push(offSidebar);

    const offTabTitle = slots.inject("sidebar.right.pane.tab.title", () =>
      slots.register(
        {
          name: "sidebar.right.pane.tab.title",
          key: PREVIEW_TAB_DEFINITION_ID,
        },
        SidebarTabTitleSlot,
      ),
    );
    if (typeof offTabTitle === "function") disposers.push(offTabTitle);

    const offTabMenu = slots.inject("sidebar.right.tab.menu.item", () =>
      slots.register(
        {
          name: "sidebar.right.tab.menu.item",
          id: `${PLUGIN_ID}#tab-menu`,
          order: 100,
        },
        SidebarTabMenuItemSlot,
      ),
    );
    if (typeof offTabMenu === "function") disposers.push(offTabMenu);

    for (const toolName of ALL_SUPPORTED_TOOLVIEW_NAMES) {
      const offTool = slots.inject("tool.call.toolview", () =>
        slots.register(
          { name: "tool.call.toolview", key: toolName },
          ToolViewSlot,
        ),
      );
      if (typeof offTool === "function") disposers.push(offTool);
    }
  }

  const cleanup = async () => {
    while (disposers.length > 0) {
      const fn = disposers.pop();
      try {
        await fn?.();
      } catch {
        continue;
      }
    }
  };

  if (typeof ctx.effect === "function") {
    ctx.effect(() => () => cleanup());
  }

  return cleanup;
}

export {
  MiaotuResultCard,
  MiaotuSettingsPage,
  MiaotuSidebarPreview,
  MiaotuToolView,
};
