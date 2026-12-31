import type { WorldBbox } from "../../shared/file-resource.ts";
import type {
  DrawingLedger,
  Measurement,
  MeasurementRecord,
  MiaotuRpcApi,
  PickedEntitySummary,
  Point,
  PreviewArtifact,
  SearchMatch,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../../shared/types.ts";
import * as React from "react";
import { computeMeasurement } from "../../shared/viewer-tools.ts";

export type ViewerPanel =
  | "path"
  | "search"
  | "layers"
  | "measure"
  | "markup"
  | "export";
export type ViewerTools = ReturnType<typeof useViewerTools>;

function hydrateLedgerMeasurements(
  ledger: DrawingLedger | null | undefined,
  pointStore: WeakMap<MeasurementRecord, Point[]>,
): MeasurementRecord[] {
  if (!ledger?.measurements.length) return [];
  const out: MeasurementRecord[] = [];
  for (const item of ledger.measurements) {
    if (
      item.kind !== "distance" &&
      item.kind !== "polyline" &&
      item.kind !== "area"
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

export function useViewerTools(
  artifact: PreviewArtifact | null,
  api: MiaotuRpcApi | null | undefined,
  panel: ViewerPanel | null,
  initialCategory: string,
  externalRevision = 0,
  sessionId?: string,
  ledger?: DrawingLedger | null,
) {
  const [focus, setFocus] = React.useState<{
    bounds: SearchMatch["bounds"];
    token: number;
  }>();
  const pendingFocus = React.useRef<SearchMatch | undefined>(undefined);
  const bbox = React.useRef<WorldBbox | null>(null);
  const [marks, setMarksState] = React.useState<ViewerMarkup[]>([]);
  const [mark, setMark] = React.useState<ViewerMarkup["kind"]>("cloud");
  const [text, setText] = React.useState("");
  const [kind, setKind] = React.useState<Measurement["kind"]>("distance");
  const [snap, setSnap] = React.useState(true);
  const [selecting, setSelecting] = React.useState(false);
  const [selectedEntities, setSelectedEntities] = React.useState<
    PickedEntitySummary[]
  >([]);
  const [category, setCategory] = React.useState(initialCategory);
  const [records, setRecordsState] = React.useState<MeasurementRecord[]>([]);
  const recordPointsRef = React.useRef(
    new WeakMap<MeasurementRecord, Point[]>(),
  );
  const dirtyMarksRef = React.useRef(false);
  const dirtyMeasurementsRef = React.useRef(false);
  const initialMarksRef = React.useRef<ViewerMarkup[] | undefined>(
    artifact?.marks,
  );
  const ledgerRef = React.useRef<DrawingLedger | null | undefined>(ledger);
  initialMarksRef.current = artifact?.marks;
  ledgerRef.current = ledger;

  const [{ points, done }, setDraft] = React.useState<{
    points: Point[];
    done: boolean;
  }>({ points: [], done: false });
  const draftId = React.useRef(0);
  const [hover, setHover] = React.useState<Point>();

  const path = artifact?.sourceDrawing;
  const layout = artifact?.layout;
  const hidden = artifact?.hiddenLayers;
  const canSnap = artifact?.snapSupported !== false;

  const setMarks: React.Dispatch<React.SetStateAction<ViewerMarkup[]>> =
    React.useCallback((updater) => {
      dirtyMarksRef.current = true;
      setMarksState(updater);
    }, []);

  const setRecords: React.Dispatch<React.SetStateAction<MeasurementRecord[]>> =
    React.useCallback((updater) => {
      dirtyMeasurementsRef.current = true;
      setRecordsState(updater);
    }, []);

  const clear = React.useCallback(() => {
    draftId.current++;
    setDraft({ points: [], done: false });
    setHover(undefined);
  }, []);

  const clearSelection = React.useCallback(() => {
    setSelectedEntities([]);
  }, []);

  React.useLayoutEffect(() => {
    dirtyMarksRef.current = false;
    dirtyMeasurementsRef.current = false;
    clear();
    setMarksState(initialMarksRef.current ?? []);
    setRecordsState(
      hydrateLedgerMeasurements(ledgerRef.current, recordPointsRef.current),
    );
    setSelectedEntities([]);
    setText("");
    setFocus(undefined);
  }, [path, layout, clear]);

  React.useLayoutEffect(() => {
    if (externalRevision === 0) return;
    dirtyMarksRef.current = false;
    setMarksState(initialMarksRef.current ?? []);
    setFocus(undefined);
  }, [externalRevision]);

  React.useLayoutEffect(() => {
    setHover(undefined);
    if (panel !== "search") {
      pendingFocus.current = undefined;
      setFocus(undefined);
    }
    if (panel === "measure" || panel === "markup") {
      setSelecting(false);
    }
  }, [panel]);

  const mode =
    panel === "measure"
      ? kind
      : panel === "markup"
        ? mark
        : selecting
          ? "select"
          : "pan";

  const querySnap = React.useCallback(
    async ([x, y]: Point, tolerance: number) => {
      if (!api || !path) return null;
      try {
        const result = await api.viewerQuery({
          kind: "snap",
          path,
          layout,
          x,
          y,
          tolerance,
          hideLayers: hidden,
          modeMask: 15,
        });
        return result.kind === "snap" ? result.hit : null;
      } catch {
        return null;
      }
    },
    [api, path, layout, hidden],
  );

  const pickEntities = React.useCallback(
    (pickBox: WorldBbox, additive: boolean) => {
      if (!api || !path) return;
      void api
        .viewerQuery({
          kind: "pick",
          path,
          layout,
          bbox: pickBox,
          hideLayers: hidden,
          limit: 50,
        })
        .then((res) => {
          if (res.kind !== "pick") return;
          setSelectedEntities((prev) => {
            if (!additive) return res.entities;
            const byHandle = new Map(prev.map((e) => [e.handle, e]));
            for (const ent of res.entities) {
              if (byHandle.has(ent.handle)) byHandle.delete(ent.handle);
              else byHandle.set(ent.handle, ent);
            }
            return [...byHandle.values()];
          });
        })
        .catch(() => {});
    },
    [api, path, layout, hidden],
  );

  const selectedHandles = React.useMemo(
    () => selectedEntities.map((e) => e.handle),
    [selectedEntities],
  );

  const measured = computeMeasurement(kind, points);
  const livePoints = hover && !done ? [...points, hover] : points;
  const reading = computeMeasurement(kind, livePoints) ?? measured;

  function addPoint(point: Point) {
    setDraft((previous) => {
      if (previous.done) return { points: [point], done: false };
      const last = previous.points.at(-1);
      if (last && last[0] === point[0] && last[1] === point[1]) return previous;
      return {
        points: [...previous.points, point],
        done: kind === "distance" && previous.points.length === 1,
      };
    });
    setHover(undefined);
  }
  function finish() {
    setDraft((previous) =>
      computeMeasurement(kind, previous.points)
        ? { ...previous, done: true }
        : previous,
    );
  }
  function undo() {
    draftId.current++;
    setDraft((previous) => ({
      points: previous.points.slice(0, -1),
      done: false,
    }));
    setHover(undefined);
  }
  function record() {
    if (!measured || !category.trim()) return;
    const captured = points.map(([x, y]): Point => [x, y]);
    const entry: MeasurementRecord = {
      ...measured,
      category: category.trim(),
      points: captured,
    };
    recordPointsRef.current.set(entry, captured);
    setRecords((previous) => [...previous, entry]);
    clear();
  }

  const fullCommittedMeasurements = React.useMemo<ViewerSyncedMeasurement[]>(
    () =>
      records.map((r) => {
        const pts = r.points ?? recordPointsRef.current.get(r);
        return {
          category: r.category,
          kind: r.kind,
          value: r.value,
          segments: r.segments,
          ...(pts?.length ? { points: pts } : {}),
        };
      }),
    [records],
  );

  const syncedMeasurements = React.useMemo<ViewerSyncedMeasurement[]>(() => {
    const out = fullCommittedMeasurements.slice(-50).map((r) => ({
      ...r,
      ...(r.points?.length ? { points: r.points.slice(0, 64) } : {}),
    }));
    if (measured) {
      out.push({
        category: category.trim() || initialCategory || "current",
        kind,
        value: measured.value,
        segments: measured.segments,
        ...(points.length ? { points: points.slice(0, 64) } : {}),
        active: true,
      });
    }
    return out;
  }, [
    fullCommittedMeasurements,
    measured,
    category,
    initialCategory,
    kind,
    points,
  ]);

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
  }, [api, path, sessionId, marks, fullCommittedMeasurements]);

  return {
    mode,
    pendingFocus,
    focus,
    setFocus,
    bbox,
    marks,
    setMarks,
    mark,
    setMark,
    text,
    setText,
    kind,
    setKind,
    snap,
    setSnap,
    canSnap,
    selecting,
    setSelecting,
    selectedHandles,
    selectedEntities,
    pickEntities,
    clearSelection,
    querySnap: snap && canSnap && panel === "measure" ? querySnap : undefined,
    category,
    setCategory,
    records,
    setRecords,
    syncedMeasurements,
    points,
    draftId,
    undo,
    livePoints,
    measured,
    reading,
    setHover,
    done,
    finish,
    clear,
    addPoint,
    record,
    measuring: panel === "measure",
    annotating: panel === "markup",
  };
}
