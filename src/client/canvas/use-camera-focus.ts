import type { Bounds } from "../../shared/cli-types.ts";
import type {
  ViewportSize,
  WorldCamera,
} from "../../shared/viewport-camera.ts";
import type { CanvasFocusTarget } from "./canvas-types.ts";
import * as React from "react";
import { focusCameraOnBounds } from "../../shared/viewer-tools.ts";
import { fitCameraToBounds } from "../../shared/viewport-camera.ts";

interface View {
  size: ViewportSize;
  camera: WorldCamera | null;
  delay: number;
}

export function useCameraFocus(
  area: React.RefObject<HTMLDivElement | null>,
  bounds: Bounds,
  focus: CanvasFocusTarget | undefined,
  view: View,
  setView: React.Dispatch<React.SetStateAction<View>>,
  maxScale?: number,
) {
  const frame = React.useRef(0);
  const latest = React.useRef(view);
  const maxScaleRef = React.useRef(maxScale);
  React.useLayoutEffect(() => {
    latest.current = view;
    maxScaleRef.current = maxScale;
  });
  const cancel = React.useCallback(() => {
    if (frame.current) cancelAnimationFrame(frame.current);
  }, []);
  React.useLayoutEffect(() => {
    const rect = area.current?.getBoundingClientRect();
    if (!focus || !rect?.width || !rect.height) return;
    const size = { width: rect.width, height: rect.height };
    const from = latest.current.camera ?? fitCameraToBounds(bounds, size);
    const to = focusCameraOnBounds(
      focus.bounds,
      size,
      bounds,
      3,
      maxScaleRef.current,
    );
    const start = performance.now();
    const animate = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / 240));
      const f = 1 - (1 - p) ** 3;
      const camera = {
        cx: from.cx + (to.cx - from.cx) * f,
        cy: from.cy + (to.cy - from.cy) * f,
        pxPerWorld: from.pxPerWorld * (to.pxPerWorld / from.pxPerWorld) ** f,
      };
      setView({
        camera: p === 1 ? to : camera,
        size,
        delay: p === 1 ? 0 : 180,
      });
      if (p < 1) frame.current = requestAnimationFrame(animate);
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      animate(start + 240);
    else frame.current = requestAnimationFrame(animate);
    return cancel;
  }, [area, bounds, focus, cancel, setView]);
  return cancel;
}
