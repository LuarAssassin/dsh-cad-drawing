import type * as React from "react";
import type { Bounds } from "../../shared/cli-types.ts";
import type { WorldBbox } from "../../shared/file-resource.ts";
import type {
  Measurement,
  PickedEntitySummary,
  Point,
  SnapHit,
  ViewerMarkup,
} from "../../shared/types.ts";

export interface CanvasFocusTarget {
  bounds: Bounds;
  token: number;
}

export interface EchoPingBurst {
  point: Point;
  color?: string;
  token: number;
}

export interface CanvasSelectMarquee {
  a: Point;
  b: Point;
  crossing?: boolean;
}

export interface CommittedMeasurementOverlay {
  index: number;
  kind: Measurement["kind"];
  points: Point[];
  active?: boolean;
}

export interface PickEntitiesOptions {
  mode?: "window" | "crossing";
  singleClick?: boolean;
  clickPoint?: Point;
}

export interface CanvasToolsController {
  mode: string;
  focus?: CanvasFocusTarget;
  ping?: EchoPingBurst;
  triggerPing?: (point: Point, color?: string) => void;
  bbox: React.MutableRefObject<WorldBbox | null>;
  marks: ViewerMarkup[];
  setMarks: React.Dispatch<React.SetStateAction<ViewerMarkup[]>>;
  mark: ViewerMarkup["kind"];
  text: string;
  kind: Measurement["kind"];
  scaleFactor?: number;
  points: Point[];
  livePoints: Point[];
  reading?: Measurement | null;
  committedOverlays?: readonly CommittedMeasurementOverlay[];
  spotlightEntities?: readonly PickedEntitySummary[];
  spotlightColor?: string;
  auditBadge?: { point: Point; index: number; color: string } | null;
  measuring: boolean;
  annotating: boolean;
  selecting?: boolean;
  selectedHandles?: string[];
  selectedEntities?: PickedEntitySummary[];
  inspectedEntity?: PickedEntitySummary | null;
  dismissInspector?: () => void;
  clearSelection?: () => void;
  pickEntities?: (
    bbox: WorldBbox,
    additive: boolean,
    options?: PickEntitiesOptions,
  ) => void;
  querySnap?: (point: Point, tolerance: number) => Promise<SnapHit | null>;
  setHover: (point: Point | undefined) => void;
  addPoint: (point: Point) => void;
  finish: () => void;
  draftId: React.MutableRefObject<number>;
}
