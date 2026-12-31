import type { Bounds } from "../../shared/cli-types.ts";
import type {
  DrawingLedger,
  MeasurementRecord,
  MiaotuRpcApi,
  Point,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import * as React from "react";

export function hydrateLedgerMeasurements(
  ledger: DrawingLedger | null | undefined,
  pointStore: WeakMap<MeasurementRecord, Point[]>,
): MeasurementRecord[] {
  if (!ledger?.measurements.length) return [];
  const out: MeasurementRecord[] = [];
  for (const item of ledger.measurements) {
    if (
      item.kind !== "distance" &&
      item.kind !== "polyline" &&
      item.kind !== "area" &&
      item.kind !== "count"
    ) {
      continue;
    }
    const rec: MeasurementRecord = {
      category: item.category,
      kind: item.kind,
      value: item.value,
      segments: item.segments,
      ...(item.points.length > 0 ? { points: item.points } : {}),
    };
    if (item.points.length > 0) pointStore.set(rec, item.points);
    out.push(rec);
  }
  return out;
}

export function pointsToBounds(pts: readonly Point[]): Bounds | null {
  if (pts.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { min_x: minX, min_y: minY, max_x: maxX, max_y: maxY };
}

export function boundsCenter(b: Bounds): Point {
  return [(b.min_x + b.max_x) / 2, (b.min_y + b.max_y) / 2];
}

export function useLedgerAutoPersist(options: {
  api: MiaotuRpcApi | null | undefined;
  path: string | undefined;
  sessionId?: string;
  marks: ViewerMarkup[];
  fullCommittedMeasurements: ViewerSyncedMeasurement[];
  dirtyMarksRef: React.MutableRefObject<boolean>;
  dirtyMeasurementsRef: React.MutableRefObject<boolean>;
}): void {
  const {
    api,
    path,
    sessionId,
    marks,
    fullCommittedMeasurements,
    dirtyMarksRef,
    dirtyMeasurementsRef,
  } = options;

  React.useEffect(() => {
    if (
      (!dirtyMarksRef.current && !dirtyMeasurementsRef.current) ||
      !api ||
      !path
    ) {
      return;
    }
    const timer = setTimeout(() => {
      const sendMarks = dirtyMarksRef.current;
      const sendMeas = dirtyMeasurementsRef.current;
      if (!sendMarks && !sendMeas) return;
      dirtyMarksRef.current = false;
      dirtyMeasurementsRef.current = false;
      void api
        .mutateLedger({
          path,
          ...(sessionId ? { sessionId } : {}),
          author: "human",
          ...(sendMarks ? { annotations: marks } : {}),
          ...(sendMeas ? { measurements: fullCommittedMeasurements } : {}),
        })
        .catch(() => {
          if (sendMarks) dirtyMarksRef.current = true;
          if (sendMeas) dirtyMeasurementsRef.current = true;
        });
    }, 320);
    return () => clearTimeout(timer);
  }, [
    api,
    dirtyMarksRef,
    dirtyMeasurementsRef,
    fullCommittedMeasurements,
    marks,
    path,
    sessionId,
  ]);
}
