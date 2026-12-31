import type { Bounds } from "../../shared/cli-types.ts";
import type {
  AssetTokenDescriptor,
  MiaotuRpcApi,
  OpenDrawingSessionInput,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { LocaleBundle } from "../shell/i18n.ts";
import type { DiffViewMode } from "./diff-restore-bar.tsx";
import type { ViewerTools } from "./use-viewer-tools.ts";
import * as React from "react";
import { useAssetObjectUrl } from "../shell/asset-url.ts";
import { messageOf } from "./session-helpers.ts";
import { boundsCenter } from "./use-viewer-tools.ts";

export function useDiffRestore(options: {
  api?: MiaotuRpcApi | null;
  sessionId?: string;
  baseArtifact: PreviewArtifact | null;
  tools: ViewerTools;
  busy: boolean;
  t: LocaleBundle;
  openSession: (input: OpenDrawingSessionInput) => Promise<void>;
  setNote: (msg: string) => void;
  setError: (msg: string) => void;
}) {
  const {
    api,
    sessionId,
    baseArtifact,
    tools,
    busy,
    t,
    openSession,
    setNote,
    setError,
  } = options;

  const [showBusyShimmer, setShowBusyShimmer] = React.useState(false);
  const [diffBarOpen, setDiffBarOpen] = React.useState(false);
  const [diffMode, setDiffMode] = React.useState<DiffViewMode>("current");
  const [diffHotspots, setDiffHotspots] = React.useState<Bounds[]>([]);
  const [activeHotspotIndex, setActiveHotspotIndex] = React.useState(0);
  const [diffOverlayAsset, setDiffOverlayAsset] =
    React.useState<AssetTokenDescriptor | null>(null);
  const [diffBusy, setDiffBusy] = React.useState(false);
  const mainDrawingPathRef = React.useRef<string | null>(null);

  const diffOverlayUrl = useAssetObjectUrl(api, diffOverlayAsset);

  React.useEffect(() => {
    if (!busy) {
      setShowBusyShimmer(false);
      return;
    }
    const timer = setTimeout(setShowBusyShimmer, 150, true);
    return () => clearTimeout(timer);
  }, [busy]);

  const drawingIdentity = `${baseArtifact?.sourceDrawing ?? baseArtifact?.filePath ?? ""}:${baseArtifact?.layout ?? ""}`;
  React.useEffect(() => {
    if (baseArtifact?.hasOriginalBackup) {
      mainDrawingPathRef.current =
        baseArtifact.sourceDrawing ?? baseArtifact.filePath;
      setDiffBarOpen(true);
      setDiffMode("current");
      setDiffHotspots(baseArtifact.diffHotspots ?? []);
      setActiveHotspotIndex(0);
      setDiffOverlayAsset(null);
    } else if (baseArtifact?.kind === "diff") {
      setDiffBarOpen(true);
      setDiffMode("overlay");
      setDiffHotspots(baseArtifact.diffHotspots ?? []);
      setActiveHotspotIndex(0);
    } else if (diffMode !== "original") {
      setDiffBarOpen(false);
      setDiffMode("current");
      setDiffHotspots([]);
      setDiffOverlayAsset(null);
    }
  }, [drawingIdentity, baseArtifact?.hasOriginalBackup, baseArtifact?.kind]);

  const handleDiffModeChange = React.useCallback(
    (nextMode: DiffViewMode) => {
      if (!baseArtifact) return;
      const primaryPath =
        mainDrawingPathRef.current ??
        baseArtifact.sourceDrawing ??
        baseArtifact.filePath;
      setDiffMode(nextMode);
      if (nextMode === "current") {
        setDiffOverlayAsset(null);
        if (
          api &&
          primaryPath &&
          baseArtifact.sourceDrawing &&
          baseArtifact.sourceDrawing !== primaryPath
        ) {
          void openSession({
            path: primaryPath,
            layout: baseArtifact.layout,
            theme: baseArtifact.theme,
          });
        }
        return;
      }
      if (nextMode === "original") {
        setDiffOverlayAsset(null);
        if (api && baseArtifact.originalBackupPath) {
          mainDrawingPathRef.current = primaryPath;
          void openSession({
            path: baseArtifact.originalBackupPath,
            layout: baseArtifact.layout,
            theme: baseArtifact.theme,
          });
        }
        return;
      }
      if (
        nextMode === "overlay" &&
        api &&
        primaryPath &&
        baseArtifact.kind !== "diff"
      ) {
        setDiffBusy(true);
        void api
          .viewerQuery({
            kind: "diffBackup",
            path: primaryPath,
            ...(sessionId ? { sessionId } : {}),
            layout: baseArtifact.layout,
            theme: baseArtifact.theme,
          })
          .then((res) => {
            if (res.kind !== "diffBackup") return;
            setDiffHotspots(res.hotspots);
            setActiveHotspotIndex(0);
            setDiffOverlayAsset(res.diffAsset);
            if (res.hotspots[0]) {
              tools.setFocus((prev) => ({
                bounds: res.hotspots[0]!,
                token: (prev?.token ?? 0) + 1,
              }));
              tools.triggerPing(boundsCenter(res.hotspots[0]!), "#FB7185");
            }
          })
          .catch((err) => setError(messageOf(err)))
          .finally(() => setDiffBusy(false));
      }
    },
    [api, baseArtifact, openSession, sessionId, setError, tools],
  );

  const stepDiffHotspot = React.useCallback(
    (delta: -1 | 1) => {
      if (diffHotspots.length === 0) return;
      const next =
        (activeHotspotIndex + delta + diffHotspots.length) %
        diffHotspots.length;
      setActiveHotspotIndex(next);
      const target = diffHotspots[next];
      if (target) {
        tools.setFocus((prev) => ({
          bounds: target,
          token: (prev?.token ?? 0) + 1,
        }));
        tools.triggerPing(boundsCenter(target), "#FB7185");
      }
    },
    [activeHotspotIndex, diffHotspots, tools],
  );

  const handleRestoreOriginalBackup = React.useCallback(() => {
    const targetPath =
      mainDrawingPathRef.current ??
      baseArtifact?.sourceDrawing ??
      baseArtifact?.filePath;
    if (!api || !targetPath) return;
    setDiffBusy(true);
    void api
      .viewerQuery({
        kind: "restoreBackup",
        path: targetPath,
        ...(sessionId ? { sessionId } : {}),
      })
      .then(async (res) => {
        if (res.kind !== "restoreBackup" || !res.restored) return;
        setDiffMode("current");
        setDiffBarOpen(false);
        setDiffOverlayAsset(null);
        setDiffHotspots([]);
        await openSession({
          path: res.drawingPath,
          layout: baseArtifact?.layout,
          theme: baseArtifact?.theme,
        });
        setNote(t.sidebar.restoredNote);
        if (baseArtifact?.viewportBounds) {
          tools.triggerPing(
            boundsCenter(baseArtifact.viewportBounds),
            "#539CFA",
          );
        }
      })
      .catch((err) => setError(messageOf(err)))
      .finally(() => setDiffBusy(false));
  }, [
    api,
    baseArtifact,
    openSession,
    sessionId,
    setError,
    setNote,
    t.sidebar.restoredNote,
    tools,
  ]);

  return {
    showBusyShimmer,
    diffBarOpen,
    setDiffBarOpen,
    diffMode,
    diffHotspots,
    activeHotspotIndex,
    diffOverlayUrl,
    diffBusy,
    handleDiffModeChange,
    stepDiffHotspot,
    handleRestoreOriginalBackup,
  };
}
