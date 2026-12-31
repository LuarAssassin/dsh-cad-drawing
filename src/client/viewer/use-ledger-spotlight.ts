import type { Bounds } from "../../shared/cli-types.ts";
import type {
  AuditIssueStatus,
  DrawingLedger,
  LedgerAuditIssue,
  LedgerTakeoffItem,
  MiaotuRpcApi,
  OpenDrawingSessionInput,
  PreviewArtifact,
  ViewerMarkup,
} from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { LayerLiveChanges } from "./panel-layers.tsx";
import type { ViewerTools } from "./use-viewer-tools.ts";
import type { StyleChangesInput } from "./viewer-sync-payload.ts";
import * as React from "react";
import { messageOf } from "./session-helpers.ts";
import { useDiffRestore } from "./use-diff-restore.ts";
import { boundsCenter } from "./use-viewer-tools.ts";

interface PreLayerSnapshot {
  hideLayers: string[];
  dimLayers: string[];
  unlockLayers: string[];
}

export function useLedgerSpotlight(options: {
  api?: MiaotuRpcApi | null;
  sessionId?: string;
  baseArtifact: PreviewArtifact | null;
  activeLedger: DrawingLedger | null;
  setActiveLedger: React.Dispatch<React.SetStateAction<DrawingLedger | null>>;
  tools: ViewerTools;
  busy: boolean;
  t: LocaleBundle;
  updateStyle: (changes: StyleChangesInput, persistLedger?: boolean) => void;
  openSession: (input: OpenDrawingSessionInput) => Promise<void>;
  setNote: (msg: string) => void;
  setError: (msg: string) => void;
}) {
  const {
    api,
    sessionId,
    baseArtifact,
    activeLedger,
    setActiveLedger,
    tools,
    busy,
    t,
    updateStyle,
    openSession,
    setNote,
    setError,
  } = options;

  const [soloLayer, setSoloLayer] = React.useState<string | null>(null);
  const preSoloRef = React.useRef<PreLayerSnapshot | null>(null);
  const preTakeoffDimRef = React.useRef<string[] | null>(null);
  const [activeTakeoffId, setActiveTakeoffId] = React.useState<string | null>(
    null,
  );
  const [activeAuditId, setActiveAuditId] = React.useState<string | null>(null);

  const diff = useDiffRestore({
    api,
    sessionId,
    baseArtifact,
    tools,
    busy,
    t,
    openSession,
    setNote,
    setError,
  });

  const drawingIdentity = `${baseArtifact?.sourceDrawing ?? baseArtifact?.filePath ?? ""}:${baseArtifact?.layout ?? ""}`;
  React.useEffect(() => {
    setSoloLayer(null);
    preSoloRef.current = null;
    preTakeoffDimRef.current = null;
    setActiveTakeoffId(null);
    setActiveAuditId(null);
  }, [drawingIdentity]);

  const clearSpotlight = React.useCallback(() => {
    setActiveTakeoffId(null);
    setActiveAuditId(null);
    tools.setSpotlightEntities([]);
    tools.setSpotlightColor(undefined);
    tools.setAuditBadge(null);
    if (preTakeoffDimRef.current !== null && baseArtifact) {
      const restoreDim = preTakeoffDimRef.current;
      preTakeoffDimRef.current = null;
      updateStyle({ dimLayers: restoreDim }, false);
    }
  }, [baseArtifact, tools, updateStyle]);

  const handleSoloLayer = React.useCallback(
    (targetLayer: string | null) => {
      if (!baseArtifact) return;
      if (!targetLayer || soloLayer === targetLayer) {
        const snap = preSoloRef.current;
        preSoloRef.current = null;
        setSoloLayer(null);
        if (snap) {
          updateStyle(snap, false);
        }
        return;
      }
      if (!preSoloRef.current) {
        preSoloRef.current = {
          hideLayers: baseArtifact.hiddenLayers ?? [],
          dimLayers: baseArtifact.dimmedLayers ?? [],
          unlockLayers: baseArtifact.unlockedLayers ?? [],
        };
      }
      setSoloLayer(targetLayer);
      const baseHidden = new Set(
        (preSoloRef.current.hideLayers ?? []).filter((l) => l !== targetLayer),
      );
      const othersToDim = (baseArtifact.layers ?? [])
        .map((l) => l.name)
        .filter((name) => name !== targetLayer && !baseHidden.has(name));
      const targetMeta = baseArtifact.layers?.find(
        (l) => l.name === targetLayer,
      );
      const nextUnlock = new Set(preSoloRef.current.unlockLayers);
      if (targetMeta && !targetMeta.visible) {
        nextUnlock.add(targetLayer);
      }
      updateStyle(
        {
          hideLayers: [...baseHidden],
          dimLayers: othersToDim,
          unlockLayers: [...nextUnlock],
        },
        false,
      );
    },
    [baseArtifact, soloLayer, updateStyle],
  );

  const handleHideSingleLayer = React.useCallback(
    (layerName: string) => {
      if (!baseArtifact) return;
      const nextHidden = [
        ...new Set([...(baseArtifact.hiddenLayers ?? []), layerName]),
      ];
      const nextDimmed = (baseArtifact.dimmedLayers ?? []).filter(
        (l) => l !== layerName,
      );
      const nextUnlocked = (baseArtifact.unlockedLayers ?? []).filter(
        (l) => l !== layerName,
      );
      tools.clearSelection();
      updateStyle(
        {
          hideLayers: nextHidden,
          dimLayers: nextDimmed,
          unlockLayers: nextUnlocked,
        },
        true,
      );
    },
    [baseArtifact, tools, updateStyle],
  );

  const handleLiveLayerChanges = React.useCallback(
    (changes: LayerLiveChanges) => {
      setSoloLayer(null);
      preSoloRef.current = null;
      preTakeoffDimRef.current = null;
      updateStyle(changes, true);
    },
    [updateStyle],
  );

  const isPaper = baseArtifact?.theme === "light";

  const selectTakeoffItem = React.useCallback(
    (item: LedgerTakeoffItem | null) => {
      if (!item || !baseArtifact?.sourceDrawing) {
        clearSpotlight();
        return;
      }
      setActiveTakeoffId(item.id);
      setActiveAuditId(null);
      tools.setAuditBadge(null);
      const color = item.verifiedByHuman
        ? isPaper
          ? "#2563EB"
          : "#38BDF8"
        : isPaper
          ? "#D97706"
          : "#FBBF24";
      tools.setSpotlightColor(color);
      if (preTakeoffDimRef.current === null) {
        preTakeoffDimRef.current = baseArtifact.dimmedLayers ?? [];
      }
      if (!api || item.sourceHandles.length === 0) return;
      void api
        .viewerQuery({
          kind: "pick",
          path: baseArtifact.sourceDrawing,
          layout: baseArtifact.layout,
          handles: item.sourceHandles.slice(0, 200),
          limit: 200,
        })
        .then((res) => {
          if (res.kind !== "pick") return;
          tools.setSpotlightEntities(res.entities);
          const sourceLayers = new Set(res.entities.map((e) => e.layer));
          if (sourceLayers.size > 0 && baseArtifact.layers?.length) {
            const dimOthers = baseArtifact.layers
              .map((l) => l.name)
              .filter((n) => !sourceLayers.has(n));
            updateStyle({ dimLayers: dimOthers }, false);
          }
          if (res.aggregateBounds) {
            tools.setFocus((prev) => ({
              bounds: res.aggregateBounds!,
              token: (prev?.token ?? 0) + 1,
            }));
            tools.triggerPing(boundsCenter(res.aggregateBounds), color);
          }
        })
        .catch(() => {});
    },
    [api, baseArtifact, clearSpotlight, isPaper, tools, updateStyle],
  );

  const toggleVerifyTakeoffItem = React.useCallback(
    (item: LedgerTakeoffItem) => {
      const nextVerified = !item.verifiedByHuman;
      setActiveLedger((prev) =>
        prev
          ? {
              ...prev,
              takeoffItems: prev.takeoffItems.map((it) =>
                it.id === item.id
                  ? { ...it, verifiedByHuman: nextVerified }
                  : it,
              ),
            }
          : prev,
      );
      if (activeTakeoffId === item.id) {
        tools.setSpotlightColor(
          nextVerified
            ? isPaper
              ? "#2563EB"
              : "#38BDF8"
            : isPaper
              ? "#D97706"
              : "#FBBF24",
        );
      }
      const targetPath = baseArtifact?.sourceDrawing;
      if (!api || !targetPath) return;
      void api
        .mutateLedger({
          path: targetPath,
          ...(sessionId ? { sessionId } : {}),
          author: "human",
          verifyTakeoffItem: { id: item.id, verified: nextVerified },
        })
        .then((res) => setActiveLedger(res.ledger))
        .catch((err) => setError(messageOf(err)));
    },
    [
      activeTakeoffId,
      api,
      baseArtifact?.sourceDrawing,
      isPaper,
      sessionId,
      setActiveLedger,
      setError,
      tools,
    ],
  );

  const selectAuditIssue = React.useCallback(
    (issue: LedgerAuditIssue | null, index: number) => {
      if (!issue || !baseArtifact) {
        clearSpotlight();
        return;
      }
      setActiveAuditId(issue.id);
      setActiveTakeoffId(null);
      const color =
        issue.severity === "error"
          ? isPaper
            ? "#DB3045"
            : "#FF5C6B"
          : issue.severity === "warning"
            ? isPaper
              ? "#D97706"
              : "#FBBF24"
            : isPaper
              ? "#2563EB"
              : "#38BDF8";
      tools.setSpotlightColor(color);

      if (issue.bbox) {
        const box: Bounds = {
          min_x: issue.bbox[0],
          min_y: issue.bbox[1],
          max_x: issue.bbox[2],
          max_y: issue.bbox[3],
        };
        tools.setSpotlightEntities([]);
        tools.setAuditBadge({
          point: [box.max_x, box.max_y],
          index,
          color,
        });
        tools.setFocus((prev) => ({
          bounds: box,
          token: (prev?.token ?? 0) + 1,
        }));
        tools.triggerPing(boundsCenter(box), color);
        return;
      }

      if (api && baseArtifact.sourceDrawing && issue.handles.length > 0) {
        void api
          .viewerQuery({
            kind: "pick",
            path: baseArtifact.sourceDrawing,
            layout: baseArtifact.layout,
            handles: issue.handles.slice(0, 100),
          })
          .then((res) => {
            if (res.kind !== "pick") return;
            tools.setSpotlightEntities(res.entities);
            if (res.aggregateBounds) {
              tools.setAuditBadge({
                point: [res.aggregateBounds.max_x, res.aggregateBounds.max_y],
                index,
                color,
              });
              tools.setFocus((prev) => ({
                bounds: res.aggregateBounds!,
                token: (prev?.token ?? 0) + 1,
              }));
              tools.triggerPing(boundsCenter(res.aggregateBounds), color);
            }
          })
          .catch(() => {});
      }
    },
    [api, baseArtifact, clearSpotlight, isPaper, tools],
  );

  const ruleAuditIssue = React.useCallback(
    (issue: LedgerAuditIssue, status: AuditIssueStatus) => {
      setActiveLedger((prev) =>
        prev
          ? {
              ...prev,
              auditIssues: prev.auditIssues.map((it) =>
                it.id === issue.id ? { ...it, status } : it,
              ),
            }
          : prev,
      );
      const targetPath = baseArtifact?.sourceDrawing;
      if (!api || !targetPath) return;
      void api
        .mutateLedger({
          path: targetPath,
          ...(sessionId ? { sessionId } : {}),
          author: "human",
          updateAuditIssue: { id: issue.id, status },
        })
        .then((res) => setActiveLedger(res.ledger))
        .catch((err) => setError(messageOf(err)));
    },
    [api, baseArtifact?.sourceDrawing, sessionId, setActiveLedger, setError],
  );

  const focusRedlineMark = React.useCallback(
    (m: ViewerMarkup) => {
      const box: Bounds =
        m.kind === "text"
          ? {
              min_x: m.a[0] - m.height,
              min_y: m.a[1] - m.height,
              max_x: m.a[0] + m.height * 3,
              max_y: m.a[1] + m.height,
            }
          : {
              min_x: Math.min(m.a[0], m.b[0]),
              min_y: Math.min(m.a[1], m.b[1]),
              max_x: Math.max(m.a[0], m.b[0]),
              max_y: Math.max(m.a[1], m.b[1]),
            };
      tools.setFocus((prev) => ({
        bounds: box,
        token: (prev?.token ?? 0) + 1,
      }));
      tools.triggerPing(boundsCenter(box), isPaper ? "#DB3045" : "#FF5C6B");
    },
    [isPaper, tools],
  );

  const effectiveLedger = activeLedger ?? baseArtifact?.ledger ?? null;

  return {
    soloLayer,
    handleSoloLayer,
    handleHideSingleLayer,
    handleLiveLayerChanges,
    effectiveLedger,
    activeTakeoffId,
    selectTakeoffItem,
    toggleVerifyTakeoffItem,
    activeAuditId,
    selectAuditIssue,
    ruleAuditIssue,
    focusRedlineMark,
    clearSpotlight,
    ...diff,
  };
}
