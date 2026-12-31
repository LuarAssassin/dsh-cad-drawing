import type { WorldBbox } from "../shared/file-resource.ts";
import type {
  Measurement,
  MeasurementRecord,
  MiaotuRpcApi,
  Point,
  PreviewArtifact,
  SearchMatch,
  ViewerMarkup,
  ViewerSyncedMeasurement,
} from "../shared/types.ts";
import * as React from "react";
import { computeMeasurement } from "../shared/viewer-tools.ts";

export type ViewerPanel =
  | "path"
  | "search"
  | "layers"
  | "measure"
  | "markup"
  | "export";
export type ViewerTools = ReturnType<typeof useViewerTools>;

export function useViewerTools(
  artifact: PreviewArtifact | null,
  api: MiaotuRpcApi | null | undefined,
  panel: ViewerPanel | null,
  initialCategory: string,
  externalRevision = 0,
) {
  const [focus, setFocus] = React.useState<{
    bounds: SearchMatch["bounds"];
    token: number;
  }>();
  const pendingFocus = React.useRef<SearchMatch | undefined>(undefined);
  const bbox = React.useRef<WorldBbox | null>(null);
  const [marks, setMarks] = React.useState<ViewerMarkup[]>([]);
  const [mark, setMark] = React.useState<ViewerMarkup["kind"]>("cloud");
  const [text, setText] = React.useState("");
  const [kind, setKind] = React.useState<Measurement["kind"]>("distance");
  const [snap, setSnap] = React.useState(true);
  const [category, setCategory] = React.useState(initialCategory);
  const [records, setRecords] = React.useState<MeasurementRecord[]>([]);
  const recordPointsRef = React.useRef(
    new WeakMap<MeasurementRecord, Point[]>(),
  );
  const initialMarksRef = React.useRef<ViewerMarkup[] | undefined>(
    artifact?.marks,
  );
  initialMarksRef.current = artifact?.marks;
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

  const clear = React.useCallback(() => {
    draftId.current++;
    setDraft({ points: [], done: false });
    setHover(undefined);
  }, []);
  React.useLayoutEffect(() => {
    clear();
    setMarks(initialMarksRef.current ?? []);
    setRecords([]);
    setText("");
    setFocus(undefined);
  }, [path, layout, clear]);
  React.useLayoutEffect(() => {
    if (externalRevision === 0) return;
    setMarks(initialMarksRef.current ?? []);
    setFocus(undefined);
  }, [externalRevision]);
  React.useLayoutEffect(() => {
    setHover(undefined);
    if (panel !== "search") {
      pendingFocus.current = undefined;
      setFocus(undefined);
    }
  }, [panel]);
  const mode = panel === "measure" ? kind : panel === "markup" ? mark : "pan";
  const querySnap = React.useCallback(
    async ([x, y]: Point, tolerance: number) => {
      if (!api || !path) return null;
      try {
        const result = await api.snapDrawing({
          path,
          layout,
          x,
          y,
          tolerance,
          hideLayers: hidden,
          modeMask: 15,
        });
        return result.hit;
      } catch {
        return null;
      }
    },
    [api, path, layout, hidden],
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
    const entry: MeasurementRecord = { ...measured, category: category.trim() };
    recordPointsRef.current.set(entry, captured);
    setRecords((previous) => [...previous, entry]);
    clear();
  }
  const syncedMeasurements = React.useMemo<ViewerSyncedMeasurement[]>(() => {
    const out: ViewerSyncedMeasurement[] = records.slice(-50).map((r) => {
      const pts = recordPointsRef.current.get(r);
      return {
        category: r.category,
        kind: r.kind,
        value: r.value,
        segments: r.segments,
        ...(pts?.length ? { points: pts.slice(0, 64) } : {}),
      };
    });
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
  }, [records, measured, category, initialCategory, kind, points]);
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
