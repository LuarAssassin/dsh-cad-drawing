import type { Point, SnapHit, ViewerMarkup } from "../shared/types.ts";
import type { ViewportSize, WorldCamera } from "../shared/viewport-camera.ts";
import type { ViewerTools } from "./use-viewer-tools.ts";
import * as React from "react";
import { screenToWorld } from "../shared/viewer-tools.ts";
import { fitCameraToBounds } from "../shared/viewport-camera.ts";

type Pointer = React.PointerEvent<HTMLDivElement>;
export function useCanvasTools(
  tools: ViewerTools | undefined,
  camera: WorldCamera | null,
  bounds: Parameters<typeof fitCameraToBounds>[0],
  size: ViewportSize,
) {
  const [draft, setDraft] = React.useState<ViewerMarkup>();
  const [snap, setSnap] = React.useState<SnapHit>();
  const start = React.useRef<{ point: Point; id: number } | undefined>(
    undefined,
  );
  const generation = React.useRef(0);
  const pending = React.useRef<Promise<void>>(Promise.resolve());
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const query = tools?.querySnap;
  const enabled = tools?.measuring || tools?.annotating;
  const setHover = tools?.setHover;
  const current = React.useRef(tools);
  React.useLayoutEffect(() => {
    current.current = tools;
  });
  const leave = React.useCallback(() => {
    generation.current++;
    clearTimeout(timer.current);
    setSnap(undefined);
    setHover?.(undefined);
  }, [setHover]);
  function cancel() {
    start.current = undefined;
    setDraft(undefined);
  }
  const session = React.useRef(0);
  React.useLayoutEffect(() => {
    cancel();
    leave();
    return () => {
      clearTimeout(timer.current);
      generation.current++;
      session.current++;
    };
  }, [query, tools?.mode, leave]);
  React.useEffect(() => {
    leave();
  }, [camera, size, leave]);
  function locate(event: Pointer) {
    const rect = event.currentTarget.getBoundingClientRect();
    const cam = camera ?? fitCameraToBounds(bounds, rect);
    const point = screenToWorld(
      cam,
      rect,
      event.clientX - rect.left,
      event.clientY - rect.top,
    );
    return { point, scale: cam.pxPerWorld };
  }
  function down(event: Pointer) {
    if (!enabled || event.button !== 0 || event.shiftKey || event.altKey)
      return false;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { point: locate(event).point, id: event.pointerId };
    return true;
  }
  function move(event: Pointer) {
    if (!tools || !enabled) return;
    const { point, scale } = locate(event);
    if (tools.measuring) {
      const id = ++generation.current;
      clearTimeout(timer.current);
      setSnap(undefined);
      tools.setHover(point);
      if (query)
        timer.current = setTimeout(async () => {
          const hit = await query(point, 12 / scale);
          if (id !== generation.current || !hit) return;
          setSnap(hit);
          setHover?.([hit.x, hit.y]);
        }, 30);
    } else if (start.current?.id === event.pointerId && tools.mark !== "text") {
      setDraft({ kind: tools.mark, a: start.current.point, b: point });
    }
  }
  function up(event: Pointer) {
    const anchor = start.current;
    if (!tools || !anchor || anchor.id !== event.pointerId) return;
    const a = anchor.point;
    const { point: b, scale } = locate(event);
    cancel();
    if (tools.measuring) {
      leave();
      if (!query) {
        tools.addPoint(b);
        return;
      }
      const token = session.current;
      const id = tools.draftId.current;
      const hit = query(b, 12 / scale);
      pending.current = pending.current.then(async () => {
        const match = await hit;
        if (token === session.current && id === tools.draftId.current)
          current.current?.addPoint(match ? [match.x, match.y] : b);
      });
    } else if (tools.annotating) {
      const kind = tools.mark;
      if (kind === "text") {
        const text = tools.text.trim();
        if (text)
          tools.setMarks((prev) => [
            ...prev,
            { kind, a: b, height: 18 / scale, text },
          ]);
      } else if (
        kind === "arrow"
          ? a[0] !== b[0] || a[1] !== b[1]
          : a[0] !== b[0] && a[1] !== b[1]
      ) {
        tools.setMarks((prev) => [...prev, { kind, a, b }]);
      }
    }
  }
  function finish() {
    if (tools?.measuring && tools.kind !== "distance") {
      const token = session.current;
      void pending.current.then(() => {
        if (token === session.current) tools.finish();
      });
    }
  }
  return { down, move, up, cancel, finish, leave, snap, draft, enabled };
}
