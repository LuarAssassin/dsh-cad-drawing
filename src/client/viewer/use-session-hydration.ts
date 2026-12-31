import type {
  DrawingLedger,
  MiaotuRpcApi,
  OpenDrawingSessionInput,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { ViewerPanel } from "./use-viewer-tools.ts";
import * as React from "react";
import {
  getActivePreviewArtifact,
  subscribeActivePreviewArtifact,
} from "../shell/preview-bus.ts";
import { messageOf, sameDrawingTarget } from "./session-helpers.ts";
import { restoreSessionViewer } from "./use-viewer-sync.ts";

export function useSessionHydration(options: {
  api?: MiaotuRpcApi | null;
  explicit?: PreviewArtifact | null;
  initialDrawingPath?: string;
  sessionId?: string;
  revision: React.MutableRefObject<number>;
  published: React.MutableRefObject<PreviewArtifact | null>;
  openSession: (input: OpenDrawingSessionInput) => Promise<void>;
  setHydrating: (next: boolean) => void;
  setBaseArtifact: (next: PreviewArtifact | null) => void;
  setActiveLedger: (next: DrawingLedger | null) => void;
  setExternalRevision: React.Dispatch<React.SetStateAction<number>>;
  setLiveBbox: (next: [number, number, number, number] | null) => void;
  setRefining: (next: boolean) => void;
  setBusy: (next: boolean) => void;
  setError: (next: string) => void;
  setPanel: (next: ViewerPanel | null) => void;
  setNote: (next: string) => void;
  setPath: (next: string) => void;
}): void {
  const {
    api,
    explicit,
    initialDrawingPath,
    sessionId,
    revision,
    published,
    openSession,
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
  } = options;

  React.useEffect(() => {
    const request = ++revision.current;
    const accept = (next: PreviewArtifact | null) => {
      if (next && next === published.current) return;
      if (
        next?.kind === "render" &&
        api &&
        !next.assetUrl &&
        !next.assetToken &&
        (next.sourceDrawing || next.filePath)
      ) {
        const target = next.sourceDrawing ?? next.filePath;
        setPath(target);
        void openSession({
          path: target,
          layout: next.layout,
          sheet: next.activeSheet ?? undefined,
          bbox: next.bbox,
          theme: next.theme,
          hideLayers: next.hiddenLayers,
          dimLayers: next.dimmedLayers,
          marks: next.marks,
          highlightHandle: next.highlightHandle,
        });
        return;
      }
      revision.current++;
      setHydrating(false);
      setBaseArtifact(next);
      setActiveLedger(next?.ledger ?? null);
      setExternalRevision((n) => n + 1);
      setLiveBbox(null);
      setRefining(false);
      setBusy(false);
      setError("");
      setPanel(null);
      setNote("");
    };
    let unsubscribe: (() => void) | undefined;
    if (initialDrawingPath) {
      setPath(initialDrawingPath);
      unsubscribe = subscribeActivePreviewArtifact((next) => {
        if (!next || next === published.current) return;
        const nextSource = next.sourceDrawing ?? next.filePath;
        if (sameDrawingTarget(nextSource, initialDrawingPath)) {
          accept(next);
        }
      }, sessionId);
      const cached = getActivePreviewArtifact(sessionId);
      const cachedSource = cached?.sourceDrawing ?? cached?.filePath;
      if (cached && sameDrawingTarget(cachedSource, initialDrawingPath)) {
        setHydrating(false);
        accept(cached);
      } else if (api) {
        setHydrating(true);
        void restoreSessionViewer(api, sessionId)
          .then(({ reopenInput }) => {
            if (request !== revision.current) return;
            setHydrating(false);
            if (
              reopenInput &&
              sameDrawingTarget(reopenInput.path, initialDrawingPath)
            ) {
              void openSession({ ...reopenInput, path: initialDrawingPath });
            } else {
              void openSession({ path: initialDrawingPath });
            }
          })
          .catch(() => {
            if (request === revision.current) {
              setHydrating(false);
              void openSession({ path: initialDrawingPath });
            }
          });
      } else {
        setHydrating(false);
      }
    } else if (explicit !== undefined) {
      accept(explicit);
    } else {
      unsubscribe = subscribeActivePreviewArtifact(accept, sessionId);
      const cached = getActivePreviewArtifact(sessionId);
      if (cached) {
        setHydrating(false);
        accept(cached);
      } else if (api) {
        setHydrating(true);
        void restoreSessionViewer(api, sessionId)
          .then(({ reopenInput }) => {
            if (request !== revision.current) return;
            setHydrating(false);
            if (reopenInput) void openSession(reopenInput);
          })
          .catch((err) => {
            if (request === revision.current) {
              setHydrating(false);
              setError(messageOf(err));
            }
          });
      } else setHydrating(false);
    }
    return () => {
      revision.current++;
      unsubscribe?.();
    };
  }, [
    api,
    explicit,
    initialDrawingPath,
    openSession,
    published,
    revision,
    sessionId,
    setActiveLedger,
    setBaseArtifact,
    setBusy,
    setError,
    setExternalRevision,
    setHydrating,
    setLiveBbox,
    setNote,
    setPanel,
    setPath,
    setRefining,
  ]);
}
