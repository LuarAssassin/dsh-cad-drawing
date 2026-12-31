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
import type {
  CommittedMeasurementOverlay,
  EchoPingBurst,
  PickEntitiesOptions,
} from "../canvas/canvas-types.ts";
import * as React from "react";
import { computeMeasurement } from "../../shared/viewer-tools.ts";
import {
  boundsCenter,
  hydrateLedgerMeasurements,
  pointsToBounds,
  useLedgerAutoPersist,
} from "./viewer-tool-helpers.ts";

export { boundsCenter };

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
  sessionId?: string,
  ledger?: DrawingLedger | null,
) {
  const [focus, setFocus] = React.useState<{
    bounds: SearchMatch["bounds"];
    token: number;
  }>();
  const [ping, setPing] = React.useState<EchoPingBurst>();
  const pendingFocus = React.useRef<SearchMatch | undefined>(undefined);
  const bbox = React.useRef<WorldBbox | null>(null);
  const [marks, setMarksState] = React.useState<ViewerMarkup[]>([]);
  const [mark, setMark] = React.useState<ViewerMarkup["kind"]>("cloud");
  const [text, setText] = React.useState("");
  const [kind, setKind] = React.useState<Measurement["kind"]>("distance");
  const [scaleFactor, setScaleFactor] = React.useState(1);
  const [snap, setSnap] = React.useState(true);
  const [selecting, setSelecting] = React.useState(false);
  const [selectedEntities, setSelectedEntities] = React.useState<
    PickedEntitySummary[]
  >([]);
  const [inspectedEntity, setInspectedEntity] =
    React.useState<PickedEntitySummary | null>(null);
  const [spotlightEntities, setSpotlightEntities] = React.useState<
    PickedEntitySummary[]
  >([]);
  const [spotlightColor, setSpotlightColor] = React.useState<string>();
  const [auditBadge, setAuditBadge] = React.useState<{
    point: Point;
    index: number;
    color: string;
  } | null>(null);
  const [activeRecordIndex, setActiveRecordIndex] = React.useState<
    number | null
  >(null);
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

  const triggerPing = React.useCallback((point: Point, color?: string) => {
    setPing((prev) => ({
      point,
      color,
      token: (prev?.token ?? 0) + 1,
    }));
  }, []);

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

  const dismissInspector = React.useCallback(() => {
    setInspectedEntity(null);
  }, []);

  const clearSelection = React.useCallback(() => {
    setSelectedEntities([]);
    setInspectedEntity(null);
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
    setInspectedEntity(null);
    setSpotlightEntities([]);
    setSpotlightColor(undefined);
    setAuditBadge(null);
    setActiveRecordIndex(null);
    setScaleFactor(1);
    setText("");
    setFocus(undefined);
  }, [path, layout, clear]);

  React.useLayoutEffect(() => {
    if (externalRevision === 0) return;
    dirtyMarksRef.current = false;
    setMarksState(initialMarksRef.current ?? []);
    if (pendingFocus.current) {
      pendingFocus.current = undefined;
    } else {
      setFocus(undefined);
    }
  }, [externalRevision]);

  React.useLayoutEffect(() => {
    setHover(undefined);
    if (panel !== "search" && panel !== "measure" && panel !== "markup") {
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
    (pickBox: WorldBbox, additive: boolean, options?: PickEntitiesOptions) => {
      if (!api || !path) return;
      void api
        .viewerQuery({
          kind: "pick",
          path,
          layout,
          bbox: pickBox,
          ...(options?.mode ? { mode: options.mode } : {}),
          hideLayers: hidden,
          limit: options?.singleClick ? 5 : 50,
        })
        .then((res) => {
          if (res.kind !== "pick") return;
          const hitList = options?.singleClick
            ? res.entities.slice(0, 1)
            : res.entities;
          setSelectedEntities((prev) => {
            if (!additive) return hitList;
            const byHandle = new Map(prev.map((e) => [e.handle, e]));
            for (const ent of hitList) {
              if (byHandle.has(ent.handle)) byHandle.delete(ent.handle);
              else byHandle.set(ent.handle, ent);
            }
            return [...byHandle.values()];
          });
          if (options?.singleClick) {
            const first = hitList[0] ?? null;
            setInspectedEntity(first);
            if (first) {
              triggerPing(boundsCenter(first.bounds));
            }
          } else {
            setInspectedEntity(hitList.length === 1 ? hitList[0]! : null);
          }
        })
        .catch(() => {});
    },
    [api, path, layout, hidden, triggerPing],
  );

  const selectedHandles = React.useMemo(
    () => selectedEntities.map((e) => e.handle),
    [selectedEntities],
  );

  const measured = computeMeasurement(kind, points);
  const livePoints =
    kind !== "count" && hover && !done ? [...points, hover] : points;
  const reading = computeMeasurement(kind, livePoints) ?? measured;

  function addPoint(point: Point) {
    setDraft((previous) => {
      if (previous.done) return { points: [point], done: false };
      const last = previous.points.at(-1);
      if (
        kind !== "count" &&
        last &&
        last[0] === point[0] &&
        last[1] === point[1]
      )
        return previous;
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
    const scaledVal =
      kind === "count"
        ? measured.value
        : kind === "area"
          ? measured.value * scaleFactor * scaleFactor
          : measured.value * scaleFactor;
    const entry: MeasurementRecord = {
      ...measured,
      value: scaledVal,
      segments:
        kind === "count" ? [] : measured.segments.map((s) => s * scaleFactor),
      category: category.trim(),
      points: captured,
    };
    recordPointsRef.current.set(entry, captured);
    setRecords((previous) => [...previous, entry]);
    clear();
  }

  const focusMeasurementRecord = React.useCallback(
    (index: number) => {
      setActiveRecordIndex((prev) => (prev === index ? null : index));
      const rec = records[index];
      const pts = rec
        ? (rec.points ?? recordPointsRef.current.get(rec))
        : undefined;
      const b = pts ? pointsToBounds(pts) : null;
      if (b) {
        setFocus((prev) => ({ bounds: b, token: (prev?.token ?? 0) + 1 }));
        triggerPing(boundsCenter(b));
      }
    },
    [records, triggerPing],
  );

  const committedOverlays = React.useMemo<CommittedMeasurementOverlay[]>(
    () =>
      records
        .map((r, index) => ({
          index,
          kind: r.kind,
          points: r.points ?? recordPointsRef.current.get(r) ?? [],
          active: activeRecordIndex === index,
        }))
        .filter((item) => item.points.length > 0),
    [records, activeRecordIndex],
  );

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
      const scaledActive =
        kind === "count"
          ? measured.value
          : kind === "area"
            ? measured.value * scaleFactor * scaleFactor
            : measured.value * scaleFactor;
      out.push({
        category: category.trim() || initialCategory || "current",
        kind,
        value: scaledActive,
        segments:
          kind === "count" ? [] : measured.segments.map((s) => s * scaleFactor),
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
    scaleFactor,
  ]);

  useLedgerAutoPersist({
    api,
    path,
    sessionId,
    marks,
    fullCommittedMeasurements,
    dirtyMarksRef,
    dirtyMeasurementsRef,
  });

  return {
    mode,
    pendingFocus,
    focus,
    setFocus,
    ping,
    triggerPing,
    bbox,
    marks,
    setMarks,
    mark,
    setMark,
    text,
    setText,
    kind,
    setKind,
    scaleFactor,
    setScaleFactor,
    snap,
    setSnap,
    canSnap,
    selecting,
    setSelecting,
    selectedHandles,
    selectedEntities,
    inspectedEntity,
    dismissInspector,
    spotlightEntities,
    setSpotlightEntities,
    spotlightColor,
    setSpotlightColor,
    auditBadge,
    setAuditBadge,
    pickEntities,
    clearSelection,
    querySnap: snap && canSnap && panel === "measure" ? querySnap : undefined,
    category,
    setCategory,
    records,
    setRecords,
    activeRecordIndex,
    focusMeasurementRecord,
    committedOverlays,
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
