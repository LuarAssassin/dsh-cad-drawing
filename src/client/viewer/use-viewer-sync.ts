import type {
  MiaotuRpcApi,
  PickedEntitySummary,
  PreviewArtifact,
  SyncViewerStateInput,
  ViewerBridgeCommand,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import * as React from "react";
import { getActivePreviewArtifact } from "../shell/preview-bus.ts";
import { buildSyncPayload } from "./viewer-sync-payload.ts";

export {
  applyWebglStyleChanges,
  buildCanvasResetKey,
  buildOpenSessionUpdateInput,
  buildSyncPayload,
  descriptorToPreviewArtifact,
  isStyleOnlyChanges,
  restoreSessionViewer,
  type StyleChangesInput,
} from "./viewer-sync-payload.ts";

export type ReconnectSubscribe = (listener: () => void) => () => void;

export const BACKGROUND_HIBERNATE_MS = 90_000;
const BRIDGE_POLL_MS = 1_200;

export interface ViewerSyncOptions {
  visible?: boolean;
  hydrating?: boolean;
  hibernateDelayMs?: number;
  tabSignal?: AbortSignal;
  subscribeReconnect?: ReconnectSubscribe;
  onBridgeCommand?: (cmd: ViewerBridgeCommand) => void;
}

export function useViewerSync(
  api: MiaotuRpcApi | null | undefined,
  sessionId: string | undefined,
  artifact: PreviewArtifact | null,
  visibleBbox: [number, number, number, number] | null,
  options: ViewerSyncOptions | boolean = true,
  marks?: ViewerMarkup[],
  measurements?: ViewerSyncedMeasurement[],
  selectedHandles?: string[],
  selectedEntities?: PickedEntitySummary[],
): { hibernated: boolean } {
  const opts: ViewerSyncOptions =
    typeof options === "boolean" ? { visible: options } : options;
  const visible = opts.visible ?? true;
  const hydrating = opts.hydrating ?? false;
  const hibernateDelayMs = opts.hibernateDelayMs ?? BACKGROUND_HIBERNATE_MS;
  const { tabSignal, subscribeReconnect, onBridgeCommand } = opts;

  const [hibernated, setHibernated] = React.useState(false);
  const lastSeenRevRef = React.useRef(0);
  const latestApi = React.useRef(api);
  const latestSession = React.useRef(sessionId);
  const latestVisible = React.useRef(visible);
  const latestPayload = React.useRef<SyncViewerStateInput | null>(null);
  const latestBridgeHandler = React.useRef(onBridgeCommand);
  const retryTimerRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const hadOpenRef = React.useRef(false);
  latestApi.current = api;
  latestSession.current = sessionId;
  latestVisible.current = visible;
  latestBridgeHandler.current = onBridgeCommand;

  React.useEffect(() => {
    if (visible) {
      setHibernated(false);
      return;
    }
    const timer = setTimeout(setHibernated, hibernateDelayMs, true);
    return () => clearTimeout(timer);
  }, [visible, hibernateDelayMs]);

  const payload = React.useMemo(
    () =>
      buildSyncPayload(
        sessionId,
        artifact,
        visibleBbox,
        marks,
        measurements,
        selectedHandles,
        selectedEntities,
        lastSeenRevRef.current || undefined,
      ),
    [
      sessionId,
      artifact,
      visibleBbox,
      marks,
      measurements,
      selectedHandles,
      selectedEntities,
    ],
  );
  latestPayload.current = payload;

  const pushLatestOpen = React.useCallback(() => {
    const current = latestPayload.current;
    const syncFn = latestApi.current?.syncSessionViewer;
    if (!current?.open || typeof syncFn !== "function") return;
    void syncFn(current)
      .then((res) => {
        if (
          res.command &&
          res.command.revision > lastSeenRevRef.current &&
          latestBridgeHandler.current
        ) {
          lastSeenRevRef.current = res.command.revision;
          latestBridgeHandler.current(res.command);
        }
      })
      .catch(() => {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => {
          const retry = latestPayload.current;
          if (retry?.open && latestVisible.current) {
            void latestApi.current?.syncSessionViewer?.(retry).catch(() => {});
          }
        }, 1200);
      });
  }, []);

  React.useEffect(() => {
    const syncFn = api?.syncSessionViewer;
    if (typeof syncFn !== "function" || hydrating) return;
    if (!payload.open) {
      if (!hadOpenRef.current) return;
      hadOpenRef.current = false;
      void syncFn(payload).catch(() => {});
      return;
    }
    hadOpenRef.current = true;
    if (!visible) return;
    const timer = setTimeout(pushLatestOpen, visibleBbox ? 180 : 0);
    return () => clearTimeout(timer);
  }, [api, hydrating, payload, visible, visibleBbox, pushLatestOpen]);

  React.useEffect(() => {
    if (!api || !visible || !onBridgeCommand) return;
    const checkBridge = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      void api
        .getSessionViewer(sessionId ? { sessionId } : undefined)
        .then((state) => {
          if (
            state?.command &&
            state.command.revision > lastSeenRevRef.current
          ) {
            lastSeenRevRef.current = state.command.revision;
            latestBridgeHandler.current?.(state.command);
          }
        })
        .catch(() => {});
    };
    const interval = setInterval(checkBridge, BRIDGE_POLL_MS);
    return () => clearInterval(interval);
  }, [api, sessionId, visible, Boolean(onBridgeCommand)]);

  React.useEffect(() => {
    const offReconnect = subscribeReconnect?.(() => pushLatestOpen());
    const onWake = () => {
      if (!latestVisible.current) return;
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      pushLatestOpen();
    };
    if (typeof window !== "undefined") window.addEventListener("focus", onWake);
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", onWake);
    return () => {
      offReconnect?.();
      if (typeof window !== "undefined")
        window.removeEventListener("focus", onWake);
      if (typeof document !== "undefined")
        document.removeEventListener("visibilitychange", onWake);
    };
  }, [subscribeReconnect, pushLatestOpen]);

  const canCloseActiveSession = React.useCallback((): boolean => {
    const sid = latestSession.current;
    const currentFile = latestPayload.current?.filePath;
    if (!latestVisible.current && currentFile) {
      const busActive = getActivePreviewArtifact(sid);
      const busFile = busActive?.sourceDrawing ?? busActive?.filePath;
      if (busFile && busFile !== currentFile) {
        return false;
      }
    }
    return true;
  }, []);

  React.useEffect(() => {
    if (!tabSignal) return;
    const onCloseTab = () => {
      clearTimeout(retryTimerRef.current);
      if (!hadOpenRef.current) return;
      hadOpenRef.current = false;
      if (!canCloseActiveSession()) return;
      const sid = latestSession.current;
      void latestApi.current
        ?.syncSessionViewer?.({
          ...(sid ? { sessionId: sid } : {}),
          open: false,
          filePath: null,
        })
        .catch(() => {});
    };
    if (tabSignal.aborted) {
      onCloseTab();
      return;
    }
    tabSignal.addEventListener("abort", onCloseTab, { once: true });
    return () => tabSignal.removeEventListener("abort", onCloseTab);
  }, [tabSignal, canCloseActiveSession]);

  React.useEffect(() => {
    return () => {
      clearTimeout(retryTimerRef.current);
      if (!hadOpenRef.current) return;
      if (tabSignal && !tabSignal.aborted) return;
      hadOpenRef.current = false;
      if (!canCloseActiveSession()) return;
      const sid = latestSession.current;
      void latestApi.current
        ?.syncSessionViewer?.({
          ...(sid ? { sessionId: sid } : {}),
          open: false,
          filePath: null,
        })
        .catch(() => {});
    };
  }, [tabSignal, canCloseActiveSession]);

  return { hibernated };
}
