import type {
  MiaotuRpcApi,
  PreviewArtifact,
  ToolPresentationMeta,
} from "../shared/types.ts";
import type {
  DshClientContext,
  DshSidebarRightServiceLike,
  DshSidebarRightTabsServiceLike,
  RawRemoteNamespace,
  SlotViewProps,
} from "./client-types.ts";
import { IconShieldOutlineRegular } from "@deepseek-ai/dsh-client-ui-primitives/client";
import * as React from "react";
import {
  isCadDrawingPath,
  parseDshFileResourceAddress,
} from "../shared/file-resource.ts";
import {
  MIAOTU_TOOL_NAMES,
  PLUGIN_ID,
  TYPERT_NAMESPACE,
} from "../shared/types.ts";
import { TYPERT_REMOTE, unwrapRemoteResult } from "../typert/contract.ts";
import { FLAT_LOCALE_BUNDLES, getLocaleBundle } from "./i18n.ts";
import {
  emitActivePreviewArtifact,
  getActivePreviewArtifact,
} from "./preview-bus.ts";
import { MiaotuResultCard } from "./result-card.tsx";
import { MiaotuSettingsPage } from "./settings-page.tsx";
import { MiaotuSidebarPreview } from "./sidebar-preview.tsx";
import { MiaotuToolView } from "./tool-view.tsx";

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

function readOptionalClientService<T>(
  ctx: DshClientContext,
  key: string,
): T | undefined {
  if (typeof ctx.get === "function") {
    try {
      const value = ctx.get(key);
      if (value !== undefined) return value as T;
    } catch {
      return undefined;
    }
  }
  try {
    if (Object.hasOwn(ctx, key)) {
      return Reflect.get(ctx, key) as T | undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function wrapVectorNamespace(raw: RawRemoteNamespace): Partial<MiaotuRpcApi> {
  const { openVector, readVectorTiles, closeVector } = raw;
  if (!openVector || !readVectorTiles || !closeVector) return {};
  return {
    openVector: async (input) => unwrapRemoteResult(await openVector(input)),
    readVectorTiles: async (input) =>
      unwrapRemoteResult(await readVectorTiles(input)),
    closeVector: async (input) => unwrapRemoteResult(await closeVector(input)),
  };
}

function wrapRemoteNamespace(raw: RawRemoteNamespace): MiaotuRpcApi {
  return {
    ...wrapVectorNamespace(raw),
    async getState() {
      return unwrapRemoteResult(await raw.getState());
    },
    async updateSettings(patch) {
      return unwrapRemoteResult(await raw.updateSettings(patch));
    },
    async addFontDir(dir) {
      return unwrapRemoteResult(await raw.addFontDir(dir));
    },
    async removeFontDir(dir) {
      return unwrapRemoteResult(await raw.removeFontDir(dir));
    },
    async checkBinary() {
      return unwrapRemoteResult(await raw.checkBinary());
    },
    async downloadBinary() {
      return unwrapRemoteResult(await raw.downloadBinary());
    },
    async detectDesktopApp() {
      return unwrapRemoteResult(await raw.detectDesktopApp());
    },
    async openInDesktop(input) {
      return unwrapRemoteResult(await raw.openInDesktop(input));
    },
    async previewDrawing(input) {
      return unwrapRemoteResult(await raw.previewDrawing(input));
    },
    async searchDrawing(input) {
      return unwrapRemoteResult(await raw.searchDrawing(input));
    },
    async snapDrawing(input) {
      return unwrapRemoteResult(await raw.snapDrawing(input));
    },
    async exportDrawingPdf(input) {
      return unwrapRemoteResult(await raw.exportDrawingPdf(input));
    },
    async exportMeasurements(input) {
      return unwrapRemoteResult(await raw.exportMeasurements(input));
    },
    async getLastPreview() {
      return unwrapRemoteResult(await raw.getLastPreview());
    },
    async setLastPreview(artifact) {
      return unwrapRemoteResult(await raw.setLastPreview(artifact));
    },
  };
}

function resolveRemoteApi(ctx: DshClientContext): MiaotuRpcApi | null {
  const raw =
    readOptionalClientService<RawRemoteNamespace>(
      ctx,
      `remote:${TYPERT_NAMESPACE}`,
    ) ??
    readOptionalClientService<RawRemoteNamespace>(
      ctx,
      `remote.${TYPERT_NAMESPACE}`,
    ) ??
    (ctx.remote && Object.hasOwn(ctx.remote, TYPERT_NAMESPACE)
      ? ctx.remote.miaotu
      : undefined);
  return raw ? wrapRemoteNamespace(raw) : null;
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

export async function apply(
  ctx: DshClientContext,
): Promise<() => Promise<void>> {
  const disposers: Array<() => void | Promise<void>> = [];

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

  const SettingsSlot = (props: SlotViewProps) => {
    const activeLocale = useActiveLocale(ctx, props.locale);
    const bundle = getLocaleBundle(activeLocale);
    if (props.view === "summary") {
      return React.createElement(
        "span",
        { "data-testid": "miaotu-summary" },
        bundle.meta.description,
      );
    }
    const api = React.useMemo(
      () => props.api ?? resolveRemoteApi(ctx),
      [props.api],
    );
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
    });
  };

  const ToolViewSlot = (props: SlotViewProps) => {
    const activeLocale = useActiveLocale(ctx, props.locale);
    const api = props.api ?? resolveRemoteApi(ctx);
    const sidebarRight = readOptionalClientService<DshSidebarRightServiceLike>(
      ctx,
      "sidebarRight",
    );
    const handlePreview = (artifact: PreviewArtifact) => {
      emitActivePreviewArtifact(artifact);
      sidebarRight?.openTab?.(PREVIEW_SIDEBAR_TAB_KIND);
      void api
        ?.setLastPreview(artifact)
        .then((hydrated) => {
          if (hydrated && getActivePreviewArtifact() === artifact)
            emitActivePreviewArtifact(hydrated);
        })
        .catch(() => {});
    };
    const handleOpenDesktop = (target: ToolPresentationMeta) => {
      if (!target.sourcePath || !api) return;
      void api
        .openInDesktop({
          path: target.sourcePath,
          layout: target.layout,
          sheet: target.sheet,
          handle: target.handle,
        })
        .catch(() => {});
    };
    return React.createElement(MiaotuToolView, {
      toolName: props.toolName,
      phase: props.phase,
      block: props.block,
      meta: props.presentationMeta ?? props.meta,
      locale: activeLocale,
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
      multiple: false,
      priority: "extension",
      patterns: ["*.dwg", "*.dxf", "*.ncad", "*.dwg..octet-stream"],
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
          icon: IconShieldOutlineRegular,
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

    for (const toolName of MIAOTU_TOOL_NAMES) {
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
