import type { Bounds } from "../shared/cli-types.ts";
import type { Point, SnapHit, ViewerMarkup } from "../shared/types.ts";
import type { ViewportSize, WorldCamera } from "../shared/viewport-camera.ts";
import type { ViewerTools } from "./use-viewer-tools.ts";
import * as React from "react";
import {
  buildArrowPath,
  buildCloudPath,
  worldToScreen,
} from "../shared/viewer-tools.ts";

const glyphs = {
  endpoint: "M-6 -6h12v12h-12Z",
  midpoint: "M0 -7 7 6H-7Z",
  intersection: "M-6 -6 6 6M6 -6 -6 6",
  nearest: "M0 -8 8 0 0 8 -8 0Z",
};
interface OverlayProps {
  camera: WorldCamera;
  size: ViewportSize;
  tools: ViewerTools;
  snap?: SnapHit;
  draft?: ViewerMarkup;
  highlightBounds?: Bounds | null;
  highlightHandle?: string;
  paper: boolean;
  units?: string;
}
export function CanvasOverlay({
  camera,
  size,
  tools,
  snap,
  draft,
  highlightBounds,
  highlightHandle,
  paper,
  units = "",
}: OverlayProps) {
  const project = (point: Point) => worldToScreen(camera, size, ...point);
  const bounds = tools.focus?.bounds ?? highlightBounds ?? undefined;
  const activeHandle = tools.focus?.bounds ? undefined : highlightHandle;
  const [x, y] = bounds ? project([bounds.min_x, bounds.max_y]) : [0, 0];
  const [right, bottom] = bounds
    ? project([bounds.max_x, bounds.min_y])
    : [0, 0];
  const ink = paper ? "#db3045" : "#ff5c6b";
  const cyan = paper ? "#036e95" : "#5ee7f8";
  const marks = [...tools.marks, ...(draft ? [draft] : [])];
  const points = tools.measuring ? tools.livePoints.map(project) : [];
  const last = points.at(-1);
  const { reading, kind } = tools;
  const caption = reading
    ? `${reading.value.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${units}${kind === "area" ? "²" : ""}`
    : "";
  const width = caption.length * 7.5 + 20;
  return (
    <svg
      aria-hidden="true"
      width="100%"
      height="100%"
      className="mt-overlay"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 3,
      }}
      strokeLinejoin="round"
      strokeLinecap="round"
      fill="none"
    >
      {bounds && (
        <rect
          data-testid="miaotu-search-highlight"
          data-highlight-handle={activeHandle}
          x={x - 5}
          y={y - 5}
          width={Math.max(0, right - x) + 10}
          height={Math.max(0, bottom - y) + 10}
          rx={4}
          stroke={paper ? "#2563eb" : "#fbbf24"}
          fill={paper ? "#2563eb20" : "#fbbf2426"}
          strokeWidth={2.5}
        />
      )}
      <g stroke={ink} strokeWidth={2.3}>
        {marks.map((m, i) => {
          const a = project(m.a);
          if (m.kind === "text")
            return (
              <text
                key={i}
                data-mark={m.kind}
                x={a[0]}
                y={a[1]}
                stroke="none"
                fill={ink}
                fontSize={m.height * camera.pxPerWorld}
              >
                {m.text}
              </text>
            );
          const b = project(m.b);
          return (
            <path
              key={i}
              data-mark={m.kind}
              d={
                m.kind === "cloud" ? buildCloudPath(a, b) : buildArrowPath(a, b)
              }
            />
          );
        })}
      </g>
      {last && (
        <g stroke={cyan} strokeWidth={2}>
          {kind === "area" ? (
            <polygon points={points.join(" ")} fill={cyan} fillOpacity={0.16} />
          ) : (
            <polyline points={points.join(" ")} />
          )}
          {points.slice(0, tools.points.length).map(([cx, cy], i) => (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={4}
              fill={paper ? "white" : "#0a0e14"}
            />
          ))}
          {reading && (
            <g
              transform={`translate(${Math.max(4, Math.min(size.width - width - 4, last[0] + 14))} ${Math.max(4, Math.min(size.height - 30, last[1] - 36))})`}
              stroke="none"
            >
              <rect
                width={width}
                height={26}
                rx={8}
                fill={paper ? "#1e40af" : "#cffafe"}
              />
              <text
                x={10}
                y={17}
                fill={paper ? "white" : "#083344"}
                className="mt-number"
              >
                {caption}
              </text>
            </g>
          )}
        </g>
      )}
      {snap && tools.querySnap && (
        <path
          data-testid="miaotu-snap"
          data-kind={snap.kind}
          transform={`translate(${project([snap.x, snap.y])})`}
          d={glyphs[snap.kind]}
          stroke={cyan}
          strokeWidth={2.5}
        />
      )}
    </svg>
  );
}
