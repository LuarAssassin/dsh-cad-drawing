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

export interface CanvasSelectMarquee {
  a: Point;
  b: Point;
}

export interface CanvasToolsController {
  mode: string;
  focus?: CanvasFocusTarget;
  bbox: React.MutableRefObject<WorldBbox | null>;
  marks: ViewerMarkup[];
  setMarks: React.Dispatch<React.SetStateAction<ViewerMarkup[]>>;
  mark: ViewerMarkup["kind"];
  text: string;
  kind: Measurement["kind"];
  points: Point[];
  livePoints: Point[];
  reading?: Measurement | null;
  measuring: boolean;
  annotating: boolean;
  selecting?: boolean;
  selectedHandles?: string[];
  selectedEntities?: PickedEntitySummary[];
  pickEntities?: (bbox: WorldBbox, additive: boolean) => void;
  querySnap?: (point: Point, tolerance: number) => Promise<SnapHit | null>;
  setHover: (point: Point | undefined) => void;
  addPoint: (point: Point) => void;
  finish: () => void;
  draftId: React.MutableRefObject<number>;
}
