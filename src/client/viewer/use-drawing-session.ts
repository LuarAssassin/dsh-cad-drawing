import type {
  AssetTokenDescriptor,
  DrawingLedger,
  MiaotuRpcApi,
  OpenDrawingSessionInput,
  PreviewArtifact,
  SearchMatch,
  ViewerBridgeCommand,
} from "../../shared/types.ts";
import type { DetailRequest } from "../../shared/viewport-camera.ts";
import type { RefineDetailSurfaceInput } from "../canvas/use-viewport-refine.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { VectorScene } from "../vector/vector-loader.ts";
import type {
  ReconnectSubscribe,
  StyleChangesInput,
} from "./use-viewer-sync.ts";
import type { ViewerPanel } from "./use-viewer-tools.ts";
import * as React from "react";
import { useAssetObjectUrl } from "../shell/asset-url.ts";
import {
  emitActivePreviewArtifact,
  getActivePreviewArtifact,
} from "../shell/preview-bus.ts";
import { webgl2Available } from "../vector/vector-loader.ts";
import {
  applyBridgeCommandToArtifact,
  fetchRasterViewportDetail,
  messageOf,
  resolveBridgeCommandFocusBounds,
} from "./session-helpers.ts";
import { useLedgerSpotlight } from "./use-ledger-spotlight.ts";
import { useSessionHydration } from "./use-session-hydration.ts";
import {
  applyWebglStyleChanges,
  buildOpenSessionUpdateInput,
  descriptorToPreviewArtifact,
  isStyleOnlyChanges,
  useViewerSync,
} from "./use-viewer-sync.ts";
import { boundsCenter, useViewerTools } from "./use-viewer-tools.ts";

export { messageOf };

export interface UseDrawingSessionParams {
  api?: MiaotuRpcApi | null;
  explicit?: PreviewArtifact | null;
  initialDrawingPath?: string;
  t: LocaleBundle;
  sessionId?: string;
  visible: boolean;
  hibernateDelayMs?: number;
  tabSignal?: AbortSignal;
  subscribeReconnect?: ReconnectSubscribe;
}

