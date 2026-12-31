import type { WorldBbox } from "../../shared/file-resource.ts";
import type { Point, SnapHit, ViewerMarkup } from "../../shared/types.ts";
import type {
  ViewportSize,
  WorldCamera,
} from "../../shared/viewport-camera.ts";
import type {
  CanvasSelectMarquee,
  CanvasToolsController,
} from "./canvas-types.ts";
import * as React from "react";
import { screenToWorld } from "../../shared/viewer-tools.ts";
import { fitCameraToBounds } from "../../shared/viewport-camera.ts";

type Pointer = React.PointerEvent<HTMLDivElement>;

export function useCanvasTools(
  tools: CanvasToolsController | undefined,
  camera: WorldCamera | null,
  bounds: Parameters<typeof fitCameraToBounds>[0],
  size: ViewportSize,
) {
  const [draft, setDraft] = React.useState<ViewerMarkup>();
  const [marquee, setMarquee] = React.useState<CanvasSelectMarquee>();
  const [snap, setSnap] = React.useState<SnapHit>();
  const start = React.useRef<
    | {
        point: Point;
        screenX: number;
        screenY: number;
        id: number;
        pick: boolean;
        additive: boolean;
      }
    | undefined
  >(undefined);
  const generation = React.useRef(0);
  const pending = React.useRef<Promise<void>>(Promise.resolve());
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const query = tools?.querySnap;
  const enabled = Boolean(
    tools?.measuring || tools?.annotating || tools?.selecting,
  );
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
    setMarquee(undefined);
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
    if (event.button !== 0 || event.altKey) return false;
    const shiftPick =
      !tools?.measuring &&
      !tools?.annotating &&
      Boolean(tools?.pickEntities) &&
      (Boolean(tools?.selecting) || event.shiftKey);
    if (shiftPick) {
      event.currentTarget.setPointerCapture(event.pointerId);
      const { point } = locate(event);
      start.current = {
        point,
        screenX: event.clientX,
        screenY: event.clientY,
        id: event.pointerId,
        pick: true,
        additive: event.metaKey || event.ctrlKey,
      };
      setMarquee({ a: point, b: point, crossing: false });
      return true;
    }
    if (!enabled || event.shiftKey) return false;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = {
      point: locate(event).point,
      screenX: event.clientX,
      screenY: event.clientY,
      id: event.pointerId,
      pick: false,
      additive: false,
    };
    return true;
  }

  function move(event: Pointer) {
    if (!tools) return;
    if (start.current?.pick && start.current.id === event.pointerId) {
      const crossing = event.clientX < start.current.screenX;
      setMarquee({
        a: start.current.point,
        b: locate(event).point,
        crossing,
      });
      return;
    }
    if (!enabled) return;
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
    const screenDist = Math.hypot(
      event.clientX - anchor.screenX,
      event.clientY - anchor.screenY,
    );
    const crossing = event.clientX < anchor.screenX;
    cancel();

    if (anchor.pick) {
      const pad = 6 / Math.max(scale, 1e-6);
      const minX = Math.min(a[0], b[0]);
      const minY = Math.min(a[1], b[1]);
      const maxX = Math.max(a[0], b[0]);
      const maxY = Math.max(a[1], b[1]);
      const isPointClick =
        screenDist < 4 || (maxX - minX < pad && maxY - minY < pad);
      const pickBox: WorldBbox = isPointClick
        ? [minX - pad, minY - pad, maxX + pad, maxY + pad]
        : [minX, minY, maxX, maxY];
      tools.pickEntities?.(pickBox, anchor.additive, {
        mode: isPointClick ? "crossing" : crossing ? "crossing" : "window",
        singleClick: isPointClick,
        clickPoint: b,
      });
      return;
    }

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

  function clickPick(event: Pointer) {
    if (!tools?.pickEntities || tools.measuring || tools.annotating) return;
    const { point, scale } = locate(event);
    const pad = 6 / Math.max(scale, 1e-6);
    const pickBox: WorldBbox = [
      point[0] - pad,
      point[1] - pad,
      point[0] + pad,
      point[1] + pad,
    ];
    tools.pickEntities(pickBox, event.metaKey || event.ctrlKey, {
      mode: "crossing",
      singleClick: true,
      clickPoint: point,
    });
  }

  function finish() {
    if (tools?.measuring && tools.kind !== "distance") {
      const token = session.current;
      void pending.current.then(() => {
        if (token === session.current) tools.finish();
      });
    }
  }

  return {
    down,
    move,
    up,
    clickPick,
    cancel,
    finish,
    leave,
    snap,
    draft,
    marquee,
    enabled,
  };
}
