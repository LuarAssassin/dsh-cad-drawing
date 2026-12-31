import type { MiaotuRpcApi } from "../../shared/types.ts";
import type {
  DshClientConnectionServiceLike,
  DshClientContext,
  DshSidebarRightServiceLike,
  RawRemoteNamespace,
} from "./client-types.ts";
import {
  buildDshFileResourceAddress,
  isCadDrawingPath,
} from "../../shared/file-resource.ts";
import { PLUGIN_ID, TYPERT_NAMESPACE } from "../../shared/types.ts";
import { unwrapRemoteResult } from "../../typert/contract.ts";

export const PREVIEW_SIDEBAR_TAB_KIND = `${PLUGIN_ID}:preview`;
export const PREVIEW_TAB_DEFINITION_ID = `${PLUGIN_ID}#preview`;

export function readOptionalClientService<T>(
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

export function isRemoteBrowserClient(): boolean {
  if (typeof window === "undefined" || !window.location) return false;
  const { protocol, hostname } = window.location;
  if (protocol !== "http:" && protocol !== "https:") return false;
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1" ||
    hostname.endsWith(".localhost")
  ) {
    return false;
  }
  return true;
}

export function wrapRemoteNamespace(raw: RawRemoteNamespace): MiaotuRpcApi {
  return {
    async getPluginState() {
      return unwrapRemoteResult(await raw.getPluginState());
    },
    async updatePluginSettings(patch) {
      return unwrapRemoteResult(await raw.updatePluginSettings(patch));
    },
    async manageBinary(input) {
      return unwrapRemoteResult(await raw.manageBinary(input));
    },
    async syncSessionViewer(input) {
      return unwrapRemoteResult(await raw.syncSessionViewer(input));
    },
    async getSessionViewer(input) {
      return unwrapRemoteResult(
        await (input === undefined
          ? raw.getSessionViewer()
          : raw.getSessionViewer(input)),
      );
    },
    async openDrawingSession(input) {
      return unwrapRemoteResult(await raw.openDrawingSession(input));
    },
    async viewerQuery(input) {
      return unwrapRemoteResult(await raw.viewerQuery(input));
    },
    async mutateLedger(input) {
      return unwrapRemoteResult(await raw.mutateLedger(input));
    },
    async exportFromViewer(input) {
      return unwrapRemoteResult(await raw.exportFromViewer(input));
    },
    async openDesktopCompanion(input) {
      return unwrapRemoteResult(await raw.openDesktopCompanion(input));
    },
  };
}

export function resolveRemoteApi(ctx: DshClientContext): MiaotuRpcApi | null {
  const remoteSvc = readOptionalClientService<DshClientContext["remote"]>(
    ctx,
    "remote",
  );
  const raw =
    readOptionalClientService<RawRemoteNamespace>(
      ctx,
      `remote:${TYPERT_NAMESPACE}`,
    ) ??
    readOptionalClientService<RawRemoteNamespace>(
      ctx,
      `remote.${TYPERT_NAMESPACE}`,
    ) ??
    (remoteSvc && Object.hasOwn(remoteSvc, TYPERT_NAMESPACE)
      ? remoteSvc.miaotu
      : undefined);
  return raw ? wrapRemoteNamespace(raw) : null;
}

export function createReconnectSubscriber(
  ctx: DshClientContext,
): (listener: () => void) => () => void {
  return (listener) => {
    const cleanups: Array<() => void> = [];
    const conn = readOptionalClientService<DshClientConnectionServiceLike>(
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

function resolveSidebarTargetSessionId(
  sidebarRight: DshSidebarRightServiceLike,
  requestedSessionId: string | undefined,
): string | undefined {
  const cleanRequested = requestedSessionId?.trim() || undefined;
  const cleanMounted =
    sidebarRight.mounted?.getSnapshot?.()?.trim() || undefined;
  if (cleanRequested && typeof sidebarRight.tabsIn === "function") {
    if (sidebarRight.tabsIn(cleanRequested).length > 0) {
      return cleanRequested;
    }
    if (cleanMounted && sidebarRight.tabsIn(cleanMounted).length > 0) {
      return cleanMounted;
    }
    return undefined;
  }
  return cleanRequested ?? cleanMounted;
}

export function openDrawingResourceInSidebar(
  ctx: DshClientContext,
  drawingPath: string | undefined,
  sessionId: string | undefined,
): boolean {
  const sidebarRight = readOptionalClientService<DshSidebarRightServiceLike>(
    ctx,
    "sidebarRight",
  );
  if (!sidebarRight) return false;
  const targetSessionId = resolveSidebarTargetSessionId(
    sidebarRight,
    sessionId,
  );
  try {
    if (drawingPath && isCadDrawingPath(drawingPath)) {
      const address = buildDshFileResourceAddress(drawingPath, targetSessionId);
      if (
        targetSessionId &&
        typeof sidebarRight.openResourceIn === "function"
      ) {
        sidebarRight.openResourceIn(targetSessionId, address, {
          kind: PREVIEW_SIDEBAR_TAB_KIND,
        });
        return true;
      }
      if (typeof sidebarRight.openResource === "function") {
        sidebarRight.openResource(address, { kind: PREVIEW_SIDEBAR_TAB_KIND });
        return true;
      }
    }
    if (typeof sidebarRight.openTab === "function") {
      sidebarRight.openTab(PREVIEW_SIDEBAR_TAB_KIND);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
