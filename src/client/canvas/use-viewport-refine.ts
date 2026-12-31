import type {
  DetailRequest,
  RenderedSurface,
  ViewportSize,
  WorldCamera,
} from "../../shared/viewport-camera.ts";
import * as React from "react";
import { planDetailRefinement } from "../../shared/viewport-camera.ts";

const MAX_WAIT_MS = 220;
const INDICATOR_MS = 220;

export interface RefineDetailSurfaceInput {
  imageDataUrl: string;
  width: number;
  height: number;
  viewportBounds: RenderedSurface["viewportBounds"];
  filePath: string;
  elapsedMs?: number;
  revoke?: () => void;
}

async function decodeSurface(
  input: RefineDetailSurfaceInput,
): Promise<RenderedSurface | null> {
  const { imageDataUrl, width, height, viewportBounds, filePath, elapsedMs } =
    input;
  if (
    !imageDataUrl ||
    !width ||
    !height ||
    !viewportBounds ||
    viewportBounds.max_x <= viewportBounds.min_x ||
    viewportBounds.max_y <= viewportBounds.min_y
  ) {
    input.revoke?.();
    return null;
  }
  const image = new Image();
  image.src = imageDataUrl;
  if (typeof image.decode === "function" && !("happyDOM" in window)) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        image.decode(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Image decode timed out")),
            5000,
          );
        }),
      ]);
    } catch (err) {
      input.revoke?.();
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  return { imageDataUrl, width, height, viewportBounds, filePath, elapsedMs };
}

interface Options {
  base: RenderedSurface;
  camera: WorldCamera | null;
  size: ViewportSize;
  delay: number;
  onRequestDetail?: (
    plan: DetailRequest,
  ) => Promise<RefineDetailSurfaceInput | null>;
  onRefining?: (value: boolean) => void;
}

export function useViewportRefine({
  base,
  camera,
  size,
  delay,
  onRequestDetail,
  onRefining,
}: Options) {
  const session = React.useRef(0);
  const [detail, setDetail] = React.useState<RenderedSurface | null>(null);
  const current = React.useRef<RenderedSurface | null>(null);
  const revokeCurrent = React.useRef<(() => void) | undefined>(undefined);
  const latest = React.useRef({ base, camera, size, onRequestDetail });
  const flight = React.useRef({ busy: false, again: false, last: -Infinity });
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const refining = React.useRef(onRefining);
  React.useLayoutEffect(() => {
    latest.current = { base, camera, size, onRequestDetail };
    refining.current = onRefining;
  });
  const swap = React.useCallback(
    (next: RenderedSurface | null, revoke?: () => void) => {
      revokeCurrent.current?.();
      revokeCurrent.current = revoke;
      current.current = next;
      setDetail(next);
    },
    [],
  );

  const run = React.useCallback(async () => {
    const owner = session.current;
    const { base, camera, size, onRequestDetail } = latest.current;
    if (!camera || !onRequestDetail || flight.current.busy) return;
    const plan = planDetailRefinement(
      camera,
      size,
      base,
      current.current,
      window.devicePixelRatio || 1,
    );
    if (plan.action !== "render") return;
    flight.current.busy = true;
    flight.current.last = performance.now();
    const indicator = setTimeout(() => {
      if (session.current === owner) refining.current?.(true);
    }, INDICATOR_MS);
    try {
      const raw = await onRequestDetail(plan);
      if (!raw) return;
      if (session.current !== owner) {
        raw.revoke?.();
        return;
      }
      const next = await decodeSurface(raw);
      const now = latest.current;
      if (
        !next ||
        session.current !== owner ||
        !now.camera ||
        !now.onRequestDetail
      ) {
        raw.revoke?.();
        return;
      }
      const check = planDetailRefinement(
        now.camera,
        now.size,
        now.base,
        next,
        window.devicePixelRatio || 1,
      );
      if (check.action !== "clear-detail") swap(next, raw.revoke);
      else raw.revoke?.();
    } catch {
      return;
    } finally {
      clearTimeout(indicator);
      if (session.current === owner) {
        refining.current?.(false);
        flight.current.busy = false;
        if (flight.current.again) {
          flight.current.again = false;
          void run();
        }
      }
    }
  }, [swap]);

  React.useLayoutEffect(() => {
    session.current++;
    flight.current = { busy: false, again: false, last: -Infinity };
    swap(null);
    return () => {
      session.current++;
      clearTimeout(timer.current);
      revokeCurrent.current?.();
      revokeCurrent.current = undefined;
      refining.current?.(false);
    };
  }, [base, swap]);

  React.useLayoutEffect(() => {
    if (!camera || !onRequestDetail) {
      swap(null);
      return;
    }
    const plan = planDetailRefinement(
      camera,
      size,
      base,
      current.current,
      window.devicePixelRatio || 1,
    );
    if (plan.action === "clear-detail") swap(null);
    if (plan.action !== "render") return;
    if (flight.current.busy) {
      flight.current.again = true;
      return;
    }
    clearTimeout(timer.current);
    const overdue = performance.now() - flight.current.last >= MAX_WAIT_MS;
    timer.current = setTimeout(
      () => void run(),
      overdue ? Math.min(delay, 16) : delay,
    );
  }, [base, camera, delay, onRequestDetail, run, size, swap]);

  React.useEffect(() => () => clearTimeout(timer.current), []);

  return detail;
}
