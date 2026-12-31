import type { VectorScene } from "../vector/vector-loader.ts";
import type { VectorInput } from "../vector/vector-viewport.ts";
import * as React from "react";
import { VectorViewport } from "../vector/vector-viewport.ts";

interface SurfaceProps extends VectorInput {
  scene: VectorScene;
  visible: boolean;
  hibernated?: boolean;
  onReady: () => void;
  onFailed: (reason: string) => void;
}

export function VectorSurface({
  scene,
  visible,
  hibernated = false,
  onReady,
  onFailed,
  ...input
}: SurfaceProps) {
  const host = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<VectorViewport | null>(null);
  const callbacks = React.useRef({ onReady, onFailed });
  React.useLayoutEffect(() => {
    callbacks.current = { onReady, onFailed };
  });
  React.useLayoutEffect(() => {
    const target = host.current;
    if (!target) return;
    let viewport: VectorViewport;
    try {
      viewport = new VectorViewport(target, scene, {
        onReady: () => callbacks.current.onReady(),
        onFailed: (reason) => callbacks.current.onFailed(reason),
      });
    } catch (err) {
      callbacks.current.onFailed(
        err instanceof Error ? err.message : String(err),
      );
      return;
    }
    engine.current = viewport;
    return () => {
      engine.current = null;
      viewport.dispose();
    };
  }, [scene]);
  React.useLayoutEffect(() => {
    engine.current?.setHibernated(hibernated);
  }, [scene, hibernated]);
  const { camera, size, clip, theme, hidden, dimmed, unlocked } = input;
  React.useLayoutEffect(() => {
    engine.current?.update({
      camera,
      size,
      clip,
      theme,
      hidden,
      dimmed,
      unlocked,
    });
  }, [scene, camera, size, clip, theme, hidden, dimmed, unlocked, hibernated]);
  return (
    <div
      ref={host}
      className="mt-gl-host"
      style={{ visibility: visible ? "visible" : "hidden" }}
      data-testid="miaotu-surface-webgl2"
      aria-hidden="true"
    />
  );
}
