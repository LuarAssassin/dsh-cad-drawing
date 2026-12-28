import type { PreviewArtifact } from "../shared/types.ts";

type PreviewListener = (artifact: PreviewArtifact | null) => void;

let activePreview: PreviewArtifact | null = null;
const listeners = new Set<PreviewListener>();

export function getActivePreviewArtifact(): PreviewArtifact | null {
  return activePreview;
}

export function emitActivePreviewArtifact(
  artifact: PreviewArtifact | null,
): void {
  activePreview = artifact;
  for (const listener of listeners) {
    listener(artifact);
  }
}

export function subscribeActivePreviewArtifact(
  listener: PreviewListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