export function useDrawingSessionController(params: UseDrawingSessionParams) {
  const { api, explicit, initialDrawingPath, t, sessionId, visible } = params;
  const [hydrating, setHydrating] = React.useState(() =>
    Boolean(
      !initialDrawingPath &&
        explicit === undefined &&
        !getActivePreviewArtifact(sessionId) &&
        api,
    ),
  );
  const [externalRevision, setExternalRevision] = React.useState(0);
  const [baseArtifact, setBaseArtifact] =
    React.useState<PreviewArtifact | null>(() =>
      initialDrawingPath
        ? null
        : explicit === undefined
          ? getActivePreviewArtifact(sessionId)
          : explicit,
    );
  const baseArtifactRef = React.useRef(baseArtifact);
  baseArtifactRef.current = baseArtifact;
  const [activeLedger, setActiveLedger] = React.useState<DrawingLedger | null>(
    () => baseArtifact?.ledger ?? null,
  );
  const [vectorScene, setVectorScene] = React.useState<VectorScene | null>(
    null,
  );
  const [vectorFailed, setVectorFailed] = React.useState(false);
  const vectorTokenRef = React.useRef<string | null>(null);
  const [refining, setRefining] = React.useState(false);
  const [liveBbox, setLiveBbox] = React.useState<
    [number, number, number, number] | null
  >(null);
  const requestKey = React.useId();
  const [path, setPath] = React.useState(initialDrawingPath ?? "");
  const [panel, setPanel] = React.useState<ViewerPanel | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState("");
  const revision = React.useRef(0);
  const published = React.useRef<PreviewArtifact | null>(null);
  const [renderer, setRenderer] = React.useState<"webgl2" | "raster">("raster");

  const releaseVector = React.useCallback(
    (token: string | null) => {
      if (token && api)
        void api.viewerQuery({ kind: "closeVector", token }).catch(() => {});
    },
    [api],
  );

  React.useEffect(
    () => () => {
      releaseVector(vectorTokenRef.current);
      vectorTokenRef.current = null;
    },
    [releaseVector],
  );

  const tools = useViewerTools(
    baseArtifact,
    api,
    panel,
    t.sidebar.general,
    externalRevision,
    sessionId,
    activeLedger ?? baseArtifact?.ledger ?? null,
  );
  const { setFocus, pendingFocus, triggerPing } = tools;

  const openSession = React.useCallback(
    async (
      input: OpenDrawingSessionInput,
      focus?: SearchMatch,
      preferRaster = false,
      keepPanel = false,
    ) => {
      if (!api) return;
      const request = ++revision.current;
      if (!focus && !keepPanel) setPanel(null);
      setBusy(true);
      setError("");
      setNote("");
      try {
        const desc = await api.openDrawingSession({
          ...input,
          ...(sessionId ? { sessionId } : {}),
          preferRaster: preferRaster || !webgl2Available(),
        });
        if (
          request !== revision.current ||
          (focus && focus !== pendingFocus.current)
        ) {
          if (desc.vector.supported) releaseVector(desc.vector.token);
          return;
        }
        const prevToken = vectorTokenRef.current;
        if (desc.vector.supported && webgl2Available() && !preferRaster) {
          vectorTokenRef.current = desc.vector.token;
          setVectorFailed(false);
          setVectorScene({
            token: desc.vector.token,
            route: desc.vector.route,
            meta: desc.vector.meta,
            api,
          });
        } else {
          vectorTokenRef.current = null;
          setVectorScene(null);
        }
        if (prevToken && prevToken !== vectorTokenRef.current)
          releaseVector(prevToken);
        setActiveLedger(desc.ledger);
        const nextArtifact = descriptorToPreviewArtifact(desc);
        if (input.marks) nextArtifact.marks = input.marks;
        if (input.bbox) nextArtifact.bbox = input.bbox;
        if (
          baseArtifactRef.current?.unlockedLayers?.length &&
          baseArtifactRef.current.sourceDrawing === nextArtifact.sourceDrawing
        ) {
          nextArtifact.unlockedLayers = baseArtifactRef.current.unlockedLayers;
        }
        setBaseArtifact(nextArtifact);
        setExternalRevision((n) => n + 1);
        if (focus) {
          setFocus((prev) => ({
            bounds: focus.bounds,
            token: (prev?.token ?? 0) + 1,
          }));
          triggerPing(boundsCenter(focus.bounds));
        }
        if (!initialDrawingPath && explicit === undefined) {
          published.current = nextArtifact;
          emitActivePreviewArtifact(nextArtifact, sessionId);
          published.current = null;
        }
      } catch (err) {
        if (request === revision.current) {
          setError(messageOf(err));
        }
      } finally {
        if (request === revision.current) setBusy(false);
      }
    },
    [
      api,
      explicit,
      initialDrawingPath,
      pendingFocus,
      releaseVector,
      sessionId,
      setFocus,
      triggerPing,
    ],
  );

  const handleBridgeCommand = React.useCallback(
    (cmd: ViewerBridgeCommand) => {
      const currentFile = baseArtifact?.sourceDrawing ?? baseArtifact?.filePath;
      const layoutChanged =
        cmd.layout !== undefined && cmd.layout !== baseArtifact?.layout;
      const sheetChanged =
        cmd.sheet !== undefined &&
        cmd.sheet !== (baseArtifact?.activeSheet ?? null);
      if (
        !baseArtifact ||
        currentFile !== cmd.filePath ||
        layoutChanged ||
        sheetChanged
      ) {
        setPath(cmd.filePath);
        void openSession({
          path: cmd.filePath,
          layout: cmd.layout,
          sheet: cmd.sheet ?? undefined,
          bbox: cmd.bbox ?? undefined,
          theme: cmd.theme,
          hideLayers: cmd.hideLayers,
          dimLayers: cmd.dimLayers,
          marks: cmd.marks,
          highlightHandle: cmd.highlightHandle ?? undefined,
        });
        return;
      }
      setBaseArtifact((prev) => applyBridgeCommandToArtifact(prev, cmd));
      if (cmd.marks !== undefined) setExternalRevision((n) => n + 1);
      const box = resolveBridgeCommandFocusBounds(cmd);
      if (box) {
        setFocus((prev) => ({ bounds: box, token: (prev?.token ?? 0) + 1 }));
        triggerPing(boundsCenter(box));
      }
    },
    [baseArtifact, openSession, setFocus, triggerPing],
  );

  const { hibernated } = useViewerSync(
    api,
    sessionId,
    baseArtifact,
    liveBbox,
    {
      visible,
      hydrating,
      hibernateDelayMs: params.hibernateDelayMs,
      tabSignal: params.tabSignal,
      subscribeReconnect: params.subscribeReconnect,
      onBridgeCommand: api ? handleBridgeCommand : undefined,
    },
    tools.marks,
    tools.syncedMeasurements,
    tools.selectedHandles,
    tools.selectedEntities,
  );

  const openSessionBasic = React.useCallback(
    (inp: OpenDrawingSessionInput) => openSession(inp),
    [openSession],
  );

  useSessionHydration({
    api,
    explicit,
    initialDrawingPath,
    sessionId,
    revision,
    published,
    openSession: openSessionBasic,
    setHydrating,
    setBaseArtifact,
    setActiveLedger,
    setExternalRevision,
    setLiveBbox,
    setRefining,
    setBusy,
    setError,
    setPanel,
    setNote,
    setPath,
  });

  React.useEffect(() => {
    if (!copied && !note) return;
    const timer = setTimeout(() => {
      setCopied(false);
      setNote("");
    }, 2500);
    return () => clearTimeout(timer);
  }, [copied, note]);

  const layerPersistTimerRef = React.useRef<
    ReturnType<typeof setTimeout> | undefined
  >(undefined);
  React.useEffect(() => () => clearTimeout(layerPersistTimerRef.current), []);

  const update = React.useCallback(
    (changes: StyleChangesInput, focus?: SearchMatch, persistLedger = true) => {
      const currentBase = baseArtifactRef.current;
      if (!currentBase?.sourceDrawing) return;
      const sourcePath = currentBase.sourceDrawing;
      if (
        persistLedger &&
        (changes.hideLayers !== undefined || changes.dimLayers !== undefined)
      ) {
        const nextHidden = changes.hideLayers ?? currentBase.hiddenLayers ?? [];
        const nextDimmed = changes.dimLayers ?? currentBase.dimmedLayers ?? [];
        clearTimeout(layerPersistTimerRef.current);
        layerPersistTimerRef.current = setTimeout(() => {
          void api
            ?.mutateLedger({
              path: sourcePath,
              ...(sessionId ? { sessionId } : {}),
              author: "human",
              layerOverrides: { hidden: nextHidden, dimmed: nextDimmed },
            })
            .catch(() => {});
        }, 320);
      }
      const styleOnly = isStyleOnlyChanges(changes);
      const optimistic = !focus
        ? applyWebglStyleChanges(currentBase, changes)
        : null;
      if (optimistic) {
        baseArtifactRef.current = optimistic;
        setBaseArtifact(optimistic);
        if (renderer === "webgl2") {
          setBusy(false);
          if (!initialDrawingPath && explicit === undefined) {
            published.current = optimistic;
            emitActivePreviewArtifact(optimistic, sessionId);
            published.current = null;
          }
          return;
        }
      }
      const { unlockLayers: _unlockLayers, ...openChanges } = changes;
      void openSession(
        buildOpenSessionUpdateInput(
          optimistic ?? currentBase,
          sessionId,
          openChanges,
        ),
        focus,
        vectorFailed,
        styleOnly,
      );
    },
    [
      api,
      baseArtifact,
      explicit,
      initialDrawingPath,
      openSession,
      renderer,
      sessionId,
      vectorFailed,
    ],
  );

  const updateStyle = React.useCallback(
    (changes: StyleChangesInput, persist = true) =>
      update(changes, undefined, persist),
    [update],
  );

  const spotlight = useLedgerSpotlight({
    api,
    sessionId,
    baseArtifact,
    activeLedger,
    setActiveLedger,
    tools,
    busy,
    t,
    updateStyle,
    openSession: openSessionBasic,
    setNote,
    setError,
  });

  const requestDetail = React.useCallback(
    async (detail: DetailRequest): Promise<RefineDetailSurfaceInput | null> => {
      if (!api || !baseArtifact?.sourceDrawing) return null;
      return fetchRasterViewportDetail(
        api,
        baseArtifact,
        detail,
        tools.marks,
        requestKey,
      );
    },
    [api, baseArtifact, requestKey, tools.marks],
  );

  const assetDesc: AssetTokenDescriptor | null = baseArtifact?.assetToken
    ? {
        token: baseArtifact.assetToken,
        route: baseArtifact.assetRoute ?? null,
        mediaType: "image/png",
      }
    : null;
  const rasterUrl = useAssetObjectUrl(api, assetDesc, baseArtifact?.assetUrl);
  const activeVector =
    !vectorFailed &&
    baseArtifact?.kind === "render" &&
    !(spotlight.diffMode === "overlay" && spotlight.diffOverlayUrl)
      ? vectorScene
      : null;
  const onVectorFailed = () => {
    setVectorFailed(true);
    setVectorScene(null);
    if (baseArtifact?.sourceDrawing && !rasterUrl) {
      void openSession(
        buildOpenSessionUpdateInput(baseArtifact, sessionId, {}),
        undefined,
        true,
      );
    }
  };

  return {
    baseArtifact,
    tools,
    hibernated,
    rasterUrl:
      spotlight.diffMode === "overlay" && spotlight.diffOverlayUrl
        ? spotlight.diffOverlayUrl
        : rasterUrl,
    activeVector,
    refining,
    setRefining,
    setLiveBbox,
    path,
    setPath,
    panel,
    setPanel,
    busy,
    copied,
    setCopied,
    note,
    setNote,
    error,
    setError,
    setRenderer,
    openSession,
    update,
    requestDetail,
    onVectorFailed,
    ...spotlight,
  };
}
