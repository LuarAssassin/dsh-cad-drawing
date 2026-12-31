import type { PreviewArtifact } from "../../shared/types.ts";

type PreviewListener = (artifact: PreviewArtifact | null) => void;

const DEFAULT_SESSION_KEY = "__default__";
const activeBySession = new Map<string, PreviewArtifact | null>();
const listenersBySession = new Map<string, Set<PreviewListener>>();

function sessionKey(sessionId?: string): string {
  const clean = sessionId?.trim();
  return clean || DEFAULT_SESSION_KEY;
}

export function getActivePreviewArtifact(
  sessionId?: string,
): PreviewArtifact | null {
  return activeBySession.get(sessionKey(sessionId)) ?? null;
}

export function emitActivePreviewArtifact(
  artifact: PreviewArtifact | null,
  sessionId?: string,
): void {
  const key = sessionKey(sessionId);
  activeBySession.set(key, artifact);
  const set = listenersBySession.get(key);
  if (!set) return;
  for (const listener of set) {
    listener(artifact);
  }
}

export function subscribeActivePreviewArtifact(
  listener: PreviewListener,
  sessionId?: string,
): () => void {
  const key = sessionKey(sessionId);
  let set = listenersBySession.get(key);
  if (!set) {
    set = new Set();
    listenersBySession.set(key, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      listenersBySession.delete(key);
    }
  };
}

export function clearActivePreviewArtifacts(): void {
  activeBySession.clear();
}
