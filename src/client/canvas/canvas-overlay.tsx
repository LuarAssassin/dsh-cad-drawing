import type { Bounds } from "../../shared/cli-types.ts";
import type {
  NamedHighlightGroup,
  Point,
  SnapHit,
  ViewerMarkup,
} from "../../shared/types.ts";
import type {
  ViewportSize,
  WorldCamera,
} from "../../shared/viewport-camera.ts";
import type {
  CanvasSelectMarquee,
  CanvasToolsController,
} from "./canvas-types.ts";
import * as React from "react";
import {
  buildArrowPath,
  buildCloudPath,
  worldToScreen,
} from "../../shared/viewer-tools.ts";

const glyphs = {
  endpoint: "M-6 -6h12v12h-12Z",
  midpoint: "M0 -7 7 6H-7Z",
  intersection: "M-6 -6 6 6M6 -6 -6 6",
  nearest: "M0 -8 8 0 0 8 -8 0Z",
};

interface OverlayProps {
  camera: WorldCamera;
  size: ViewportSize;
  tools: CanvasToolsController;
  snap?: SnapHit;
  draft?: ViewerMarkup;
  marquee?: CanvasSelectMarquee;
  highlightBounds?: Bounds | null;
  highlightHandle?: string;
  highlights?: readonly NamedHighlightGroup[];
  paper: boolean;
  units?: string;
  pointsUnitLabel?: string;
}

