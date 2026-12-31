import type { MiaotuRpcApi } from "../../shared/types.ts";
import type { ViewerTools } from "./use-viewer-tools.ts";
import type { DrawerProps } from "./viewer-drawer.tsx";
import * as React from "react";
import { measurementTotals } from "../../shared/viewer-tools.ts";
import { useViewerExport } from "./panel-export.tsx";
import { Drawer, Segments } from "./viewer-drawer.tsx";

interface Props extends DrawerProps {
  tools: ViewerTools;
  api: MiaotuRpcApi;
  path: string;
  sessionId?: string;
  units?: string;
}

export function PanelMeasure({
  tools,
  api,
  path,
  sessionId,
  units = "",
  t,
  onClose,
}: Props) {
  const l = t.sidebar;
  const {
    kind,
    setKind,
    snap,
    setSnap,
    canSnap,
    points,
    undo,
    records,
    setRecords,
    category,
    setCategory,
    reading,
    measured,
    done,
    finish,
    clear,
    record,
  } = tools;
  const totals = React.useMemo(
    () => Object.entries(measurementTotals(records)),
    [records],
  );
  const { run, status, busy } = useViewerExport(api, t);
  const amount = (value: number, area: boolean) =>
    `${value.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${units}${area ? "²" : ""}`;
  const segmentCount =
    kind === "area"
      ? reading
        ? tools.livePoints.length
        : 0
      : (reading?.segments.length ?? 0);

  return (
    <Drawer
      name="measure"
      title={l.measure}
      t={t}
      onClose={onClose}
      extra={
        <button
          type="button"
          disabled={!canSnap}
          aria-pressed={canSnap && snap}
          onClick={() => setSnap(!snap)}
        >
          {l.snap}
        </button>
      }
    >
      <Segments
        label={l.measure}
        values={["distance", "polyline", "area"]}
        current={kind}
        labels={l}
        onSelect={(value) => {
          setKind(value);
          clear();
        }}
      />
      <span className="mt-secondary">
        {canSnap ? l.measureHint : l.snapUnavailable}
      </span>
      <div className="mt-line mt-number">
        <output
          className="mt-grow"
          data-testid="miaotu-measure-reading"
          data-value={reading?.value ?? 0}
        >
          {amount(reading?.value ?? 0, kind === "area")}
        </output>
        {kind !== "distance" && segmentCount > 0 ? (
          <span className="mt-secondary">
            {segmentCount} {l.segments}
          </span>
        ) : null}
      </div>
      {points.length > 0 && (
        <div className="mt-line">
          <button type="button" className="mt-grow" onClick={undo}>
            {l.undoPoint}
          </button>
          {kind !== "distance" && !done && measured ? (
            <button type="button" className="mt-grow" onClick={finish}>
              {l.finish}
            </button>
          ) : null}
          <button type="button" className="mt-grow" onClick={clear}>
            {l.clearCurrent}
          </button>
        </div>
      )}
      {measured && (
        <div className="mt-line">
          <input
            type="text"
            aria-label={l.category}
            placeholder={l.category}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
          <button
            type="button"
            className="mt-primary"
            data-testid="miaotu-measure-record"
            disabled={!category.trim()}
            onClick={record}
          >
            {l.record}
          </button>
        </div>
      )}
      {records.length > 0 && (
        <>
          <div className="mt-line mt-notebook">
            <strong>{l.records}</strong>
            <span className="mt-number mt-grow">{records.length}</span>
            <button type="button" onClick={() => setRecords([])}>
              {l.clear}
            </button>
          </div>
          <div className="mt-layer-list">
            {records.map((r, i) => (
              <div className="mt-line" key={i}>
                <span className="mt-truncate mt-grow">
                  {r.category} · {l[r.kind]}
                </span>
                <span className="mt-number">
                  {amount(r.value, r.kind === "area")}
                </span>
                <button
                  type="button"
                  aria-label={l.remove}
                  onClick={() => setRecords(records.filter((_, n) => n !== i))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <span className="mt-secondary">{l.totals}</span>
          {totals.map(([name, group]) => (
            <div
              key={name}
              className="mt-number"
              data-testid="miaotu-measure-total"
            >
              {name} × {group.count} ·{" "}
              {[
                group.length && amount(group.length, false),
                group.area && amount(group.area, true),
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          ))}
          <div className="mt-line">
            {(["xlsx", "csv"] as const).map((format) => (
              <button
                key={format}
                type="button"
                className="mt-apply mt-grow"
                data-testid={`miaotu-export-${format}`}
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    api.exportFromViewer({
                      kind: "table",
                      path,
                      ...(sessionId ? { sessionId } : {}),
                      format,
                      records,
                    }),
                  )
                }
              >
                {l[format]}
              </button>
            ))}
          </div>
        </>
      )}
      {status}
    </Drawer>
  );
}