export function CanvasOverlay({
  camera,
  size,
  tools,
  snap,
  draft,
  marquee,
  highlightBounds,
  highlightHandle,
  highlights,
  paper,
  units = "",
  pointsUnitLabel = "pts",
}: OverlayProps) {
  const project = (point: Point) => worldToScreen(camera, size, ...point);
  const bounds = tools.focus?.bounds ?? highlightBounds ?? undefined;
  const activeHandle = tools.focus?.bounds ? undefined : highlightHandle;
  const [x, y] = bounds ? project([bounds.min_x, bounds.max_y]) : [0, 0];
  const [right, bottom] = bounds
    ? project([bounds.max_x, bounds.min_y])
    : [0, 0];
  const ink = paper ? "#db3045" : "#ff5c6b";
  const cyan = paper ? "#0284c7" : "#22d3ee";
  const selectColor = paper ? "#2563eb" : "#38bdf8";
  const amber = paper ? "#d97706" : "#fbbf24";
  const marks = [...tools.marks, ...(draft ? [draft] : [])];
  const points = tools.measuring ? tools.livePoints.map(project) : [];
  const last = points.at(-1);
  const { reading, kind } = tools;
  const scaleFactor =
    tools.scaleFactor &&
    Number.isFinite(tools.scaleFactor) &&
    tools.scaleFactor > 0
      ? tools.scaleFactor
      : 1;
  const scaledReading = reading
    ? kind === "count"
      ? reading.value
      : kind === "area"
        ? reading.value * scaleFactor * scaleFactor
        : reading.value * scaleFactor
    : 0;
  const caption = reading
    ? kind === "count"
      ? `${scaledReading} ${pointsUnitLabel}`
      : `${scaledReading.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${units}${kind === "area" ? "²" : ""}`
    : "";
  const width = caption.length * 7.5 + 20;
  const ping = tools.ping;
  const pingScreen = ping ? project(ping.point) : null;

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
        zIndex: 4,
      }}
      strokeLinejoin="round"
      strokeLinecap="round"
      fill="none"
    >
      {highlights?.map((group) => {
        if (!group.bounds) return null;
        const [gx0, gy0] = project([group.bounds.min_x, group.bounds.max_y]);
        const [gx1, gy1] = project([group.bounds.max_x, group.bounds.min_y]);
        const stroke = group.color || selectColor;
        return (
          <g key={group.name} data-highlight-group={group.name}>
            <rect
              x={gx0 - 4}
              y={gy0 - 4}
              width={Math.max(0, gx1 - gx0) + 8}
              height={Math.max(0, gy1 - gy0) + 8}
              rx={4}
              stroke={stroke}
              strokeDasharray="6 3"
              strokeWidth={2}
            />
          </g>
        );
      })}

      {tools.spotlightEntities?.map((ent) => {
        const [ex0, ey0] = project([ent.bounds.min_x, ent.bounds.max_y]);
        const [ex1, ey1] = project([ent.bounds.max_x, ent.bounds.min_y]);
        const stroke = tools.spotlightColor || selectColor;
        return (
          <rect
            key={`spot-${ent.handle}`}
            data-testid="miaotu-spotlight-entity"
            data-spotlight-handle={ent.handle}
            x={ex0 - 4}
            y={ey0 - 4}
            width={Math.max(4, ex1 - ex0) + 8}
            height={Math.max(4, ey1 - ey0) + 8}
            rx={4}
            stroke={stroke}
            fill={`${stroke}26`}
            strokeWidth={2.2}
          />
        );
      })}

      {tools.selectedEntities?.map((ent) => {
        const [ex0, ey0] = project([ent.bounds.min_x, ent.bounds.max_y]);
        const [ex1, ey1] = project([ent.bounds.max_x, ent.bounds.min_y]);
        return (
          <rect
            key={ent.handle}
            data-testid="miaotu-selected-entity"
            data-selected-handle={ent.handle}
            x={ex0 - 3}
            y={ey0 - 3}
            width={Math.max(4, ex1 - ex0) + 6}
            height={Math.max(4, ey1 - ey0) + 6}
            rx={3}
            stroke={selectColor}
            fill={`${selectColor}24`}
            strokeWidth={2}
          />
        );
      })}

      {bounds && (
        <rect
          data-testid="miaotu-search-highlight"
          data-highlight-handle={activeHandle}
          x={x - 5}
          y={y - 5}
          width={Math.max(0, right - x) + 10}
          height={Math.max(0, bottom - y) + 10}
          rx={4}
          stroke={tools.spotlightColor || (paper ? selectColor : amber)}
          fill={
            tools.spotlightColor
              ? `${tools.spotlightColor}24`
              : paper
                ? "#2563eb20"
                : "#fbbf2426"
          }
          strokeWidth={2.3}
        />
      )}

      {tools.auditBadge
        ? (() => {
            const [bx, by] = project(tools.auditBadge.point);
            return (
              <g data-testid="miaotu-audit-badge">
                <circle
                  cx={bx}
                  cy={by}
                  r={8.5}
                  fill={tools.auditBadge.color}
                  stroke={paper ? "#ffffff" : "#0a0e14"}
                  strokeWidth={1.2}
                />
                <text
                  x={bx}
                  y={by + 3.5}
                  textAnchor="middle"
                  fill="#ffffff"
                  stroke="none"
                  fontSize={10}
                  fontWeight={700}
                  className="mt-number"
                >
                  {tools.auditBadge.index}
                </text>
              </g>
            );
          })()
        : null}

      {marquee &&
        (() => {
          const pa = project(marquee.a);
          const pb = project(marquee.b);
          const mx = Math.min(pa[0], pb[0]);
          const my = Math.min(pa[1], pb[1]);
          const isCrossing = Boolean(marquee.crossing);
          const boxStroke = isCrossing ? cyan : selectColor;
          return (
            <rect
              data-testid="miaotu-select-marquee"
              data-marquee-mode={isCrossing ? "crossing" : "window"}
              x={mx}
              y={my}
              width={Math.abs(pb[0] - pa[0])}
              height={Math.abs(pb[1] - pa[1])}
              stroke={boxStroke}
              strokeDasharray={isCrossing ? "5 3" : undefined}
              fill={isCrossing ? `${cyan}1a` : `${selectColor}1f`}
              strokeWidth={1.6}
            />
          );
        })()}

      {tools.measuring && tools.committedOverlays?.length
        ? tools.committedOverlays.map((item) => {
            const projected = item.points.map(project);
            if (projected.length === 0) return null;
            const alpha = item.active ? 0.96 : 0.48;
            return (
              <g
                key={`rec-${item.index}`}
                data-testid="miaotu-committed-measurement"
                stroke={cyan}
                strokeWidth={item.active ? 2.2 : 1.5}
                opacity={alpha}
              >
                {item.kind === "count" ? (
                  projected.map(([cx, cy], idx) => (
                    <circle
                      key={idx}
                      cx={cx}
                      cy={cy}
                      r={item.active ? 4.5 : 3.5}
                      fill={cyan}
                      fillOpacity={0.28}
                    />
                  ))
                ) : item.kind === "area" ? (
                  <polygon
                    points={projected.join(" ")}
                    fill={cyan}
                    fillOpacity={item.active ? 0.18 : 0.08}
                  />
                ) : (
                  <polyline points={projected.join(" ")} />
                )}
              </g>
            );
          })
        : null}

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
          {kind === "count" ? null : kind === "area" ? (
            <polygon points={points.join(" ")} fill={cyan} fillOpacity={0.16} />
          ) : (
            <polyline points={points.join(" ")} />
          )}
          {points.slice(0, tools.points.length).map(([cx, cy], i) => (
            <g key={i}>
              <circle
                cx={cx}
                cy={cy}
                r={kind === "count" ? 7 : 4}
                fill={
                  kind === "count" ? selectColor : paper ? "white" : "#0a0e14"
                }
                stroke={kind === "count" ? "#ffffff" : cyan}
                strokeWidth={kind === "count" ? 1.2 : 2}
              />
              {kind === "count" ? (
                <text
                  x={cx}
                  y={cy + 3.2}
                  textAnchor="middle"
                  fill="#ffffff"
                  stroke="none"
                  fontSize={9}
                  fontWeight={700}
                  className="mt-number"
                >
                  {i + 1}
                </text>
              ) : null}
            </g>
          ))}
          {reading && (
            <g
              transform={`translate(${Math.max(4, Math.min(size.width - width - 4, last[0] + 14))} ${Math.max(4, Math.min(size.height - 30, last[1] - 36))})`}
              stroke="none"
            >
              <rect
                width={width}
                height={24}
                rx={7}
                fill={paper ? "#1e40af" : "#0f172a"}
                stroke={selectColor}
                strokeWidth={0.8}
              />
              <text x={10} y={16} fill="#f8fafc" className="mt-number">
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

      {ping && pingScreen ? (
        <g
          key={ping.token}
          data-testid="miaotu-echo-ping"
          transform={`translate(${pingScreen[0]} ${pingScreen[1]})`}
        >
          <circle
            cx={0}
            cy={0}
            r={5}
            stroke={ping.color || selectColor}
            className="mt-echo-ring-outer"
          />
          <circle
            cx={0}
            cy={0}
            r={3}
            stroke={ping.color || selectColor}
            className="mt-echo-ring-inner"
          />
        </g>
      ) : null}
    </svg>
  );
}
